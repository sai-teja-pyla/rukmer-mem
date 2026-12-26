/**
 * Organization memory routing and team invite membership.
 * Run: npm run org-invite
 */
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTeamInviteMailerForTests, type TeamInviteMail } from '../src/utils/mailer.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-org-invite-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.RUKMER_LOCAL_EXTRACT = '1';
process.env.NODE_ENV = 'test';
delete process.env.K_SERVICE;
delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;

const sentMails: TeamInviteMail[] = [];
setTeamInviteMailerForTests(async (input) => {
  sentMails.push(input);
  return { success: true };
});

const { mountMemoryEngine } = await import('./routes.js');
const { getState } = await import('./core.js');
const { spaceLabel } = await import('../src/services/spaceLabel.js');
const { memorySpaceLabel, readTagsFor, resolveWriteTag } = await import('./spaces.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const app = express();
app.use(express.json());
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
});
const port = (server.address() as { port: number }).port;

async function hit(method: string, urlPath: string, user: string, body?: unknown, email = '', verified = false) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-rukmer-user': user };
  if (email) headers['x-rukmer-email'] = email;
  if (verified) headers['x-rukmer-email-verified'] = '1';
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

function has(blob: unknown, marker: string) {
  return JSON.stringify(blob).includes(marker);
}

const boot = await hit('POST', '/v4/teams/bootstrap', 'ada', { orgName: 'Rukmer', displayName: 'Ada' }, 'ada@rukmer.com', true);
const teamId = boot.body.team?.id as string;
const orgId = boot.body.org?.id as string;
const teamTag = `tm_${teamId}`;
check('ada bootstraps an organization', boot.status === 200 && !!teamId && String(orgId).startsWith('org_'));

const orgMarker = 'org-memory-marker-cedar-41';
const personalMarker = 'personal-memory-marker-quartz-19';
const orgSave = await hit('POST', '/v3/documents', 'ada', {
  title: 'Launch window',
  text: `our launch window is ${orgMarker}`,
  source: 'memory',
  containerTag: 'u_ada',
  scope: 'team',
});
const storedOrg = getState().documents.find((doc) => String(doc.text).includes(orgMarker));
check('organization save writes the team brain, not personal', orgSave.status === 200 && storedOrg?.containerTag === teamTag && storedOrg?.gov?.visibility === 'team');

const orgTagSave = await hit('POST', '/v3/documents', 'ada', {
  title: 'Org tag remap',
  text: 'org tag writes land on the organization brain maple-org-22',
  containerTag: orgId,
  scope: 'team',
});
const storedOrgTag = getState().documents.find((doc) => String(doc.text).includes('maple-org-22'));
check('an org tag save is stored on the organization team brain', orgTagSave.status === 200 && storedOrgTag?.containerTag === teamTag);

const personalSave = await hit('POST', '/v3/documents', 'ada', {
  title: 'Private note',
  text: `my private code is ${personalMarker}`,
  source: 'memory',
  scope: 'private',
});
check('personal save stays private', personalSave.status === 200 && getState().documents.some((doc) => String(doc.text).includes(personalMarker) && doc.containerTag === 'u_ada'));

const listOrg = await hit('POST', '/v3/documents/list', 'ada', { scope: 'team', containerTag: 'u_ada' });
const listPersonal = await hit('POST', '/v3/documents/list', 'ada', { scope: 'private', containerTag: 'u_ada' });
const listAll = await hit('POST', '/v3/documents/list', 'ada', { scope: 'all' });
check('organization list returns the organization memory', listOrg.status === 200 && has(listOrg.body.documents, orgMarker) && has(listOrg.body.documents, 'maple-org-22'));
check('organization list does not return the personal memory', !has(listOrg.body.documents, personalMarker));
check('personal list returns the personal memory', has(listPersonal.body.documents, personalMarker));
check('personal list never shows organization memories', !has(listPersonal.body.documents, orgMarker) && !has(listPersonal.body.documents, 'maple-org-22'));
check(
  'all list labels organization memories as Organization',
  (listAll.body.documents || []).some((doc: { containerTag?: string; spaceLabel?: string }) => String(doc.containerTag || '').startsWith('tm_') && doc.spaceLabel === 'Organization')
);
check(
  'all list labels personal memories as Personal',
  (listAll.body.documents || []).some((doc: { containerTag?: string; spaceLabel?: string }) => doc.containerTag === 'u_ada' && doc.spaceLabel === 'Personal')
);

