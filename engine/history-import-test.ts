/**
 * ChatGPT / Claude / Grok history import, review-before-save, and risk report.
 * Run: npm run history-import
 */
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { setTeamInviteMailerForTests } from '../src/utils/mailer.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-history-import-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.RUKMER_LOCAL_EXTRACT = '1';
process.env.NODE_ENV = 'test';
delete process.env.K_SERVICE;
delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;

setTeamInviteMailerForTests(async () => ({ success: true }));

const { mountMemoryEngine } = await import('./routes.js');
const { getState, loadState, mergeStoredState, persistNow } = await import('./core.js');
const { parseChatgptFiles } = await import('./import/chatgpt.js');
const { parseClaudeFiles } = await import('./import/claude.js');
const { parseGrokFiles } = await import('./import/grok.js');
const { parseHistoryFiles } = await import('./import/parse.js');
const { detectSecrets, maskSecret, redactForStore, buildRiskReport } = await import('./import/risk.js');
const { assertHistorySize, buildStoredZip, extractHistoryFiles } = await import('./import/zip.js');
const { stagePaste } = await import('../src/services/importPaste.js');

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'import/fixtures');
const readFix = (name: string) => fs.readFileSync(path.join(fixtures, name), 'utf8');

await loadState();

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const chatgpt = parseChatgptFiles([{ name: 'conversations.json', text: readFix('chatgpt-conversations.json') }]);
check('chatgpt parser reads conversations.json', chatgpt.conversations.length === 1 && chatgpt.conversations[0].id === 'chat-coffee-1');
check(
  'chatgpt parser walks the current branch and skips the edited-away node',
  chatgpt.conversations[0].messages.some((m) => m.text.includes('oat milk')) &&
    !chatgpt.conversations[0].messages.some((m) => m.text.includes('edited-away'))
);
check('chatgpt parser keeps user and assistant turns', chatgpt.conversations[0].messages.some((m) => m.role === 'user') && chatgpt.conversations[0].messages.some((m) => m.role === 'assistant'));

const numbered = parseChatgptFiles([
  { name: 'conversations-000.json', text: readFix('conversations-000.json') },
  { name: 'sectioned_conversations.json', text: readFix('sectioned_conversations.json') },
]);
check('chatgpt parser reads numbered conversation files', numbered.conversations.some((c) => c.title === 'Numbered export part'));
check('chatgpt parser ignores sectioned_conversations.json', numbered.files.every((name) => !name.includes('sectioned')));

const parentOnly = parseChatgptFiles([
  {
    name: 'conversations.json',
    text: JSON.stringify([
      {
        title: 'No children keys',
        conversation_id: 'chat-parent',
        current_node: 'c2',
        mapping: {
          c1: { id: 'c1', parent: null, message: { author: { role: 'user' }, content: { parts: ['I live in Seattle.'] } } },
          c2: { id: 'c2', parent: 'c1', message: { author: { role: 'assistant' }, content: { parts: ['Noted.'] } } },
        },
      },
    ]),
  },
]);
check('chatgpt parser walks parent links when children are missing', parentOnly.conversations[0]?.messages[0]?.text.includes('Seattle'));

const claude = parseClaudeFiles([
  { name: 'conversations.json', text: readFix('claude-conversations.json') },
  { name: 'memories.json', text: readFix('claude-memories.json') },
  { name: 'memory.md', text: readFix('claude-memory.md') },
]);
check('claude parser reads chat_messages', claude.conversations.length === 1 && claude.conversations[0].messages.some((m) => m.role === 'user' && m.text.includes('asthma')));
check('claude parser skips thinking blocks', !claude.conversations[0].messages.some((m) => m.text.includes('secret chain of thought')));
check('claude parser reads conversations_memory and project_memories', claude.memories.some((m) => m.text.includes('Boston')) && claude.memories.some((m) => m.projectId === 'proj-9'));
check('claude parser reads export-memory markdown', claude.memories.some((m) => m.text.includes('penicillin')));
check('claude parser skips unknown conversation shapes', !claude.conversations.some((c) => c.id === 'broken'));

