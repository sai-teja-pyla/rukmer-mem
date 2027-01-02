/**
 * Team-scope /v4/graph should stay well under 2s with 1500+ organization documents.
 * The previous entityCatalog enrichment scanned every entity against every document
 * and produced multi-second responses plus multi-megabyte JSON.
 * Run: npm run graph-perf
 */
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-graph-perf-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.NODE_ENV = 'test';
process.env.RUKMER_LOCAL_EXTRACT = '1';
delete process.env.K_SERVICE;
delete process.env.MEMORY_GCS_BUCKET;
delete process.env.MEMORY_REQUIRE_AUTH;
delete process.env.GEMINI_API_KEY;

const { bootMemoryEngine, mountMemoryEngine } = await import('./routes.js');
const { getState } = await import('./core.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const USER = 'perfuser';
const ORG = 'org_perf';
const DOCS = 1500;
const now = new Date().toISOString();

await bootMemoryEngine();
getState().orgs.push({ id: ORG, name: 'Perf Org', createdBy: USER, createdAt: now });
getState().orgMembers.push({ orgId: ORG, uid: USER, role: 'owner', status: 'active', joinedAt: now });

for (let i = 0; i < DOCS; i += 1) {
  const id = `doc_perf_${i}`;
  getState().documents.push({
    id,
    containerTag: ORG,
    title: `Org note ${i}`,
    source: 'memory',
    mime: 'text/plain',
    text: `Organization memory ${i} mentions Project Cedar and launch window ${i % 17}.`,
    createdAt: now,
    forgotten: false,
  });
  getState().triples.push({
    id: `trip_perf_${i}`,
    containerTag: ORG,
    subject: i % 2 === 0 ? 'Project Cedar' : `Owner ${i % 40}`,
    predicate: 'plans',
    object: `Milestone ${i % 25}`,
    evidence: `seed ${i}`,
    isLatest: true,
    derived: false,
    validFrom: now,
    validTo: null,
    kind: 'assert',
    gov: { ownerId: USER, tenantId: ORG, visibility: 'org', createdBy: USER, sourceRef: id, memoryKind: 'fact' },
  });
}
getState().entities.push(
  { id: 'ent_cedar', containerTag: ORG, name: 'Project Cedar', type: 'topic' },
  ...Array.from({ length: 40 }, (_, i) => ({ id: `ent_owner_${i}`, containerTag: ORG, name: `Owner ${i}`, type: 'topic' })),
  ...Array.from({ length: 25 }, (_, i) => ({ id: `ent_mile_${i}`, containerTag: ORG, name: `Milestone ${i}`, type: 'topic' }))
);

const app = express();
app.use(express.json());
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
});
const port = (server.address() as { port: number }).port;

const started = Date.now();
const res = await fetch(`http://127.0.0.1:${port}/v4/graph?scope=team`, {
  headers: { 'x-rukmer-user': USER, 'accept-encoding': 'gzip' },
});
const body = (await res.json()) as { nodes?: { type?: string; facts?: unknown[]; sourceDocuments?: unknown }[]; edges?: unknown[] };
const ms = Date.now() - started;
const jsonBytes = JSON.stringify(body).length;
const mentionFacts = (body.nodes || []).filter((node) => node.type === 'mention' && (node.facts || []).length);
check('team graph with 1500 org docs returns 200', res.status === 200 && Array.isArray(body.nodes) && body.nodes.length > 0);
check('team graph with 1500 org docs finishes well under 2s', ms < 2000, `${ms}ms json=${jsonBytes}B nodes=${(body.nodes || []).length}`);
check('graph payload omits unused catalog enrichment', (body.nodes || []).every((node) => node.sourceDocuments == null));
check('mention nodes do not repeat facts already carried by edges', mentionFacts.length === 0, `mentionsWithFacts=${mentionFacts.length}`);
console.log(`graph-perf scope=team docs=${DOCS} durationMs=${ms} jsonBytes=${jsonBytes} nodes=${(body.nodes || []).length} edges=${(body.edges || []).length}`);

server.close();

if (failures.length) {
  console.error(`\n${failures.length} graph perf check(s) failed`);
  process.exit(1);
}
console.log('\ngraph perf checks passed');
