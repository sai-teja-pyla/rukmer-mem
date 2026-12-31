import { getState, noteTombstones, persistNow, uid } from '../core.js';
import { canRead } from '../governance.js';
import { ingestDocument } from '../pipeline.js';
import { homeTag } from '../tenancy.js';
import { resolveWriteTag } from '../spaces.js';
import { extractCandidates } from './extract.js';
import { parseHistoryFiles } from './parse.js';
import {
  buildRiskReport,
  collectSecretNeedles,
  redactForStore,
  sanitizeRiskReport,
  sourcesFromParsed,
  type ScanSource,
} from './risk.js';
import type { HistoryRiskReportRec, HistorySessionRec, ImportCandidate, NamedFile, ParseResult, RiskReport } from './types.js';

export const HISTORY_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING_PER_USER = 8;

function sessions() {
  const state = getState();
  state.historySessions = state.historySessions || [];
  return state.historySessions;
}

function reports() {
  const state = getState();
  state.historyRiskReports = state.historyRiskReports || [];
  return state.historyRiskReports;
}

function expired(row: HistorySessionRec, now = Date.now()) {
  return Date.parse(row.expiresAt) <= now;
}

function dropSession(id: string) {
  const list = sessions();
  const next = list.filter((row) => row.id !== id);
  if (next.length !== list.length) {
    getState().historySessions = next;
    noteTombstones([id]);
  }
}

function sweep() {
  const now = Date.now();
  const keep: HistorySessionRec[] = [];
  const gone: string[] = [];
  for (const row of sessions()) {
    if (expired(row, now)) gone.push(row.id);
    else keep.push(row);
  }
  if (gone.length) {
    getState().historySessions = keep;
    noteTombstones(gone);
  }
}

function capUserSessions(actor: string) {
  const mine = sessions()
    .filter((row) => row.uid === actor)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  while (mine.length > MAX_PENDING_PER_USER) {
    const oldest = mine.shift();
    if (oldest) dropSession(oldest.id);
  }
}

export function saveRiskReport(actor: string, report: RiskReport) {
  const tenantId = homeTag(actor);
  const clean = sanitizeRiskReport(tenantId, report);
  const row: HistoryRiskReportRec = {
    id: actor,
    uid: actor,
    updatedAt: new Date().toISOString(),
    report: clean,
  };
  const list = reports().filter((item) => item.uid !== actor && item.id !== actor);
  list.push(row);
  getState().historyRiskReports = list;
}

export function loadRiskReport(actor: string): RiskReport | null {
  const row = reports().find((item) => item.uid === actor || item.id === actor);
  if (!row) return null;
  return sanitizeRiskReport(homeTag(actor), row.report);
}

function existingSources(actor: string): ScanSource[] {
  return getState()
    .documents.filter((doc) => !doc.forgotten && canRead(actor, doc))
    .slice(0, 400)
    .map((doc) => ({
      text: String(doc.text || ''),
      provider: 'existing',
      conversationTitle: doc.title,
      conversationId: doc.id,
      at: doc.createdAt,
    }));
}

function redactCandidate(actor: string, row: ImportCandidate, needles: string[]): ImportCandidate {
  const tenantId = homeTag(actor);
  return {
    ...row,
    text: redactForStore(tenantId, row.text, needles).text.slice(0, 1200),
    provenance: {
      ...row.provenance,
      conversationTitle: row.provenance.conversationTitle
        ? redactForStore(tenantId, row.provenance.conversationTitle, needles).text
        : row.provenance.conversationTitle,
      conversationId: row.provenance.conversationId
        ? redactForStore(tenantId, row.provenance.conversationId, needles).text
        : row.provenance.conversationId,
    },
  };
}

function publicSession(session: HistorySessionRec) {
  const tenantId = homeTag(session.uid);
  const needles = collectSecretNeedles([
    ...session.candidates.map((row) => `${row.text} ${row.provenance.conversationTitle || ''}`),
    JSON.stringify(session.report),
  ]);
  return {
    id: session.id,
    provider: session.provider,
    files: session.files,
    warnings: session.warnings.map((row) => ({
      file: row.file,
      message: redactForStore(tenantId, row.message, needles).text,
    })),
    conversations: session.conversations,
    memories: session.memories,
    candidates: session.candidates.map((row) => redactCandidate(session.uid, row, needles)),
    report: sanitizeRiskReport(tenantId, session.report, needles),
    saved: false,
    expiresAt: session.expiresAt,
  };
}

function findSession(actor: string, id: string) {
  sweep();
  const session = sessions().find((row) => row.id === id);
  if (!session || session.uid !== actor || expired(session)) return null;
  return session;
}