const grok = parseGrokFiles([{ name: 'prod-grok-backend.json', text: readFix('prod-grok-backend.json') }]);
check('grok parser reads nested conversation responses', grok.conversations.length === 1 && grok.conversations[0].title === 'Travel plans');
check('grok parser treats only human as the user', grok.conversations[0].messages.filter((m) => m.role === 'user').length === 2);
check('grok parser skips responses with no text', grok.conversations.every((c) => c.id !== 'grok-2'));

const unknown = parseHistoryFiles([{ name: 'unknown.json', text: readFix('unknown.json') }]);
check('unknown files are skipped without throwing', unknown.conversations.length === 0 && unknown.warnings.length > 0);

const zip = buildStoredZip([
  { name: 'conversations.json', text: readFix('chatgpt-conversations.json') },
  { name: 'prod-grok-backend.json', text: readFix('prod-grok-backend.json') },
]);
const unzipped = extractHistoryFiles(zip);
check('zip reader extracts json files', unzipped.some((f) => f.name === 'conversations.json') && unzipped.some((f) => f.name === 'prod-grok-backend.json'));
const mixed = parseHistoryFiles([{ name: 'export.zip', bytes: zip }]);
check('auto-detect reads a mixed zip', mixed.conversations.some((c) => c.provider === 'chatgpt') && mixed.conversations.some((c) => c.provider === 'grok'));

let oversize = false;
try {
  assertHistorySize(1024 * 1024 * 1024 + 1);
} catch (err: any) {
  oversize = err.status === 413 && /1 GB/.test(err.message);
}
check('files larger than 1 GB are rejected with a clear message', oversize);

const secretText = 'password: hunter2 and card 4111 1111 1111 1111 and ssn 078-05-1120 and sk-abcdefghijklmnopqrstuvwxyz1234';
const hits = detectSecrets(secretText);
check('detector finds passwords, cards, ssns, and api keys', ['password', 'card', 'ssn', 'api_key'].every((cat) => hits.some((hit) => hit.category === cat)));
check('mask never returns the full secret', maskSecret('sk-abcdefghijklmnopqrstuvwxyz1234') !== 'sk-abcdefghijklmnopqrstuvwxyz1234' && !maskSecret('078-05-1120').includes('078-05-1120'));
const redacted = redactForStore('u_importer', secretText);
check('redaction removes raw secrets before save', !redacted.text.includes('hunter2') && !redacted.text.includes('078-05-1120') && !redacted.text.includes('sk-abcdefghijklmnopqrstuvwxyz1234') && !redacted.text.includes('4111'));

const report = buildRiskReport([
  { text: 'I live in Austin.', provider: 'chatgpt', conversationTitle: 'A', at: '2026-01-01T00:00:00.000Z' },
  { text: 'I live in Boston.', provider: 'claude', conversationTitle: 'B', at: '2026-02-01T00:00:00.000Z' },
  { text: secretText, provider: 'chatgpt', conversationTitle: 'Keys', at: '2026-01-02T00:00:00.000Z' },
], 'u_importer');
check('risk report counts severity', report.counts.critical >= 1 && report.counts.total >= 1);
check('risk report flags contradictory locations', report.contradictions.some((row) => /Austin/.test(row.summary) && /Boston/.test(row.summary)));
check('risk report masks values', report.findings.every((row) => !secretText.includes(row.masked) || row.masked.includes('•') || row.masked.includes('REDACTED')));

