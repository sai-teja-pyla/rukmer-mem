/**
 * MCP handshake, Streamable HTTP, OAuth discovery, and tool execution.
 * Run: npm run mcp-oauth
 */
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rukmer-mcp-'));
process.env.MEMORY_DATA_DIR = dir;
process.env.RUKMER_LOCAL_EXTRACT = '1';
process.env.MEMORY_RATE_LIMIT = '100000';
delete process.env.GEMINI_API_KEY;
delete process.env.MEMORY_REQUIRE_AUTH;

const { bootMemoryEngine, mountMemoryEngine } = await import('./routes.js');
const { securityMiddleware } = await import('./security.js');
const { isAllowedOauthRedirect, parseCimdDocument, redirectUriMatches, resourceMatches } = await import('./oauth.js');
const { MEMORY_TOOLS } = await import('./tools.js');

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

await bootMemoryEngine();
const app = express();
app.use(securityMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
mountMemoryEngine(app);
const server = await new Promise<import('http').Server>((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const port = (server.address() as { port: number }).port;
const origin = `http://127.0.0.1:${port}`;

async function hit(urlPath: string, init: RequestInit = {}, user = '') {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-rukmer-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${origin}${urlPath}`, { ...init, headers });
  const text = await res.text();
  let body: any = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body, text };
}

check(
  'every memory tool has a title and annotations',
  MEMORY_TOOLS.every((tool) => tool.annotations?.title && typeof tool.annotations.readOnlyHint === 'boolean' && typeof tool.annotations.destructiveHint === 'boolean')
);
check('chatgpt redirect is allowed', isAllowedOauthRedirect('https://chatgpt.com/connector_platform_oauth_redirect'));
check('chatgpt callback-id redirect is allowed', isAllowedOauthRedirect('https://chatgpt.com/connector/oauth/abc123'));
check('claude redirect is allowed', isAllowedOauthRedirect('https://claude.ai/api/mcp/auth_callback'));
check('grok redirect is allowed', isAllowedOauthRedirect('https://grok.com/connectors-oauth-exchange-code/'));
check('loopback ports match without requiring the registered port', redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:3118/callback'));
check('resource accepts the MCP URL', resourceMatches(`${origin}/mcp`, origin) && resourceMatches(origin, origin));
check(
  'claude CIMD document parses',
  !!parseCimdDocument('https://claude.ai/oauth/mcp-oauth-client-metadata', {
    client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    client_name: 'Claude',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
    token_endpoint_auth_method: 'none',
  })
);

const prm = await hit('/.well-known/oauth-protected-resource');
check(
  'protected resource metadata is OAuth 2.1 header-only',
  prm.status === 200 &&
    prm.body.resource === `${origin}/mcp` &&
    Array.isArray(prm.body.authorization_servers) &&
    prm.body.authorization_servers[0] === origin &&
    JSON.stringify(prm.body.bearer_methods_supported) === JSON.stringify(['header']) &&
    !(prm.body.bearer_methods_supported || []).includes('query')
);
const prmMcp = await hit('/.well-known/oauth-protected-resource/mcp');
check('path-aware protected resource metadata is served', prmMcp.status === 200 && prmMcp.body.resource === `${origin}/mcp`);

const as = await hit('/.well-known/oauth-authorization-server');
check(
  'authorization server metadata is S256, CIMD, and RFC 9207',
  as.status === 200 &&
    as.body.issuer === origin &&
    JSON.stringify(as.body.code_challenge_methods_supported) === JSON.stringify(['S256']) &&
    as.body.client_id_metadata_document_supported === true &&
    as.body.authorization_response_iss_parameter_supported === true &&
    (as.body.grant_types_supported || []).includes('refresh_token')
);
const oidc = await hit('/.well-known/openid-configuration');
check('OpenID discovery mirrors authorization server metadata', oidc.status === 200 && oidc.body.issuer === origin && oidc.body.registration_endpoint === `${origin}/oauth/register`);

const unauth = await hit('/mcp', {
  method: 'POST',
  headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } }),
});
check(
  'unauthenticated MCP POST returns 401 with resource metadata',
  unauth.status === 401 &&
    String(unauth.headers.get('www-authenticate') || '').includes('resource_metadata=') &&
    String(unauth.headers.get('www-authenticate') || '').includes('/.well-known/oauth-protected-resource')
);

const queryToken = await hit('/mcp?api_key=rk_live_not_a_real_key', {
  method: 'POST',
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
});
check('MCP rejects query-string bearer tokens', queryToken.status === 401);

const preflight = await hit('/mcp', {
  method: 'OPTIONS',
  headers: {
    Origin: 'https://claude.ai',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization,content-type,mcp-protocol-version',
  },
});
check(
  'Claude browser preflight allows MCP headers',
  preflight.status === 204 &&
    preflight.headers.get('access-control-allow-origin') === 'https://claude.ai' &&
    String(preflight.headers.get('access-control-allow-headers') || '').toLowerCase().includes('mcp-protocol-version')
);

const grokReg = await hit('/oauth/register', {
  method: 'POST',
  body: JSON.stringify({
    redirect_uris: ['https://grok.com/connectors-oauth-exchange-code/'],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_name: 'Grok',
  }),
});
check('Grok can dynamically register', grokReg.status === 201 && !!grokReg.body.client_id && (grokReg.body.grant_types || []).includes('refresh_token'));

const chatgptReg = await hit('/oauth/register', {
  method: 'POST',
  body: JSON.stringify({ redirect_uris: ['https://chatgpt.com/connector/oauth/callback-1'] }),
});
check('ChatGPT callback-id URI can register', chatgptReg.status === 201 && !!chatgptReg.body.client_id);

const claudeReg = await hit('/oauth/register', {
  method: 'POST',
  body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }),
});
check('Claude redirect URI can register', claudeReg.status === 201 && !!claudeReg.body.client_id);

const authorize = await fetch(
  `${origin}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(claudeReg.body.client_id)}&redirect_uri=${encodeURIComponent('https://claude.ai/api/mcp/auth_callback')}&code_challenge=abc&code_challenge_method=S256&state=s1&resource=${encodeURIComponent(`${origin}/mcp`)}`,
  { redirect: 'manual' }
);
check('authorize redirects a signed-out browser to consent', authorize.status === 302 && String(authorize.headers.get('location') || '').includes('/connect/oauth?'));

const plainAuthorize = await fetch(
  `${origin}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(claudeReg.body.client_id)}&redirect_uri=${encodeURIComponent('https://claude.ai/api/mcp/auth_callback')}&code_challenge=abc&code_challenge_method=plain&state=s1`,
  { redirect: 'manual' }
);
check('authorize rejects PKCE plain', plainAuthorize.status === 302 && String(plainAuthorize.headers.get('location') || '').includes('error=invalid_request'));

const verifier = 'mcp-oauth-verifier';
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const issued = await hit(
  '/oauth/code',
  {
    method: 'POST',
    body: JSON.stringify({
      client_id: claudeReg.body.client_id,
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      state: 's1',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource: `${origin}/mcp`,
      scope: 'memory offline_access',
    }),
  },
  'mcpuser'
);
check('consent issues a code and RFC 9207 iss', issued.status === 200 && String(issued.body.redirect || '').includes('iss=') && String(issued.body.redirect || '').includes('code='));

const tokenForm = await hit('/oauth/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code: issued.body.code,
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    client_id: claudeReg.body.client_id,
    code_verifier: verifier,
    resource: `${origin}/mcp`,
  }).toString(),
});
check(
  'token endpoint accepts form encoding and returns a refresh token',
  tokenForm.status === 200 && String(tokenForm.body.access_token || '').startsWith('rk_live_') && !!tokenForm.body.refresh_token && tokenForm.body.token_type === 'Bearer'
);

const auth = { Authorization: `Bearer ${tokenForm.body.access_token}` };
const init = await hit('/mcp', {
  method: 'POST',
  headers: { ...auth, Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'chatgpt', version: '1' } },
  }),
});
check(
  'initialize negotiates the requested modern protocol',
  init.status === 200 && init.body.result?.protocolVersion === '2025-06-18' && init.body.result?.serverInfo?.name === 'rukmer-memory'
);

const listed = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
});
const tools = listed.body.result?.tools || [];
check(
  'tools/list includes title and annotations for every tool',
  listed.status === 200 &&
    tools.length === 3 &&
    tools.every((tool: any) => tool.title && tool.annotations?.title && typeof tool.annotations.readOnlyHint === 'boolean' && tool.inputSchema?.type === 'object')
);

const saved = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'addMemory', arguments: { text: 'Nori prefers oat milk in coffee.' } },
  }),
});
check('addMemory stores a durable fact', saved.status === 200 && String(saved.body.result?.content?.[0]?.text || '').includes('oat milk'));

const searched = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'searchMemories', arguments: { query: 'oat milk' } },
  }),
});
check('searchMemories finds the saved fact', searched.status === 200 && String(searched.body.result?.content?.[0]?.text || '').toLowerCase().includes('oat'));

const listedRecent = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'searchMemories', arguments: { query: '' } },
  }),
});
check('empty search lists recent memories', listedRecent.status === 200 && String(listedRecent.body.result?.content?.[0]?.text || '').includes('oat milk'));

const badTool = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'deleteEverything', arguments: {} },
  }),
});
check('unknown tools return an MCP error result', badTool.status === 200 && badTool.body.result?.isError === true);

const note = await hit('/mcp', {
  method: 'POST',
  headers: auth,
  body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
});
check('notifications return 202 with no body', note.status === 202 && !note.text);

const sse = await fetch(`${origin}/mcp`, { headers: { ...auth, Accept: 'text/event-stream' } });
const sseType = sse.headers.get('content-type') || '';
const reader = sse.body?.getReader();
const first = reader ? await reader.read() : { value: undefined };
await reader?.cancel();
check('GET /mcp opens an SSE stream', sse.status === 200 && sseType.includes('text/event-stream') && new TextDecoder().decode(first.value || new Uint8Array()).includes('rukmer-mcp'));

const getJson = await hit('/mcp', { headers: { ...auth, Accept: 'application/json' } });
check('GET /mcp without SSE accept is 405, not an info document', getJson.status === 405 && !getJson.body.hint);

const refreshed = await hit('/oauth/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokenForm.body.refresh_token }).toString(),
});
check('refresh rotates the access token', refreshed.status === 200 && refreshed.body.access_token !== tokenForm.body.access_token);
const stale = await hit('/mcp', {
  method: 'POST',
  headers: { Authorization: `Bearer ${tokenForm.body.access_token}` },
  body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'ping' }),
});
check('rotated access token is rejected', stale.status === 401);

const deny = await hit(
  '/oauth/deny',
  { method: 'POST', body: JSON.stringify({ redirect_uri: 'https://claude.ai/api/mcp/auth_callback', state: 's1' }) },
  'mcpuser'
);
check('deny returns the app with access_denied and iss', deny.status === 200 && String(deny.body.redirect || '').includes('error=access_denied') && String(deny.body.redirect || '').includes('iss='));

server.close();
if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}
console.log('\nmcp oauth checks passed');
