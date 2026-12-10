/**
 * Launch blockers: org saves, fact updates, fresh-chat recall, and space privacy.
 * Run: npm run launch-blockers
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-launch-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.NODE_ENV = 'test';
process.env.RUKMER_LOCAL_EXTRACT = '1';
delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.XAI_API_KEY;
delete process.env.GROK_API_KEY;

const { looksLikeDurableFact } = await import('./quality.js');
const { heuristicExtract } = await import('./llm.js');
const { homeTag } = await import('./tenancy.js');
const { createTeam } = await import('./governance.js');
const { getState } = await import('./core.js');
const { rememberTranscript, listDocuments, searchMemory } = await import('./pipeline.js');
const { buildMemoryInjection } = await import('./inject.js');
const { spaceSaveLabel } = await import('./spaces.js');
const { composerSpaceName, storedMemoryScope } = await import('../src/pages/console/playgroundSession.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

check('a drink correction is durable', looksLikeDurableFact('actually I switched to a cortado') === true);
check('a usual drink is durable', looksLikeDurableFact('my usual drink is a latte') === true);
check('thanks is still not durable', looksLikeDurableFact('Thanks that was helpful') === false);
check('a drink question is still not durable', looksLikeDurableFact('what is my usual drink?') === false);
check(
  'a switch extracts the new drink',
  heuristicExtract('actually I switched to a cortado').triples.some((row) => row.predicate === 'prefers' && /cortado/i.test(row.object))
);
check(
  'a usual drink extracts the drink',
  heuristicExtract('my usual drink is a latte').triples.some((row) => row.predicate === 'prefers' && /latte/i.test(row.object))
);

const actor = 'launchuser';
const personal = homeTag(actor);
const team = createTeam(actor, 'Launch Org');
const orgTag = `tm_${team.id}`;

const orgSave = await rememberTranscript({
  containerTag: personal,
  source: 'playground',
  actorId: actor,
  scope: 'team',
  messages: [{ role: 'user', content: 'our launch date is Dec 11' }],
});
const personalDocs = listDocuments(personal, actor).map((doc) => `${doc.title} ${doc.preview} ${doc.originalText || ''}`);
const orgDocs = listDocuments(orgTag, actor).map((doc) => `${doc.title} ${doc.preview} ${doc.originalText || ''}`);
check('org save is not skipped', orgSave.skipped !== true, JSON.stringify(orgSave).slice(0, 240));
check('org save is labeled Organization', spaceSaveLabel(actor, orgSave.document?.containerTag || '') === 'Organization');
check('launch date is stored in the organization', orgDocs.some((text) => /dec 11/i.test(text)), orgDocs.join(' | ').slice(0, 240));
check('launch date is not stored in personal', personalDocs.every((text) => !/dec 11/i.test(text)), personalDocs.join(' | ').slice(0, 240));

const first = await rememberTranscript({
  containerTag: personal,
  source: 'playground',
  actorId: actor,
  messages: [{ role: 'user', content: 'my usual drink is a latte' }],
});
const prefs = () => getState().triples.filter((row) => row.containerTag === personal && row.predicate === 'prefers');
check('the first drink is saved', first.skipped !== true && prefs().some((row) => row.isLatest !== false && /latte/i.test(row.object)));
const update = await rememberTranscript({
  containerTag: personal,
  source: 'playground',
  actorId: actor,
  messages: [{ role: 'user', content: 'actually I switched to a cortado' }],
});
const latest = prefs().filter((row) => row.isLatest !== false);
const retired = prefs().filter((row) => row.isLatest === false);
check('the correction is saved', update.skipped !== true && update.reason !== 'not-durable', JSON.stringify(update).slice(0, 240));
check('cortado replaces latte', latest.some((row) => /cortado/i.test(row.object)) && !latest.some((row) => /latte/i.test(row.object)));
check('the old drink is superseded', retired.some((row) => /latte/i.test(row.object)));

const recalled = await buildMemoryInjection('what is my usual drink?', personal, {
  actorId: actor,
  topK: 4,
  strictness: 0.4,
  containerTags: [personal],
});
const recalledText = `${recalled.injection} ${(recalled.retrieved.matches || []).map((hit) => `${hit.title || ''} ${hit.text || ''}`).join('\n')}`.toLowerCase();
check('a fresh question recalls the new drink', recalledText.includes('cortado'), recalledText.slice(0, 400));
check('a fresh question does not answer with the old drink', !recalledText.includes('latte'), recalledText.slice(0, 400));

const secret = await rememberTranscript({
  containerTag: personal,
  source: 'playground',
  actorId: actor,
  messages: [{ role: 'user', content: 'I like espresso' }],
});
check('personal espresso exists', secret.skipped !== true);
const guarded = await searchMemory('What coffee do I like?', {
  containerTag: orgTag,
  containerTags: [orgTag],
  probeTags: [personal],
  actorId: actor,
  topK: 4,
  strictness: 0.4,
});
const guardedInjection = await buildMemoryInjection('What coffee do I like?', orgTag, {
  actorId: actor,
  topK: 4,
  strictness: 0.4,
  containerTags: [orgTag],
  probeTags: [personal],
});
const guardedHint = (guarded as { otherSpaceHint?: { found?: boolean } }).otherSpaceHint;
const guardedBlob = JSON.stringify({ matches: guarded.matches, hint: guardedHint, system: guardedInjection.system, injection: guardedInjection.injection }).toLowerCase();
check('organization search does not return the personal drink', !guardedBlob.includes('espresso'), guardedBlob.slice(0, 400));
check('organization search does not hint that personal memory exists', !guardedHint && !/personal space/i.test(guardedInjection.system), guardedBlob.slice(0, 400));

check('a stored organization scope survives reload', storedMemoryScope('team') === 'team' && storedMemoryScope(null) === 'private');
check(
  'the composer names the organization when that scope is selected',
  composerSpaceName('team', personal, 'Personal') === 'Organization' && composerSpaceName('private', personal, 'Personal') === 'Personal'
);
check('chat history uses the organization label', `Chat history · ${composerSpaceName('team', orgTag, 'Team')}` === 'Chat history · Organization');

if (failures.length) {
  console.error(`\n${failures.length} launch blocker check(s) failed`);
  process.exit(1);
}
console.log('\nlaunch blocker checks passed');