const searchOrg = await hit('POST', '/v4/search', 'ada', { query: orgMarker, scope: 'team', containerTag: 'u_ada' });
const searchPersonal = await hit('POST', '/v4/search', 'ada', { query: personalMarker, scope: 'private' });
const searchOrgPrivate = await hit('POST', '/v4/search', 'ada', { query: orgMarker, scope: 'private' });
const injectOrg = await hit('POST', '/v4/inject', 'ada', { query: orgMarker, scope: 'team', containerTag: teamTag });
check('organization search finds the organization memory', searchOrg.status === 200 && has(searchOrg.body.matches, orgMarker));
check('personal search finds the personal memory', has(searchPersonal.body.matches, personalMarker));
check('personal search does not find the organization memory', !has(searchOrgPrivate.body.matches, orgMarker));
check('organization recall injects the organization memory', has(injectOrg.body, orgMarker));

const tagsOrg = await hit('GET', '/v3/tags?scope=team', 'ada');
const tagsPersonal = await hit('GET', '/v3/tags?scope=private', 'ada');
const orgTagRow = (tagsOrg.body.tags || []).find((row: { tag: string }) => row.tag === teamTag);
check('organization container tags include the team brain', !!orgTagRow && Number(orgTagRow.documents) >= 2);
check('organization container tags hide the personal tag', !(tagsOrg.body.tags || []).some((row: { tag: string }) => row.tag === 'u_ada'));
check('personal container tags hide the organization tag', !(tagsPersonal.body.tags || []).some((row: { tag: string }) => String(row.tag).startsWith('tm_')));
check('tm tags are labeled Organization', spaceLabel(teamTag).label === 'Organization' && memorySpaceLabel(teamTag) === 'Organization');
check('organization writes never fall back to personal', resolveWriteTag('ada', 'team', 'u_ada').tag === teamTag);
check('organization reads include the team brain', readTagsFor('ada', { scope: 'team' }).includes(teamTag));

const remember = await hit('POST', '/v4/remember', 'ada', {
  messages: [{ role: 'user', content: 'our offsite is in lisbon-orchid-8' }],
  source: 'playground',
  scope: 'team',
  containerTag: 'u_ada',
});
check('playground remember in organization scope stores on the team brain', remember.body.document?.containerTag === teamTag || getState().documents.some((doc) => /lisbon-orchid-8/.test(String(doc.text) + String(doc.originalText || '')) && doc.containerTag === teamTag));

const noriBoot = await hit('POST', '/v4/teams/bootstrap', 'nori', { orgName: 'Nori Org', displayName: 'Nori' }, 'nori@rukmer.com', true);
check('nori has an account before the invite', noriBoot.status === 200);

const pendingInvite = await hit('POST', `/v4/teams/${teamId}/invites`, 'ada', { email: 'Pat@Example.com', role: 'member' }, 'ada@rukmer.com', true);
const pendingList = await hit('GET', '/v4/teams', 'ada', undefined, 'ada@rukmer.com', true);
const pendingRow = (pendingList.body.teams || []).flatMap((row: { invites?: { email?: string; status?: string }[] }) => row.invites || []).find((row: { email?: string }) => row.email === 'pat@example.com');
const pendingMember = (pendingList.body.teams || []).flatMap((row: { members?: { email?: string }[] }) => row.members || []).find((row: { email?: string }) => row.email === 'pat@example.com');
check('unknown emails stay pending invites, not members', pendingInvite.status === 200 && pendingRow?.status === 'pending' && !pendingMember && !!pendingInvite.body.inviteUrl);
check('invite email is normalized to lowercase', pendingInvite.body.email === 'pat@example.com');

