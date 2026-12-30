import fs from 'fs';
import zlib from 'zlib';
import { MAX_EXTRACTED_ENTRY_BYTES, MAX_HISTORY_BYTES } from './types.js';

export type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;

function crcTable() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = crcTable();

export function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function assertHistorySize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw Object.assign(new Error('Could not read that file size'), { status: 400 });
  }
  if (bytes > MAX_HISTORY_BYTES) {
    throw Object.assign(new Error('This file is larger than 1 GB. Export a smaller archive or upload the JSON files directly.'), { status: 413 });
  }
}

function findEocd(buf: Buffer) {
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

function readZip64(buf: Buffer, eocd: number) {
  if (eocd < 20) return null;
  const locator = eocd - 20;
  if (buf.readUInt32LE(locator) !== SIG_ZIP64_LOCATOR) return null;
  const zip64Offset = Number(buf.readBigUInt64LE(locator + 8));
  if (zip64Offset < 0 || zip64Offset + 56 > buf.length) return null;
  if (buf.readUInt32LE(zip64Offset) !== SIG_ZIP64_EOCD) return null;
  return {
    entries: Number(buf.readBigUInt64LE(zip64Offset + 32)),
    size: Number(buf.readBigUInt64LE(zip64Offset + 40)),
    offset: Number(buf.readBigUInt64LE(zip64Offset + 48)),
  };
}

export function listZipEntries(buf: Buffer): ZipEntry[] {
  assertHistorySize(buf.length);
  if (buf.length < 22 || buf.readUInt32LE(0) !== SIG_LOCAL) {
    throw Object.assign(new Error('That file is not a ZIP archive'), { status: 400 });
  }
  const eocd = findEocd(buf);
  if (eocd < 0) throw Object.assign(new Error('Could not read the ZIP directory'), { status: 400 });
  let entries = buf.readUInt16LE(eocd + 10);
  let size = buf.readUInt32LE(eocd + 12);
  let offset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    const zip64 = readZip64(buf, eocd);
    if (!zip64) throw Object.assign(new Error('This ZIP uses an unsupported ZIP64 layout'), { status: 400 });
    entries = zip64.entries;
    size = zip64.size;
    offset = zip64.offset;
  }
  if (offset + size > buf.length) throw Object.assign(new Error('ZIP directory is truncated'), { status: 400 });
  const out: ZipEntry[] = [];
  let cursor = offset;
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== SIG_CENTRAL) {
      throw Object.assign(new Error('ZIP directory is damaged'), { status: 400 });
    }
    const method = buf.readUInt16LE(cursor + 10);
    let compressedSize = buf.readUInt32LE(cursor + 20);
    let uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    let localOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const extra = buf.subarray(cursor + 46 + nameLen, cursor + 46 + nameLen + extraLen);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      const zip64 = readZip64Extra(extra, uncompressedSize === 0xffffffff, compressedSize === 0xffffffff, localOffset === 0xffffffff);
      if (zip64.uncompressedSize != null) uncompressedSize = zip64.uncompressedSize;
      if (zip64.compressedSize != null) compressedSize = zip64.compressedSize;
      if (zip64.localOffset != null) localOffset = zip64.localOffset;
    }
    out.push({ name, method, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readZip64Extra(extra: Buffer, needUncompressed: boolean, needCompressed: boolean, needOffset: boolean) {
  let i = 0;
  while (i + 4 <= extra.length) {
    const id = extra.readUInt16LE(i);
    const size = extra.readUInt16LE(i + 2);
    const body = extra.subarray(i + 4, i + 4 + size);
    if (id === 0x0001) {
      let p = 0;
      const out: { uncompressedSize?: number; compressedSize?: number; localOffset?: number } = {};
      if (needUncompressed && p + 8 <= body.length) {
        out.uncompressedSize = Number(body.readBigUInt64LE(p));
        p += 8;
      }
      if (needCompressed && p + 8 <= body.length) {
        out.compressedSize = Number(body.readBigUInt64LE(p));
        p += 8;
      }
      if (needOffset && p + 8 <= body.length) out.localOffset = Number(body.readBigUInt64LE(p));
      return out;
    }
    i += 4 + size;
  }
  return {};
}

export function readZipEntry(buf: Buffer, entry: ZipEntry) {
  if (entry.uncompressedSize > MAX_EXTRACTED_ENTRY_BYTES) {
    throw Object.assign(new Error(`ZIP entry ${entry.name} is too large to import`), { status: 413 });
  }
  const local = entry.localOffset;
  if (local + 30 > buf.length || buf.readUInt32LE(local) !== SIG_LOCAL) {
    throw Object.assign(new Error(`ZIP entry ${entry.name} is damaged`), { status: 400 });
  }
  const nameLen = buf.readUInt16LE(local + 26);
  const extraLen = buf.readUInt16LE(local + 28);
  const start = local + 30 + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > buf.length) throw Object.assign(new Error(`ZIP entry ${entry.name} is truncated`), { status: 400 });
  const payload = buf.subarray(start, end);
  if (entry.method === 0) return Buffer.from(payload);
  if (entry.method === 8) {
    const inflated = zlib.inflateRawSync(payload, { maxOutputLength: MAX_EXTRACTED_ENTRY_BYTES });
    return inflated;
  }
  throw Object.assign(new Error(`ZIP entry ${entry.name} uses an unsupported compression method`), { status: 415 });
}

export function wantedHistoryFile(name: string) {
  const base = name.replace(/\\/g, '/').split('/').pop() || name;
  if (!base || base.startsWith('.')) return false;
  if (name.endsWith('/')) return false;
  return /\.(json|md|txt|zip)$/i.test(base);
}

export function extractHistoryFiles(buf: Buffer, depth = 0): { name: string; text: string }[] {
  const files: { name: string; text: string }[] = [];
  for (const entry of listZipEntries(buf)) {
    if (!wantedHistoryFile(entry.name)) continue;
    const data = readZipEntry(buf, entry);
    if (/\.zip$/i.test(entry.name) && depth < 1) {
      files.push(...extractHistoryFiles(data, depth + 1).map((file) => ({ name: `${entry.name}/${file.name}`, text: file.text })));
      continue;
    }
    files.push({ name: entry.name, text: data.toString('utf8') });
  }
  return files;
}

export async function readUploadToBuffer(stream: NodeJS.ReadableStream, limit = MAX_HISTORY_BYTES) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    assertHistorySize(total);
    if (total > limit) assertHistorySize(total);
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

export function readFileLimited(path: string) {
  const stat = fs.statSync(path);
  assertHistorySize(stat.size);
  return fs.readFileSync(path);
}

/** Uncompressed ZIP used by tests. */
export function buildStoredZip(files: { name: string; text: string }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.from(file.text, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const localFull = Buffer.concat([local, name, data]);
    locals.push(localFull);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += localFull.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDir, eocd]);
}
