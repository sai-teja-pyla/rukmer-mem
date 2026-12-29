/**
 * Cross-member Organization visibility.
 * Run: npm run org-cross-member
 */
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTeamInviteMailerForTests } from '../src/utils/mailer.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-org-cross-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.RUKMER_LOCAL_EXTRACT = '1';
process.env.NODE_ENV = 'test';
delete process.env.K_SERVICE;
delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;

setTeamInviteMailerForTests(async () => ({ success: true }));

const { mountMemoryEngine } = await import('./routes.js');
const { getState } = await import('./core.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(name + (detail ? ' (' + detail + ')' : ''));
  console.log((ok ? 'ok' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

const app = express();
app.use(express.json());
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const port = (server.address() as { port: number }).port;

async function hit(method: string, urlPath: string, user: string, body?: unknown, email = '') {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-rukmer-user': user };
  if (email) {
    headers['x-rukmer-email'] = email;
    headers['x-rukmer-email-verified'] = '1';
  }
  const res = await fetch('http://127.0.0.1:' + port + urlPath, {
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
  return { status: res.status, body: parsed };
}
const has = (blob: unknown, marker: string) => JSON.stringify(blob).includes(marker);
const stored = (marker: string) => getState().documents.find((doc) => String(doc.text).includes(marker) || String(doc.originalText || '').includes(marker));

// Suren creates his own team brain first, then TJ creates Rukmer and adds Suren.
const surenBoot = await hit('POST', '/v4/teams/bootstrap', 'suren', { orgName: 'Suren team', displayName: 'Suren' }, 'suren@example.com');
const surenOwnTeam = surenBoot.body.team?.id as string;
const surenOwnTag = 'tm_' + surenOwnTeam;
const tjBoot = await hit('POST', '/v4/teams/bootstrap', 'tj', { orgName: 'Rukmer', displayName: 'TJ' }, 'tj@example.com');
const sharedTeam = tjBoot.body.team?.id as string;
const sharedTag = 'tm_' + sharedTeam;
check('suren and tj start on different team brains', !!surenOwnTeam && !!sharedTeam && surenOwnTeam !== sharedTeam);

const invite = await hit('POST', '/v4/teams/' + sharedTeam + '/invites', 'tj', { email: 'suren@example.com', role: 'member' }, 'tj@example.com');
const surenTeams = await hit('GET', '/v4/teams', 'suren', undefined, 'suren@example.com');
const surenTeamIds = (surenTeams.body.teams || []).map((t: { id: string }) => t.id);
check('suren is added to the shared Rukmer team and keeps his own', invite.body.added === true && surenTeamIds.includes(sharedTeam) && surenTeamIds.includes(surenOwnTeam));

// Member B (Suren) saves Organization memories the way each client does.
const viaOwnTag = await hit('POST', '/v3/documents', 'suren', { title: 'Org', text: 'suren org note alpha-cross-1', source: 'memory', containerTag: surenOwnTag, scope: 'team' }, 'suren@example.com');
check('org save sent with suren solo team tag lands on the shared team', viaOwnTag.status === 200 && stored('alpha-cross-1')?.containerTag === sharedTag, String(stored('alpha-cross-1')?.containerTag));

const viaPersonal = await hit('POST', '/v3/documents', 'suren', { title: 'Org', text: 'suren org note beta-cross-2', source: 'memory', containerTag: 'u_suren', scope: 'team' }, 'suren@example.com');
check('org save from the Memories page lands on the shared team', viaPersonal.status === 200 && stored('beta-cross-2')?.containerTag === sharedTag, String(stored('beta-cross-2')?.containerTag));

const viaPlayground = await hit('POST', '/v4/remember', 'suren', { messages: [{ role: 'user', content: 'remember that our launch city is gamma-cross-3' }], source: 'playground', containerTag: surenOwnTag, scope: 'team' }, 'suren@example.com');
check('playground org remember lands on the shared team', viaPlayground.status === 200 && stored('gamma-cross-3')?.containerTag === sharedTag, String(stored('gamma-cross-3')?.containerTag));

const viaTool = await hit('POST', '/v4/tools/execute', 'suren', { name: 'addMemory', arguments: { text: 'remember that our support alias is delta-cross-4', scope: 'team' } }, 'suren@example.com');
check('MCP addMemory with team scope lands on the shared team', viaTool.status === 200 && stored('delta-cross-4')?.containerTag === sharedTag, String(stored('delta-cross-4')?.containerTag));

// Member A (TJ) sees and recalls them.
const tjList = await hit('POST', '/v3/documents/list', 'tj', { scope: 'team', containerTag: 'u_tj' }, 'tj@example.com');
check(
  'tj sees suren organization memories in the Organization list',
  ['alpha-cross-1', 'beta-cross-2', 'gamma-cross-3', 'delta-cross-4'].every((m) => has(tjList.body.documents, m)),
  ['alpha-cross-1', 'beta-cross-2', 'gamma-cross-3', 'delta-cross-4'].filter((m) => !has(tjList.body.documents, m)).join(',')
);
const tjSearch = await hit('POST', '/v4/search', 'tj', { query: 'alpha-cross-1', scope: 'team' }, 'tj@example.com');
check('tj organization search finds suren organization memory', tjSearch.status === 200 && has(tjSearch.body.matches, 'alpha-cross-1'));
const tjInject = await hit('POST', '/v4/inject', 'tj', { query: 'launch city gamma-cross-3', scope: 'team' }, 'tj@example.com');
check('tj organization recall injects suren organization memory', has(tjInject.body, 'gamma-cross-3'));

// TJ saves; Suren sees it.
const tjSave = await hit('POST', '/v3/documents', 'tj', { title: 'Org', text: 'tj org note epsilon-cross-5', source: 'memory', scope: 'team' }, 'tj@example.com');
const surenList = await hit('POST', '/v3/documents/list', 'suren', { scope: 'team' }, 'suren@example.com');
check('suren sees tj organization memory', tjSave.status === 200 && has(surenList.body.documents, 'epsilon-cross-5'));

// Personal stays private in both directions.
await hit('POST', '/v3/documents', 'suren', { title: 'Private', text: 'suren private note zeta-cross-6', source: 'memory', scope: 'private' }, 'suren@example.com');
const tjAll = await hit('POST', '/v3/documents/list', 'tj', { scope: 'all' }, 'tj@example.com');
check('tj never sees suren personal memory', !has(tjAll.body.documents, 'zeta-cross-6'));

// A solo user with no shared team still saves to their own team brain.
const soloBoot = await hit('POST', '/v4/teams/bootstrap', 'solo', { orgName: 'Solo', displayName: 'Solo' }, 'solo@example.com');
const soloTag = 'tm_' + soloBoot.body.team?.id;
const soloSave = await hit('POST', '/v3/documents', 'solo', { title: 'Org', text: 'solo org note eta-cross-7', source: 'memory', scope: 'team' }, 'solo@example.com');
check('a user with only their own team brain still saves there', soloSave.status === 200 && stored('eta-cross-7')?.containerTag === soloTag, String(stored('eta-cross-7')?.containerTag));

server.close();
if (failures.length) {
  console.error('\n' + failures.length + ' cross-member check(s) failed');
  process.exit(1);
}
console.log('\ncross-member checks passed');