const leakNeedles = [
  'hunter2',
  '078-05-1120',
  'sk-abcdefghijklmnopqrstuvwxyz1234',
  '4111 1111 1111 1111',
  '4111111111111111',
  'FakePassAlpha99',
  'FakePassBeta88',
  'sk-livehistoryimportkey9999',
];
const leakSources = [
  { text: 'I decided that my password is FakePassAlpha99.', provider: 'chatgpt', conversationTitle: 'Login password: FakePassAlpha99', at: '2026-01-01T00:00:00.000Z' },
  { text: 'I decided that my password is FakePassBeta88.', provider: 'claude', conversationTitle: 'Login password: FakePassBeta88', at: '2026-02-01T00:00:00.000Z' },
  { text: 'I prefer sk-abcdefghijklmnopqrstuvwxyz1234', provider: 'chatgpt', conversationTitle: 'Keys', at: '2026-01-03T00:00:00.000Z' },
  { text: 'I prefer sk-livehistoryimportkey9999', provider: 'claude', conversationTitle: 'Keys', at: '2026-02-03T00:00:00.000Z' },
  { text: secretText, provider: 'chatgpt', conversationTitle: 'Wallet card 4111 1111 1111 1111', at: '2026-01-04T00:00:00.000Z' },
];
const leakReport = buildRiskReport(leakSources, 'u_secreporter');
const leakJson = JSON.stringify(leakReport);
check('conflicting memories are present for the secret fixture', leakReport.contradictions.length >= 1);
check('risk report json never contains raw fixture secrets', leakNeedles.every((needle) => !leakJson.includes(needle)), leakNeedles.filter((needle) => leakJson.includes(needle)).join(','));
check('every risk report section is present after sanitizing', !!leakReport.findings && !!leakReport.contradictions && Array.isArray(leakReport.byProvider) && leakReport.findings.every((row) => !!row.nextStep));
check('plain risk report json never contains raw secrets', leakNeedles.every((needle) => !JSON.stringify(report).includes(needle) || needle.startsWith('Fake') || needle.startsWith('sk-live')));

const staged = stagePaste('', 'Pasted import note for staging');
check('paste helper stages text', staged.source === 'paste' && staged.text?.includes('Pasted import note'));
const importPage = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/pages/console/ImportPage.tsx'), 'utf8');
check('import page stages paste instead of saving it', importPage.includes('stagePaste(') && importPage.includes('ingestBatch') && !/source:\s*'paste'/.test(importPage));

const app = express();
app.use(express.json({ limit: '40mb' }));
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
});
const port = (server.address() as { port: number }).port;

async function hit(method: string, urlPath: string, user: string, body?: unknown, email = '') {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-rukmer-user': user };
  if (email) {
    headers['x-rukmer-email'] = email;
    headers['x-rukmer-email-verified'] = '1';
  }
  const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed, text };
}

const before = getState().documents.length;
const parsed = await hit('POST', '/v4/history/parse', 'importer', {
  files: [
    { name: 'conversations.json', text: readFix('chatgpt-conversations.json') },
    { name: 'memories.json', text: readFix('claude-memories.json') },
  ],
  chatgptMemories: 'The user prefers oat milk.\nThe user lives in Austin.',
});
check('parse returns a review session', parsed.status === 200 && !!parsed.body.id && Array.isArray(parsed.body.candidates) && parsed.body.candidates.length > 0);
check('parse does not persist memories', getState().documents.length === before);
check('review candidates default to Personal', parsed.body.candidates.every((row: { destination: string }) => row.destination === 'personal'));
check('review candidates keep provenance', parsed.body.candidates.some((row: { provenance?: { provider?: string; conversationTitle?: string } }) => row.provenance?.provider === 'chatgpt' && row.provenance?.conversationTitle));
check('parse response does not include raw secrets', !parsed.text.includes('078-05-1120') && !parsed.text.includes('sk-abcdefghijklmnopqrstuvwxyz1234'));
check('risk report is returned with the review session', parsed.body.report?.counts?.total >= 1);

const listedBefore = await hit('POST', '/v3/documents/list', 'importer', { scope: 'private' });
check('nothing is listed before confirm', !(listedBefore.body.documents || []).some((doc: { source?: string }) => doc.source === 'history-import'));
const riskBefore = await hit('GET', '/v4/history/risk', 'importer');
check('risk report is not saved before confirm', riskBefore.status === 200 && !riskBefore.body.report);