export async function startHistoryImport(input: {
  uid: string;
  files: NamedFile[];
  chatgptMemories?: string;
}) {
  sweep();
  const parse: ParseResult = parseHistoryFiles(input.files, input.chatgptMemories || '');
  const tenantId = homeTag(input.uid);
  const extracted = await extractCandidates({
    tenantId,
    conversations: parse.conversations,
    memories: parse.memories,
  });
  const sources = [...sourcesFromParsed(parse.conversations, parse.memories), ...existingSources(input.uid)];
  const needles = collectSecretNeedles(sources.flatMap((source) => [source.text, source.conversationTitle || '']));
  const candidates = extracted.map((row) => redactCandidate(input.uid, row, needles));
  const report = buildRiskReport(sources, tenantId);
  const now = Date.now();
  const session: HistorySessionRec = {
    id: uid('imp'),
    uid: input.uid,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + HISTORY_SESSION_TTL_MS).toISOString(),
    provider: parse.provider,
    files: parse.files.map((name) => redactForStore(tenantId, name, needles).text),
    warnings: parse.warnings.map((row) => ({
      file: row.file ? redactForStore(tenantId, row.file, needles).text : row.file,
      message: redactForStore(tenantId, row.message, needles).text,
    })),
    conversations: parse.conversations.length,
    memories: parse.memories.length,
    candidates,
    report,
  };
  sessions().push(session);
  capUserSessions(input.uid);
  await persistNow();
  return publicSession(session);
}

export function getHistorySession(actor: string, id: string) {
  const session = findSession(actor, id);
  if (!session) return null;
  return publicSession(session);
}

export async function updateHistorySession(
  actor: string,
  id: string,
  updates: { id: string; selected?: boolean; text?: string; destination?: 'personal' | 'organization' }[]
) {
  const session = findSession(actor, id);
  if (!session) return null;
  const needles = collectSecretNeedles(session.candidates.map((row) => row.text));
  const byId = new Map(updates.map((row) => [row.id, row]));
  session.candidates = session.candidates.map((row) => {
    const next = byId.get(row.id);
    if (!next) return row;
    return redactCandidate(
      actor,
      {
        ...row,
        selected: typeof next.selected === 'boolean' ? next.selected : row.selected,
        destination: next.destination === 'organization' ? 'organization' : next.destination === 'personal' ? 'personal' : row.destination,
        text: typeof next.text === 'string' ? next.text : row.text,
      },
      needles
    );
  });
  session.updatedAt = new Date().toISOString();
  await persistNow();
  return publicSession(session);
}

export async function confirmHistoryImport(actor: string, id: string) {
  const session = findSession(actor, id);
  if (!session) throw Object.assign(new Error('Import session not found'), { status: 404 });
  const saved: { id: string; destination: string; title: string }[] = [];
  const needles = collectSecretNeedles(session.candidates.map((row) => `${row.text} ${row.provenance.conversationTitle || ''}`));
  for (const candidate of session.candidates) {
    if (!candidate.selected) continue;
    const text = redactForStore(homeTag(actor), candidate.text, needles).text.trim();
    if (!text) continue;
    let tag = homeTag(actor);
    let visibility: string | undefined = 'private';
    let teamId: string | undefined;
    if (candidate.destination === 'organization') {
      const dest = resolveWriteTag(actor, 'team', tag);
      if (!dest.tag) throw Object.assign(new Error('Join an organization to save Organization memories'), { status: 403 });
      visibility = 'team';
      teamId = dest.teamId;
    }
    const title = redactForStore(
      homeTag(actor),
      candidate.provenance.conversationTitle || text.slice(0, 80),
      needles
    ).text;
    const out = await ingestDocument({
      title,
      text,
      containerTag: homeTag(actor),
      source: 'history-import',
      actorId: actor,
      visibility,
      teamId,
      memoryKind: 'fact',
      durable: true,
      metadata: {
        provider: String(candidate.provenance.provider),
        conversationId: candidate.provenance.conversationId || '',
        conversationTitle: title,
        sharedAt: candidate.provenance.at || '',
      },
    });
    saved.push({ id: out.document.id, destination: candidate.destination, title: out.document.title });
  }
  const report = sanitizeRiskReport(homeTag(actor), session.report, needles);
  saveRiskReport(actor, report);
  dropSession(id);
  await persistNow();
  return { saved: saved.length, documents: saved, report: loadRiskReport(actor) };
}

export async function cancelHistoryImport(actor: string, id: string) {
  const session = findSession(actor, id);
  if (!session) return false;
  dropSession(id);
  await persistNow();
  return true;
}

export function latestRiskReport(actor: string) {
  return loadRiskReport(actor);
}

export function resetHistorySessionsForTests() {
  const state = getState();
  state.historySessions = [];
  state.historyRiskReports = [];
}

export function historyStoreSnapshotForTests() {
  return {
    sessions: sessions(),
    reports: reports(),
  };
}
