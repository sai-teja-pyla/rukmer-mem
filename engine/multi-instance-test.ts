/**
 * Multi-instance GCS persistence and short contextual answers.
 * Run: npm run multi-instance
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-instances-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.NODE_ENV = 'test';
process.env.RUKMER_LOCAL_EXTRACT = '1';
process.env.MEMORY_GCS_BUCKET = 'unit-private-bucket';
delete process.env.K_SERVICE;
delete process.env.MEMORY_DATA_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.XAI_API_KEY;
delete process.env.GROK_API_KEY;

const core = await import('./core.js');
const { preferenceFromContext } = await import('./quality.js');
const { rememberTranscript, searchMemory } = await import('./pipeline.js');
const { eraseMemory } = await import('./governance.js');
const { homeTag } = await import('./tenancy.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

type Stored = {
  data: Buffer;
  generation: number;
};
const objects = new Map<string, Stored>();
const stats = { metadata: 0, downloads: 0 };

core.setGcsClientForTests((bucket) => ({
  file(name: string) {
    const key = `${bucket}/${name}`;
    return {
      async save(data: string | Buffer, opts: { preconditionOpts?: { ifGenerationMatch?: number } }) {
        const current = objects.get(key);
        const match = opts?.preconditionOpts?.ifGenerationMatch;
        const generation = current?.generation ?? 0;
        if (match !== undefined && Number(match) !== generation) {
          const err = new Error('precondition failed') as Error & { code: number };
          err.code = 412;
          throw err;
        }
        objects.set(key, { data: Buffer.from(data), generation: generation + 1 });
      },
      async download() {
        stats.downloads += 1;
        const current = objects.get(key);
        if (!current) {
          const err = new Error('missing') as Error & { code: number };
          err.code = 404;
          throw err;
        }
        return [current.data] as [Buffer];
      },
      async getMetadata() {
        stats.metadata += 1;
        const current = objects.get(key);
        if (!current) {
          const err = new Error('missing') as Error & { code: number };
          err.code = 404;
          throw err;
        }
        return [{ generation: current.generation }];
      },
    };
  },
}));

function storedSnapshot() {
  const key = `${process.env.MEMORY_GCS_BUCKET}/engine/engine.json`;
  const obj = objects.get(key);
  if (!obj) throw new Error(`missing ${key}`);
  return core.decodeState(obj.data.toString('utf8'));
}

const tag = 'u_persistuser';
function doc(id: string, text: string, forgotten = false) {
  return {
    id,
    containerTag: tag,
    title: text,
    source: 'playground',
    mime: 'text/plain',
    text,
    createdAt: '2026-12-12T00:00:00.000Z',
    forgotten,
  };
}
function triple(id: string, object: string, isLatest = true) {
  return {
    id,
    containerTag: tag,
    subject: 'User',
    predicate: 'prefers',
    object,
    evidence: object,
    isLatest,
    derived: false,
    validFrom: '2026-12-12T00:00:00.000Z',
    validTo: isLatest ? null : '2026-12-12T00:00:01.000Z',
    kind: 'assert' as const,
    ...(isLatest ? {} : { gov: { deletedAt: '2026-12-12T00:00:01.000Z', ownerId: 'persistuser', tenantId: tag, visibility: 'private' as const, createdBy: 'persistuser', memoryKind: 'fact' as const } }),
  };
}
function key(hash: string) {
  return {
    id: `key_${hash}`,
    name: hash,
    prefix: 'rk_live_test',
    hash,
    createdAt: '2026-12-12T00:00:00.000Z',
    lastUsed: null,
    ownerUid: 'persistuser',
  };
}
function chunk(id: string, docId: string, text: string) {
  return {
    id,
    docId,
    containerTag: tag,
    text,
    index: 0,
    embedding: [] as number[],
    hash: id,
    createdAt: '2026-12-12T00:00:00.000Z',
    forgotten: false,
    source: 'playground',
  };
}

const higherWinsDelete = core.mergeStoredState(
  {
    rev: 2,
    documents: [doc('d1', 'gone', true)],
    triples: [triple('t1', 'coffee', false)],
  },
  {
    rev: 9,
    documents: [doc('d1', 'live'), doc('d2', 'tea')],
    triples: [triple('t1', 'coffee', true), triple('t2', 'tea', true)],
  }
);
check('a delete beats a newer live copy of the same id', higherWinsDelete.documents.find((row) => row.id === 'd1')?.forgotten === true);
check('the other instance still contributes its new document', higherWinsDelete.documents.some((row) => row.id === 'd2' && row.text === 'tea'));
check('a superseded fact stays superseded', higherWinsDelete.triples.find((row) => row.id === 't1')?.isLatest === false);
check('a new fact from the newer snapshot survives', higherWinsDelete.triples.some((row) => row.id === 't2' && row.object === 'tea'));

const bothNew = core.mergeStoredState(
  { rev: 4, documents: [doc('left', 'User prefers coffee')], apiKeys: [key('k-a')] },
  { rev: 9, documents: [doc('right', 'User prefers tea')], apiKeys: [key('k-b')] }
);
check(
  'a higher rev does not drop the other instance documents or keys',
  ['left', 'right'].every((id) => bothNew.documents.some((row) => row.id === id)) &&
    ['k-a', 'k-b'].every((hash) => bothNew.apiKeys.some((row) => row.hash === hash))
);

const tombstoned = core.mergeStoredState(
  { rev: 4, documents: [doc('doc_old', 'water'), doc('doc_new', 'chai')], tombstones: [{ id: 'doc_old', at: '2026-12-12T00:00:02.000Z' }], apiKeys: [] },
  { rev: 3, documents: [doc('doc_old', 'water')], apiKeys: [key('k-old'), key('k-kept')], tombstones: [{ id: 'key:k-old', at: '2026-12-12T00:00:02.000Z' }] }
);
check('a tombstoned document does not resurrect', !tombstoned.documents.some((row) => row.id === 'doc_old') && tombstoned.documents.some((row) => row.id === 'doc_new'));
check('a tombstoned api key does not resurrect', !tombstoned.apiKeys.some((row) => row.hash === 'k-old') && tombstoned.apiKeys.some((row) => row.hash === 'k-kept'));

const sameRev = core.mergeStoredState(
  { rev: 4, browserPairs: [{ hash: 'h1', uid: 'persistuser', exp: 9 }], apiKeys: [] },
  { rev: 4, browserPairs: [], apiKeys: [key('k1')] }
);
check('same-revision keys and pairs still union', sameRev.rev === 5 && sameRev.browserPairs.some((row) => row.hash === 'h1') && sameRev.apiKeys.some((row) => row.hash === 'k1'));

const state = core.getState();
state.documents = [doc('doc_base', 'User prefers water')];
state.chunks = [chunk('chk_base', 'doc_base', 'User prefers water')];
state.triples = [triple('trp_base', 'water')];
state.apiKeys = [key('k-old')];
state.tombstones = [];
state.rev = 1;
await core.persistNow();
const boot = core.captureStoreForTests();

core.restoreStoreForTests(boot);
core.getState().documents.push(doc('doc_a', 'User prefers coffee'));
core.getState().triples.push(triple('trp_a', 'coffee'));
core.getState().apiKeys.push(key('k-a'));
core.getState().rev = 5;
await core.persistNow();

core.restoreStoreForTests(boot);
stats.metadata = 0;
stats.downloads = 0;
await core.refreshStateIfStale({ force: true });
const afterRead = core.getState();
check('instance B reloads a memory instance A wrote', afterRead.documents.some((row) => row.id === 'doc_a' && /coffee/i.test(row.text)));
check('instance B reloads the fact instance A wrote', afterRead.triples.some((row) => row.id === 'trp_a' && row.object === 'coffee'));
check('instance B reloads the api key instance A wrote', afterRead.apiKeys.some((row) => row.hash === 'k-a'));
const metadataAfterRefresh = stats.metadata;
const downloadsAfterRefresh = stats.downloads;
for (let i = 0; i < 200; i += 1) core.getState();
check('in-memory reads do not hit GCS', stats.metadata === metadataAfterRefresh && stats.downloads === downloadsAfterRefresh);
await core.refreshStateIfStale({ force: true });
check('a second read of the same generation does not download the object', stats.downloads === downloadsAfterRefresh && stats.metadata > metadataAfterRefresh);

core.restoreStoreForTests(boot);
core.getState().documents.push(doc('doc_b', 'User prefers tea'));
core.getState().triples.push(triple('trp_b', 'tea'));
core.getState().apiKeys.push(key('k-b'));
core.noteTombstones(['doc_base', 'chk_base', 'trp_base', 'key:k-old']);
core.getState().documents = core.getState().documents.filter((row) => row.id !== 'doc_base');
core.getState().chunks = core.getState().chunks.filter((row) => row.id !== 'chk_base');
core.getState().triples = core.getState().triples.filter((row) => row.id !== 'trp_base');
core.getState().apiKeys = core.getState().apiKeys.filter((row) => row.hash !== 'k-old');
core.getState().rev = 9;
await core.persistNow();
const mergedRemote = storedSnapshot();
const ids = (mergedRemote.documents || []).map((row) => row.id);
check(
  'a conflicting write keeps both new memories',
  ids.includes('doc_a') && ids.includes('doc_b'),
  ids.join(',')
);
check('a conflicting write drops the deleted memory', !ids.includes('doc_base') && !(mergedRemote.chunks || []).some((row) => row.id === 'chk_base' || row.docId === 'doc_base'));
check(
  'a conflicting write keeps both new facts and drops the deleted fact',
  (mergedRemote.triples || []).some((row) => row.id === 'trp_a') &&
    (mergedRemote.triples || []).some((row) => row.id === 'trp_b') &&
    !(mergedRemote.triples || []).some((row) => row.id === 'trp_base')
);
check(
  'a conflicting write merges api keys and honours a deleted key',
  (mergedRemote.apiKeys || []).some((row) => row.hash === 'k-a') &&
    (mergedRemote.apiKeys || []).some((row) => row.hash === 'k-b') &&
    !(mergedRemote.apiKeys || []).some((row) => row.hash === 'k-old')
);
check('tombstones are stored with the merge', (mergedRemote.tombstones || []).some((row) => row.id === 'doc_base'));

core.restoreStoreForTests(boot);
await core.refreshStateIfStale({ force: true });
const visible = core.getState();
check(
  'a stale instance sees the merged memories and not the delete',
  visible.documents.some((row) => row.id === 'doc_a') &&
    visible.documents.some((row) => row.id === 'doc_b') &&
    !visible.documents.some((row) => row.id === 'doc_base')
);

core.getState().documents.push(doc('doc_erase', 'User prefers soda'));
const erased = eraseMemory('persistuser', 'doc_erase');
await core.persistNow();
check('erase removes the row and records a tombstone', erased.ok === true && !core.getState().documents.some((row) => row.id === 'doc_erase') && core.getState().tombstones.some((row) => row.id === 'doc_erase'));
const erasedRemote = storedSnapshot();
check('the tombstone is what GCS stores', (erasedRemote.tombstones || []).some((row) => row.id === 'doc_erase') && !(erasedRemote.documents || []).some((row) => row.id === 'doc_erase'));

const express = (await import('express')).default;
const { mountMemoryEngine } = await import('./routes.js');
const app = express();
app.use(express.json());
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
});
const port = (server.address() as { port: number }).port;
core.restoreStoreForTests(boot);
const listed = await fetch(`http://127.0.0.1:${port}/v3/documents/list`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-rukmer-user': 'persistuser' },
  body: JSON.stringify({ containerTag: tag }),
});
const listedBody = await listed.json();
const listedText = JSON.stringify(listedBody);
check('a refreshed request sees the other instance memories', listed.status === 200 && /coffee/i.test(listedText) && /tea/i.test(listedText), listedText.slice(0, 240));
check('a refreshed request hides the deleted memory', !/water/i.test(listedText), listedText.slice(0, 240));

const drinkContext = "what's my favourite drink\nI don't have anything stored in your memory about your favourite drink.";
for (const drink of ['coffee', 'tea', 'chai', 'latte']) {
  check(`${drink} is a preference answer`, preferenceFromContext(drink === 'coffee' ? '"coffee"' : drink, drinkContext) === `I like ${drink}`);
  const actor = `short${drink}`;
  const saved = await rememberTranscript({
    containerTag: homeTag(actor),
    source: 'playground',
    actorId: actor,
    messages: [
      { role: 'user', content: "what's my favourite drink" },
      { role: 'assistant', content: "I don't have anything stored in your memory about your favourite drink." },
      { role: 'user', content: drink === 'coffee' ? '"coffee"' : drink },
    ],
  });
  const recalled = await searchMemory("what's my favourite drink", { containerTag: homeTag(actor), actorId: actor, topK: 4, strictness: 0.4 });
  check(
    `${drink} is saved and recalled`,
    saved.skipped !== true && recalled.matches.some((hit) => new RegExp(drink, 'i').test(`${hit.text} ${hit.title || ''}`)),
    JSON.stringify({ skipped: saved.skipped, reason: saved.reason, hits: recalled.matches.map((hit) => hit.text).slice(0, 3) })
  );
}
for (const noise of ['thanks', 'ok', 'yes', 'no', 'hi']) {
  check(`${noise} is not a preference answer`, preferenceFromContext(noise, drinkContext) === '');
  const actor = `ack${noise}`;
  const saved = await rememberTranscript({
    containerTag: homeTag(actor),
    source: 'playground',
    actorId: actor,
    messages: [
      { role: 'assistant', content: 'What coffee do you like?' },
      { role: 'user', content: noise },
    ],
  });
  check(`${noise} is not saved`, saved.skipped === true, JSON.stringify({ skipped: saved.skipped, reason: saved.reason }));
}
const bare = await rememberTranscript({
  containerTag: homeTag('barecoffee'),
  source: 'playground',
  actorId: 'barecoffee',
  messages: [{ role: 'user', content: 'coffee' }],
});
check('coffee without a drink question is not saved', bare.skipped === true, JSON.stringify({ skipped: bare.skipped, reason: bare.reason }));

server.close();
core.discardPendingPersistForTests();
core.setGcsClientForTests(null);
if (failures.length) {
  console.error(`\n${failures.length} multi-instance check(s) failed`);
  process.exit(1);
}
console.log('\nmulti-instance checks passed');
