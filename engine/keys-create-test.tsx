/**
 * API key create must succeed for a user with no name or email, and the modal must show failures.
 * Run: npm run keys-create
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { CreateKeyModal } from '../src/pages/console/CreateKeyModal.js';

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function visible(html: string) {
  return html.replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"');
}

function undefinedPaths(value: unknown, at = '$'): string[] {
  if (value === undefined) return [at];
  if (Array.isArray(value)) return value.flatMap((item, i) => undefinedPaths(item, `${at}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => undefinedPaths(item, `${at}.${key}`));
  }
  return [];
}

const noop = () => undefined;
const firestoreError = 'Cannot use "undefined" as a Firestore value (found in field "createdBy.name")';
const failedUi = visible(
  renderToStaticMarkup(
    <CreateKeyModal
      name="Setup"
      secret=""
      error={firestoreError}
      busy={false}
      copied={false}
      onName={noop}
      onClose={noop}
      onCreate={noop}
      onCopy={noop}
    />
  )
);
const dialogAt = failedUi.indexOf('role="dialog"');
const alertAt = failedUi.indexOf('role="alert"');
check(
  'failed create shows the error in the modal',
  dialogAt >= 0 && alertAt > dialogAt && failedUi.includes(firestoreError) && failedUi.includes('Create API key') && !failedUi.includes('>Copy<')
);
const busyUi = visible(
  renderToStaticMarkup(
    <CreateKeyModal name="Setup" secret="" error="" busy copied={false} onName={noop} onClose={noop} onCreate={noop} onCopy={noop} />
  )
);
check('create stays disabled while the request is in flight', busyUi.includes('disabled') && busyUi.includes('Creating…'));
const secretUi = visible(
  renderToStaticMarkup(
    <CreateKeyModal
      name=""
      secret="rk_live_shown_once"
      error=""
      busy={false}
      copied={false}
      onName={noop}
      onClose={noop}
      onCreate={noop}
      onCopy={noop}
    />
  )
);
check('a created key shows the secret with Copy', secretUi.includes('rk_live_shown_once') && secretUi.includes('>Copy<') && secretUi.indexOf('role="dialog"') < secretUi.indexOf('rk_live_shown_once'));

const page = fs.readFileSync(new URL('../src/pages/console/ApiKeysPage.tsx', import.meta.url), 'utf8');
check(
  'the page puts create failures in the modal',
  page.includes('error={createError}') && page.includes("setCreateError(e.message || 'Could not create a key')") && !page.includes("setError(e.message || 'Could not create a key')")
);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-keys-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.RUKMER_LOCAL_EXTRACT = '1';
delete process.env.K_SERVICE;
delete process.env.MEMORY_KEYS_FIRESTORE;
delete process.env.NODE_ENV;

const writes: { collection: string; id: string; data: Record<string, unknown> }[] = [];
const { setKeyWriterForTests, rememberKey } = await import('./keys.js');
setKeyWriterForTests((collection, id, data) => {
  writes.push({ collection, id, data });
});
await rememberKey({
  id: 'key_poison',
  name: 'poison',
  prefix: 'rk_live_poison…',
  hash: 'poison-hash',
  createdAt: new Date().toISOString(),
  lastUsed: null,
  ownerUid: 'noname',
  createdBy: { uid: 'noname', email: undefined, name: undefined },
});
const poisoned = writes.find((row) => row.id === 'poison-hash');
check(
  'a nested undefined name is stripped before the write',
  !!poisoned && undefinedPaths(poisoned.data).length === 0 && !JSON.stringify(poisoned.data).includes('undefined') && (poisoned.data.createdBy as { uid?: string }).uid === 'noname'
);

const { bootMemoryEngine, mountMemoryEngine } = await import('./routes.js');
await bootMemoryEngine();
const express = (await import('express')).default;
const app = express();
app.use(express.json());
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
});
const port = (server.address() as { port: number }).port;

async function hit(method: string, urlPath: string, body?: unknown, user = 'noname') {
  const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-rukmer-user': user },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

const created = await hit('POST', '/v3/keys', { name: 'nameless-key' });
const shape = Object.keys(created.json).sort().join(',');
const expectedShape = ['createdAt', 'createdBy', 'hash', 'id', 'lastUsed', 'name', 'orgId', 'ownerUid', 'prefix', 'readOnly', 'scope', 'secret', 'source', 'teamId'].sort().join(',');
const written = writes.find((row) => row.collection === 'rukmerApiKeys' && row.data.name === 'nameless-key');
const createdBy = written?.data.createdBy as { uid?: string; email?: string; name?: string } | undefined;
check(
  'a user with no name or email can create a key',
  created.status === 200 &&
    String(created.json.secret || '').startsWith('rk_live_') &&
    created.json.scope === 'Full' &&
    shape === expectedShape &&
    created.json.createdBy?.uid === 'noname' &&
    created.json.createdBy?.email === '' &&
    created.json.createdBy?.name === '' &&
    !!written &&
    createdBy?.uid === 'noname' &&
    createdBy?.email === '' &&
    createdBy?.name === '' &&
    undefinedPaths(written?.data).length === 0
);

server.close();
if (failures.length) {
  console.error(`\n${failures.length} key create check(s) failed`);
  process.exit(1);
}
console.log('\nkey create checks passed');
