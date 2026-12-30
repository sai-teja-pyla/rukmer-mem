import fs from 'fs';
import path from 'path';
import { DATA_DIR, getState, uid } from '../core.js';
import { canRead } from '../governance.js';
import { ingestDocument } from '../pipeline.js';
import { homeTag } from '../tenancy.js';
import { resolveWriteTag } from '../spaces.js';
import { extractCandidates } from './extract.js';
import { parseHistoryFiles } from './parse.js';
import { buildRiskReport, redactForStore, sourcesFromParsed, type ScanSource } from './risk.js';
import type { ImportCandidate, NamedFile, ParseResult, RiskReport } from './types.js';

type Session = {
  id: string;
  uid: string;
  createdAt: number;
  parse: ParseResult;
  candidates: ImportCandidate[];
  sources: ScanSource[];
  report: RiskReport;
};

const sessions = new Map<string, Session>();
const SESSION_TTL_MS = 60 * 60 * 1000;

function sweep() {
  const now = Date.now();
  for (const [id, row] of sessions) {
    if (now - row.createdAt > SESSION_TTL_MS) sessions.delete(id);
  }
}

function reportPath(actor: string) {
  return path.join(DATA_DIR, `history-risk-${actor}.json`);
}

export function saveRiskReport(actor: string, report: RiskReport) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(reportPath(actor), JSON.stringify(report), { mode: 0o600 });
}

export function loadRiskReport(actor: string): RiskReport | null {
  try {
    const raw = fs.readFileSync(reportPath(actor), 'utf8');
    return JSON.parse(raw) as RiskReport;
  } catch {
    return null;
  }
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

export async function startHistoryImport(input: {
  uid: string;
  files: NamedFile[];
  chatgptMemories?: string;
}) {
  sweep();
  const parse = parseHistoryFiles(input.files, input.chatgptMemories || '');
  const tenantId = homeTag(input.uid);
  const candidates = await extractCandidates({
    tenantId,
    conversations: parse.conversations,
    memories: parse.memories,
  });
  const sources = [...sourcesFromParsed(parse.conversations, parse.memories), ...existingSources(input.uid)];
  const report = buildRiskReport(sources);
  const session: Session = {
    id: uid('imp'),
    uid: input.uid,
    createdAt: Date.now(),
    parse,
    candidates,
    sources,
    report,
  };
  sessions.set(session.id, session);
  saveRiskReport(input.uid, report);
  return publicSession(session);
}

function publicSession(session: Session) {
  return {
    id: session.id,
    provider: session.parse.provider,
    files: session.parse.files,
    warnings: session.parse.warnings,
    conversations: session.parse.conversations.length,
    memories: session.parse.memories.length,
    candidates: session.candidates.map((row) => ({
      ...row,
      text: redactForStore(homeTag(session.uid), row.text).text,
    })),
    report: session.report,
    saved: false,
  };
}

export function getHistorySession(actor: string, id: string) {
  sweep();
  const session = sessions.get(id);
  if (!session || session.uid !== actor) return null;
  return publicSession(session);
}

export function updateHistorySession(
  actor: string,
  id: string,
  updates: { id: string; selected?: boolean; text?: string; destination?: 'personal' | 'organization' }[]
) {
  const session = sessions.get(id);
  if (!session || session.uid !== actor) return null;
  const byId = new Map(updates.map((row) => [row.id, row]));
  session.candidates = session.candidates.map((row) => {
    const next = byId.get(row.id);
    if (!next) return row;
    return {
      ...row,
      selected: typeof next.selected === 'boolean' ? next.selected : row.selected,
      destination: next.destination === 'organization' ? 'organization' : next.destination === 'personal' ? 'personal' : row.destination,
      text: typeof next.text === 'string' ? redactForStore(homeTag(actor), next.text).text.slice(0, 1200) : row.text,
    };
  });
  return publicSession(session);
}

export async function confirmHistoryImport(actor: string, id: string) {
  const session = sessions.get(id);
  if (!session || session.uid !== actor) throw Object.assign(new Error('Import session not found'), { status: 404 });
  const saved: { id: string; destination: string; title: string }[] = [];
  for (const candidate of session.candidates) {
    if (!candidate.selected) continue;
    const text = redactForStore(homeTag(actor), candidate.text).text.trim();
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
    const title = candidate.provenance.conversationTitle || text.slice(0, 80);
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
        conversationTitle: candidate.provenance.conversationTitle || '',
        sharedAt: candidate.provenance.at || '',
      },
    });
    saved.push({ id: out.document.id, destination: candidate.destination, title: out.document.title });
  }
  const report = buildRiskReport([...session.sources, ...existingSources(actor)]);
  saveRiskReport(actor, report);
  sessions.delete(id);
  return { saved: saved.length, documents: saved, report };
}

export function latestRiskReport(actor: string) {
  return loadRiskReport(actor);
}

export function resetHistorySessionsForTests() {
  sessions.clear();
}