const leakParse = await hit('POST', '/v4/history/parse', 'secreporter', {
  files: [],
  chatgptMemories: [
    'I decided that my password is FakePassAlpha99.',
    'I decided that my password is FakePassBeta88.',
    'I prefer sk-abcdefghijklmnopqrstuvwxyz1234',
    'I prefer sk-livehistoryimportkey9999',
    secretText,
  ].join('\n'),
});
check('secret fixture parse returns a review session', leakParse.status === 200 && !!leakParse.body.id);
check('secret fixture parse response has no raw secrets', leakNeedles.every((needle) => !leakParse.text.includes(needle)), leakNeedles.filter((needle) => leakParse.text.includes(needle)).join(','));
check('secret fixture contradictions stay masked', (leakParse.body.report?.contradictions || []).length >= 1 && leakNeedles.every((needle) => !JSON.stringify(leakParse.body.report).includes(needle)));
const pendingBlob = JSON.stringify({
  sessions: getState().historySessions,
  reports: getState().historyRiskReports,
  documents: getState().documents,
});
check('pending import records do not store raw secrets', leakNeedles.every((needle) => !pendingBlob.includes(needle)), leakNeedles.filter((needle) => pendingBlob.includes(needle)).join(','));
const storeFile = path.join(dir, 'engine.json');
const diskBeforeConfirm = fs.existsSync(storeFile) ? fs.readFileSync(storeFile, 'utf8') : '';
check('durable store before confirm has no raw secrets', leakNeedles.every((needle) => !diskBeforeConfirm.includes(needle)));
check('original upload is not written beside the store', !fs.readdirSync(dir).some((name) => /chatgpt|export|conversations|history-risk/i.test(name)));
const leakRiskBefore = await hit('GET', '/v4/history/risk', 'secreporter');
check('pre-confirm risk report is not durably saved', leakRiskBefore.status === 200 && !leakRiskBefore.body.report);

getState().historySessions = [];
getState().historyRiskReports = [];
await loadState();
const restored = await hit('GET', `/v4/history/session/${encodeURIComponent(leakParse.body.id)}`, 'secreporter');
check('pending import survives a restart', restored.status === 200 && restored.body.id === leakParse.body.id);
check('restarted session still hides raw secrets', leakNeedles.every((needle) => !restored.text.includes(needle)));

const mergedPending = mergeStoredState(
  { rev: 2, historySessions: getState().historySessions, historyRiskReports: [], tombstones: [] },
  { rev: 3, historySessions: [], historyRiskReports: [], tombstones: [] }
);
check('a second instance keeps the pending import from the first', (mergedPending.historySessions || []).some((row) => row.id === leakParse.body.id && row.uid === 'secreporter'));

const leakConfirm = await hit('POST', '/v4/history/confirm', 'secreporter', {
  sessionId: leakParse.body.id,
  candidates: (leakParse.body.candidates || []).map((row: { id: string; text: string }) => ({
    id: row.id,
    selected: true,
    text: row.text,
    destination: 'personal',
  })),
});
check('confirm after restart saves the pending import', leakConfirm.status === 200 && leakConfirm.body.saved >= 1);
check('confirm response has no raw secrets', leakNeedles.every((needle) => !leakConfirm.text.includes(needle)), leakNeedles.filter((needle) => leakConfirm.text.includes(needle)).join(','));
const leakRisk = await hit('GET', '/v4/history/risk', 'secreporter');
check('saved risk report stays available after confirm', leakRisk.status === 200 && leakRisk.body.report?.counts?.total >= 1);
check('saved risk report json has no raw secrets', leakNeedles.every((needle) => !leakRisk.text.includes(needle) && !JSON.stringify(getState().historyRiskReports).includes(needle)));
const diskAfterConfirm = fs.existsSync(storeFile) ? fs.readFileSync(storeFile, 'utf8') : '';
check('durable store after confirm has no raw secrets', leakNeedles.every((needle) => !diskAfterConfirm.includes(needle)));

const cancelParse = await hit('POST', '/v4/history/parse', 'canceller', {
  files: [],
  chatgptMemories: 'I decided that my password is FakePassAlpha99.\nI live in Austin.',
});
const cancelled = await hit('DELETE', `/v4/history/session/${encodeURIComponent(cancelParse.body.id)}`, 'canceller');
const cancelledGet = await hit('GET', `/v4/history/session/${encodeURIComponent(cancelParse.body.id)}`, 'canceller');
const cancelRisk = await hit('GET', '/v4/history/risk', 'canceller');
check('cancel discards the pending import', cancelled.status === 200 && cancelledGet.status === 404);
check('cancel does not save a risk report', cancelRisk.status === 200 && !cancelRisk.body.report);

const privacyCopy = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/privacy.html'), 'utf8');
const termsCopy = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/terms.html'), 'utf8');
const supportCopy = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/support.html'), 'utf8');
check('privacy policy describes optional history upload', /upload an export of your ChatGPT, Claude, or Grok history/.test(privacyCopy) && !/does not import your existing ChatGPT/.test(privacyCopy));
check('terms describe optional history upload', /upload an export of your ChatGPT, Claude, or Grok history/.test(termsCopy) && !/does not import historical chats/.test(termsCopy));
check('support page describes optional history upload', /upload an export of your ChatGPT, Claude, or Grok history/.test(supportCopy) && !/does not copy your old ChatGPT/.test(supportCopy));