const multi = await hit('POST', `/v4/teams/${teamId}/invites`, 'ada', { emails: ['one@example.com', 'two@example.com'], role: 'admin' }, 'ada@rukmer.com', true);
check('multiple emails can be invited in one request', multi.status === 200 && (multi.body.results || []).length === 2 && (multi.body.results || []).every((row: { inviteUrl?: string }) => !!row.inviteUrl));

const instant = await hit('POST', `/v4/teams/${teamId}/invites`, 'ada', { email: 'Nori@Rukmer.com', role: 'member' }, 'ada@rukmer.com', true);
const afterInstant = await hit('GET', '/v4/teams', 'ada', undefined, 'ada@rukmer.com', true);
const noriMember = (afterInstant.body.teams || []).flatMap((row: { members?: { uid?: string; email?: string; status?: string }[] }) => row.members || []).find((row: { uid?: string }) => row.uid === 'nori');
check('an existing verified account is added immediately', instant.status === 200 && instant.body.added === true && noriMember?.status === 'active' && noriMember?.email === 'nori@rukmer.com');

const noriOrgSearch = await hit('POST', '/v4/search', 'nori', { query: orgMarker, scope: 'team' }, 'nori@rukmer.com', true);
const noriPersonal = await hit('POST', '/v4/search', 'nori', { query: personalMarker, scope: 'all' }, 'nori@rukmer.com', true);
check('the added teammate can read organization memory', noriOrgSearch.status === 200 && has(noriOrgSearch.body.matches, orgMarker));
check('the added teammate cannot read ada personal memory', !has(noriPersonal.body.matches, personalMarker));

const late = await hit('POST', `/v4/teams/${teamId}/invites`, 'ada', { email: 'suren@rukmer.com' }, 'ada@rukmer.com', true);
check('suren starts as a pending invite', late.status === 200 && late.body.status === 'pending');
const beforeJoin = await hit('GET', '/v4/teams', 'suren', undefined, 'suren@rukmer.com', true);
const surenTeams = await hit('GET', '/v4/teams', 'suren', undefined, 'SUREn@Rukmer.com', true);
const surenOnAda = (surenTeams.body.teams || []).some((row: { id: string }) => row.id === teamId);
const adaRoster = await hit('GET', '/v4/teams', 'ada', undefined, 'ada@rukmer.com', true);
const surenMember = (adaRoster.body.teams || []).flatMap((row: { members?: { uid?: string; email?: string; status?: string }[] }) => row.members || []).find((row: { uid?: string }) => row.uid === 'suren');
const surenStillInvited = (adaRoster.body.teams || []).flatMap((row: { invites?: { email?: string }[] }) => row.invites || []).some((row: { email?: string }) => row.email === 'suren@rukmer.com');
check('a verified login claims the pending invite by normalized email', beforeJoin.status === 200 && surenOnAda && surenMember?.status === 'active' && !surenStillInvited);

const surenRead = await hit('POST', '/v3/documents/list', 'suren', { scope: 'team' }, 'suren@rukmer.com', true);
check('claimed members can list organization memories', has(surenRead.body.documents, orgMarker));

const mcp = await hit('POST', '/v4/tools/execute', 'nori', { name: 'searchMemories', arguments: { query: orgMarker, scope: 'team' } }, 'nori@rukmer.com', true);
check('MCP organization search returns the organization memory', has(mcp.body, orgMarker));

server.close();
if (failures.length) {
  console.error(`\n${failures.length} org/invite check(s) failed`);
  process.exit(1);
}
console.log('\norg/invite checks passed');