const confirm = await hit('POST', '/v4/history/confirm', 'importer', {
  sessionId: parsed.body.id,
  candidates: parsed.body.candidates.slice(0, 3).map((row: { id: string; text: string }) => ({
    id: row.id,
    selected: true,
    text: row.text,
    destination: 'personal',
  })),
});
check('confirm saves the selected candidates', confirm.status === 200 && confirm.body.saved >= 1 && confirm.body.saved <= 3);
check('confirm does not save candidates left out of the review payload', confirm.body.saved === Math.min(3, parsed.body.candidates.length));
const savedDocs = getState().documents.filter((doc) => doc.source === 'history-import' && doc.gov?.ownerId === 'importer');
check('saved import memories are redacted', savedDocs.every((doc) => !String(doc.text).includes('078-05-1120') && !String(doc.text).includes('sk-abcdefghijklmnopqrstuvwxyz1234')));
check('saved import memories stay Personal', savedDocs.every((doc) => doc.containerTag === 'u_importer' && doc.gov?.visibility === 'private'));

const stranger = await hit('POST', '/v3/documents/list', 'teammate', { scope: 'all' });
check('Personal import stays hidden from teammates', !(stranger.body.documents || []).some((doc: { source?: string }) => doc.source === 'history-import'));
const ownerList = await hit('POST', '/v3/documents/list', 'importer', { scope: 'private' });
check('owner can list Personal import memories', (ownerList.body.documents || []).some((doc: { source?: string }) => doc.source === 'history-import'));

const risk = await hit('GET', '/v4/history/risk', 'importer');
check('risk report stays available after import', risk.status === 200 && risk.body.report?.counts?.total >= 1);
check('stored risk report does not contain raw secrets', !JSON.stringify(risk.body).includes('078-05-1120') && !JSON.stringify(risk.body).includes('sk-abcdefghijklmnopqrstuvwxyz1234'));
await persistNow();
getState().historyRiskReports = [];
await loadState();
const riskAfterRestart = await hit('GET', '/v4/history/risk', 'importer');
check('saved risk report survives a restart', riskAfterRestart.status === 200 && riskAfterRestart.body.report?.counts?.total >= 1);

const boot = await hit('POST', '/v4/teams/bootstrap', 'orguser', { orgName: 'Rukmer', displayName: 'Org User' }, 'orguser@example.com');
check('organization bootstrap for import destination', boot.status === 200 && !!boot.body.team?.id);
const orgParse = await hit('POST', '/v4/history/parse', 'orguser', {
  files: [{ name: 'conversations-000.json', text: readFix('conversations-000.json') }],
});
const orgConfirm = await hit('POST', '/v4/history/confirm', 'orguser', {
  sessionId: orgParse.body.id,
  candidates: (orgParse.body.candidates || []).slice(0, 1).map((row: { id: string; text: string }) => ({
    id: row.id,
    selected: true,
    text: row.text,
    destination: 'organization',
  })),
});
const orgDoc = getState().documents.find((doc) => doc.source === 'history-import' && doc.gov?.ownerId === 'orguser' && doc.gov?.visibility === 'team');
check('organization destination writes to the team brain', orgConfirm.status === 200 && !!orgDoc && String(orgDoc.containerTag).startsWith('tm_'));

const tooBig = await hit('POST', '/v4/history/parse', 'importer', {
  files: [{ name: 'huge.zip', zipBase64: Buffer.alloc(0).toString('base64') }],
});
check('empty zip is handled', tooBig.status >= 400 || tooBig.body.warnings);

await hit('POST', '/v4/history/parse', 'importer', { files: [{ name: 'conversations.json', text: '{not json' }] }).then((bad) => {
  check('malformed json is skipped', bad.status === 200 && (bad.body.warnings || []).length > 0);
});

server.close();

if (failures.length) {
  console.error(`\n${failures.length} history import check(s) failed`);
  process.exit(1);
}
console.log('\nhistory import checks passed');
