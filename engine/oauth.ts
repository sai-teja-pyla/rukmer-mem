import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { getState, noteTombstones, persistNow, sha, uid, type OauthClientRec, type OauthCodeRec } from './core.js';
import { consumeRefresh, findKey, forgetKey, readRefresh, rememberKey, saveRefresh } from './keys.js';
import { ALLOWED_ORIGINS } from './security.js';

const ACCESS_TOKEN_TTL_SEC = 60 * 60;
const REFRESH_TOKEN_TTL_MS = 86400 * 30 * 1000;
const ALLOWED_SCOPES = ['memory', 'memory:read', 'memory:write', 'offline_access'] as const;

const ALLOWED_REDIRECT_HOSTS = new Set([
  'claude.ai',
  'claude.com',
  'chatgpt.com',
  'chat.openai.com',
  'platform.openai.com',
  'grok.com',
  'x.ai',
  'gemini.google.com',
  'aistudio.google.com',
  'makersuite.google.com',
  'localhost',
  '127.0.0.1',
  '::1',
  'app.rukmer.com',
  'cursor.com',
  'cursor.sh',
  'anthropic.com',
  'openai.com',
]);

const PUBLIC_HOSTS = new Set([
  'app.rukmer.com',
  'rukmer.com',
  'www.rukmer.com',
  'rukmer-saas.web.app',
  'rukmer-saas.firebaseapp.com',
  'rukmer-saas-service-361739908342.us-central1.run.app',
]);

const CIMD_HOSTS = [
  'chatgpt.com',
  'openai.com',
  'claude.ai',
  'claude.com',
  'anthropic.com',
  'grok.com',
  'x.ai',
  'cursor.com',
  'cursor.sh',
  'vscode.dev',
];

const cimdCache = new Map<string, { until: number; client: OauthClientRec }>();

export function publicOrigin(req: Request) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'app.rukmer.com').split(',')[0].trim().toLowerCase();
  const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return `http://${host}`;
  if (PUBLIC_HOSTS.has(hostname) || hostname.endsWith('.run.app')) return `https://${host}`;
  return 'https://app.rukmer.com';
}

function loopbackHost(host: string) {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function isAllowedOauthRedirect(redirectUri: string) {
  try {
    const u = new URL(redirectUri);
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    const loopback = loopbackHost(host);
    if (u.protocol !== 'https:' && !loopback) return false;
    if (host.endsWith('.chromiumapp.org') && host !== 'chromiumapp.org') return true;
    if (ALLOWED_REDIRECT_HOSTS.has(host)) return true;
    return ['cursor.com', 'cursor.sh', 'anthropic.com', 'openai.com', 'claude.ai', 'claude.com', 'chatgpt.com', 'grok.com', 'x.ai'].some(
      (root) => host === root || host.endsWith('.' + root)
    );
  } catch {
    return false;
  }
}

export function redirectUriMatches(registered: string, requested: string) {
  if (registered === requested) return true;
  try {
    const a = new URL(registered);
    const b = new URL(requested);
    if (!loopbackHost(a.hostname.toLowerCase()) || !loopbackHost(b.hostname.toLowerCase())) return false;
    return a.protocol === b.protocol && a.hostname.toLowerCase() === b.hostname.toLowerCase() && a.pathname === b.pathname && a.search === b.search;
  } catch {
    return false;
  }
}

function hostOk(redirectUri: string) {
  return isAllowedOauthRedirect(redirectUri);
}

function s256(v: string) {
  return crypto.createHash('sha256').update(v).digest('base64url');
}

function cors(req: Request, res: Response) {
  const origin = String(req.headers.origin || '');
  if (origin && (ALLOWED_ORIGINS.includes(origin) || hostOk(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, mcp-protocol-version, mcp-session-id');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate');
}

function resourceIds(origin: string) {
  return [`${origin}/mcp`, origin];
}

export function resourceMatches(resource: string, origin: string) {
  const value = String(resource || '').trim().replace(/\/$/, '');
  if (!value) return true;
  return resourceIds(origin).some((id) => id.replace(/\/$/, '') === value);
}

function parseScopes(raw: unknown) {
  const parts = String(raw || 'memory')
    .split(/[+\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const unique = [...new Set(parts.length ? parts : ['memory'])];
  if (unique.some((scope) => !(ALLOWED_SCOPES as readonly string[]).includes(scope))) return null;
  return unique;
}

function grantedScope(scopes: string[]) {
  if (scopes.includes('memory:read') && !scopes.includes('memory') && !scopes.includes('memory:write')) return 'memory:read';
  return 'memory';
}

function resourceMeta(req: Request) {
  const origin = publicOrigin(req);
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['memory', 'memory:read', 'memory:write', 'offline_access'],
    resource_documentation: `${origin}/docs#connect`,
  };
}

function asMeta(req: Request) {
  const origin = publicOrigin(req);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['memory', 'memory:read', 'memory:write', 'offline_access'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

function bodyOf(req: Request) {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  return b as Record<string, any>;
}

function oauthError(res: Response, status: number, error: string, description: string) {
  return res.status(status).json({ error, error_description: description });
}

function redirectWith(redirectUri: string, params: Record<string, string>) {
  const next = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value) next.searchParams.set(key, value);
  }
  return next.toString();
}

export const AGENT_CONNECTORS = ['cursor', 'claude-code', 'codex', 'cli', 'mcp', 'claude', 'chatgpt', 'grok', 'gemini', 'browser'] as const;
export type AgentConnector = (typeof AGENT_CONNECTORS)[number];
const CONNECTOR_APPS = ['claude', 'chatgpt', 'grok', 'gemini'] as const;
export type ConnectorApp = (typeof CONNECTOR_APPS)[number];

export function explicitConnector(value: unknown): AgentConnector | '' {
  const raw = String(value || '').trim().toLowerCase();
  return (AGENT_CONNECTORS as readonly string[]).includes(raw) ? (raw as AgentConnector) : '';
}

export function connectorFromRedirect(redirectUri: string, explicit = ''): AgentConnector | '' {
  const named = explicitConnector(explicit);
  if (named) return named;
  let host = '';
  try {
    host = new URL(redirectUri).hostname.toLowerCase();
  } catch {
    return '';
  }
  const is = (root: string) => host === root || host.endsWith('.' + root);
  if (is('claude.ai') || is('claude.com') || is('anthropic.com')) return 'claude';
  if (is('chatgpt.com') || is('openai.com')) return 'chatgpt';
  if (is('grok.com') || is('x.ai')) return 'grok';
  if (is('gemini.google.com') || is('aistudio.google.com') || is('makersuite.google.com')) return 'gemini';
  if (host.endsWith('.chromiumapp.org')) return 'browser';
  if (is('cursor.com') || is('cursor.sh')) return 'cursor';
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return 'cli';
  return '';
}

export function connectedAppsFor(uid: string): ConnectorApp[] {
  const keys = getState().apiKeys.filter((k) => k.ownerUid === uid && k.connector);
  return CONNECTOR_APPS.filter((id) => keys.some((k) => k.connector === id));
}

function cimdHostOk(host: string) {
  const name = host.toLowerCase();
  return CIMD_HOSTS.some((root) => name === root || name.endsWith('.' + root));
}

export function isCimdClientId(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.pathname && url.pathname !== '/' && !url.username && !url.password && cimdHostOk(url.hostname);
  } catch {
    return false;
  }
}

export function parseCimdDocument(clientId: string, doc: unknown): OauthClientRec | null {
  if (!doc || typeof doc !== 'object') return null;
  const row = doc as Record<string, unknown>;
  if (String(row.client_id || '') !== clientId) return null;
  const uris = Array.isArray(row.redirect_uris) ? row.redirect_uris.map(String).filter(Boolean) : [];
  if (!uris.length || uris.length > 12 || !uris.every((uri) => hostOk(uri))) return null;
  const method = String(row.token_endpoint_auth_method || 'none');
  const methods = Array.isArray(row.token_endpoint_auth_methods_supported)
    ? row.token_endpoint_auth_methods_supported.map(String)
    : [method];
  if (!methods.includes('none') && method !== 'none') return null;
  return {
    id: clientId,
    redirectUris: uris,
    createdAt: new Date().toISOString(),
    clientName: String(row.client_name || ''),
  };
}

async function fetchCimdClient(clientId: string): Promise<OauthClientRec | null> {
  const cached = cimdCache.get(clientId);
  if (cached && cached.until > Date.now()) return cached.client;
  if (!isCimdClientId(clientId)) return null;
  try {
    const res = await fetch(clientId, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status !== 200) return null;
    const text = await res.text();
    if (text.length > 32_000) return null;
    const client = parseCimdDocument(clientId, JSON.parse(text));
    if (!client) return null;
    cimdCache.set(clientId, { until: Date.now() + 10 * 60 * 1000, client });
    return client;
  } catch {
    return null;
  }
}

async function resolveClient(clientId: string): Promise<OauthClientRec | null> {
  if (!clientId) return null;
  const registered = getState().oauthClients.find((c) => c.id === clientId);
  if (registered) return registered;
  return fetchCimdClient(clientId);
}

function clientAllowsRedirect(client: OauthClientRec | null, redirectUri: string) {
  if (!hostOk(redirectUri)) return false;
  if (!client) return true;
  return client.redirectUris.some((uri) => redirectUriMatches(uri, redirectUri));
}

export function mountOauth(app: Express) {
  const wellKnown = [
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp',
    '/mcp/.well-known/oauth-protected-resource',
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-authorization-server/mcp',
    '/mcp/.well-known/oauth-authorization-server',
    '/.well-known/openid-configuration',
    '/.well-known/openid-configuration/mcp',
  ];

  for (const path of wellKnown) {
    app.options(path, (req, res) => {
      cors(req, res);
      res.status(204).end();
    });
    app.get(path, (req, res) => {
      cors(req, res);
      res.setHeader('Cache-Control', 'no-store');
      if (path.includes('protected-resource')) return res.json(resourceMeta(req));
      res.json(asMeta(req));
    });
  }

  app.options('/oauth/register', (req, res) => {
    cors(req, res);
    res.status(204).end();
  });
  app.options('/oauth/token', (req, res) => {
    cors(req, res);
    res.status(204).end();
  });
  app.options('/oauth/deny', (req, res) => {
    cors(req, res);
    res.status(204).end();
  });

  app.get('/oauth/authorize', async (req, res) => {
    const origin = publicOrigin(req);
    const redirectUri = String(req.query.redirect_uri || '');
    const state = String(req.query.state || '');
    if (!hostOk(redirectUri)) {
      return res.status(400).type('html').send('<!doctype html><title>Rukmer</title><p>This app sent an invalid return address. Close this window and start the connection again from ChatGPT, Claude, or Grok.</p>');
    }
    const fail = (error: string, description: string) =>
      res.redirect(302, redirectWith(redirectUri, { error, error_description: description, state, iss: origin }));
    if (String(req.query.response_type || 'code') !== 'code') return fail('unsupported_response_type', 'Rukmer only supports response_type=code.');
    if (!String(req.query.code_challenge || '')) return fail('invalid_request', 'This connection requires PKCE.');
    if (String(req.query.code_challenge_method || 'S256').toUpperCase() !== 'S256') return fail('invalid_request', 'Rukmer requires PKCE S256.');
    if (!resourceMatches(String(req.query.resource || ''), origin)) return fail('invalid_target', 'The resource does not match this Rukmer MCP server.');
    const scopes = parseScopes(req.query.scope);
    if (!scopes) return fail('invalid_scope', 'Rukmer does not support one of the requested scopes.');
    const clientId = String(req.query.client_id || '');
    if (clientId) {
      const client = await resolveClient(clientId);
      if (isCimdClientId(clientId) && !client) return fail('invalid_client', 'Rukmer could not verify this app.');
      if (client && !clientAllowsRedirect(client, redirectUri)) return fail('invalid_request', 'The return address is not registered for this app.');
    }
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query || {})) {
      if (typeof v === 'string') q.set(k, v);
    }
    res.redirect(302, `${origin}/connect/oauth?${q.toString()}`);
  });

  app.post('/oauth/register', async (req, res) => {
    cors(req, res);
    const body = bodyOf(req);
    const uris = ([] as string[])
      .concat(body.redirect_uris || body.redirectUris || [])
      .filter((u) => typeof u === 'string' && hostOk(u));
    if (!uris.length) return oauthError(res, 400, 'invalid_redirect_uri', 'Register an https redirect URI for ChatGPT, Claude, Grok, or a loopback address.');
    const rec: OauthClientRec = {
      id: uid('oauth'),
      redirectUris: uris,
      createdAt: new Date().toISOString(),
      clientName: String(body.client_name || body.clientName || ''),
    };
    getState().oauthClients.push(rec);
    await persistNow();
    res.status(201).json({
      client_id: rec.id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: rec.clientName || undefined,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
  });

  app.post('/oauth/code', async (req, res) => {
    const uidUser = req.memoryUser?.uid;
    if (!uidUser) return res.status(401).json({ error: 'Sign in required' });
    const body = bodyOf(req);
    const origin = publicOrigin(req);
    const clientId = String(body.client_id || body.clientId || '');
    const redirectUri = String(body.redirect_uri || body.redirectUri || '');
    const state = String(body.state || '');
    const challenge = String(body.code_challenge || body.codeChallenge || '');
    const method = String(body.code_challenge_method || body.codeChallengeMethod || 'S256').toUpperCase();
    if (!challenge || method !== 'S256') return oauthError(res, 400, 'invalid_request', 'PKCE S256 is required.');
    if (!resourceMatches(String(body.resource || ''), origin)) return oauthError(res, 400, 'invalid_target', 'The resource does not match this Rukmer MCP server.');
    const client = clientId ? await resolveClient(clientId) : null;
    if (clientId && isCimdClientId(clientId) && !client) return oauthError(res, 400, 'invalid_client', 'Rukmer could not verify this app.');
    if (!clientAllowsRedirect(client, redirectUri)) return oauthError(res, 400, 'invalid_redirect_uri', 'The return address is not allowed.');
    const browser = ['Chrome', 'Edge', 'Brave'].includes(String(body.browser || '')) ? String(body.browser) : '';
    const named = explicitConnector(body.connector || body.client);
    if ((body.connector || body.client) && !named) return oauthError(res, 400, 'invalid_client', 'Unknown connector.');
    const scopes = parseScopes(body.scope);
    if (!scopes) return oauthError(res, 400, 'invalid_scope', 'Rukmer does not support one of the requested scopes.');
    const scope = grantedScope(scopes);
    const tags = Array.isArray(body.containerTags) ? body.containerTags.map(String).filter(Boolean) : [];
    const rec: OauthCodeRec = {
      code: crypto.randomBytes(24).toString('hex'),
      uid: uidUser,
      clientId,
      redirectUri,
      challenge,
      method: 'S256',
      exp: Date.now() + 10 * 60 * 1000,
      label: browser,
      connector: named || connectorFromRedirect(redirectUri),
      teamId: String(body.teamId || ''),
      orgId: String(body.orgId || ''),
      readOnly: body.readOnly === true || scope === 'memory:read',
      containerTags: tags,
      scope,
      createdBy: { uid: uidUser, email: req.memoryUser?.email, name: req.memoryUser?.name },
    };
    const stateNow = getState();
    stateNow.oauthCodes = stateNow.oauthCodes.filter((c) => c.exp > Date.now());
    stateNow.oauthCodes.push(rec);
    await persistNow();
    res.json({
      redirect: redirectWith(redirectUri, { code: rec.code, state, iss: origin }),
      code: rec.code,
    });
  });

  app.post('/oauth/deny', async (req, res) => {
    const uidUser = req.memoryUser?.uid;
    if (!uidUser) return res.status(401).json({ error: 'Sign in required' });
    const body = bodyOf(req);
    const origin = publicOrigin(req);
    const redirectUri = String(body.redirect_uri || body.redirectUri || '');
    const state = String(body.state || '');
    if (!hostOk(redirectUri)) return oauthError(res, 400, 'invalid_redirect_uri', 'The return address is not allowed.');
    res.json({
      redirect: redirectWith(redirectUri, {
        error: 'access_denied',
        error_description: 'The user cancelled the Rukmer connection.',
        state,
        iss: origin,
      }),
    });
  });

  app.post('/oauth/token', async (req, res) => {
    cors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    const body = bodyOf(req);
    const origin = publicOrigin(req);
    const grant = String(body.grant_type || 'authorization_code');
    if (body.resource && !resourceMatches(String(body.resource), origin)) {
      return oauthError(res, 400, 'invalid_target', 'The resource does not match this Rukmer MCP server.');
    }
    if (grant === 'refresh_token') {
      const refresh = String(body.refresh_token || '');
      const row = refresh ? await readRefresh(sha(refresh)) : null;
      const old = row ? await findKey(row.keyHash, { allowExpired: true }) : null;
      if (!row || !old || old.ownerUid !== row.uid || !old.connector) {
        return oauthError(res, 400, 'invalid_grant', 'The refresh token is invalid or expired. Connect Rukmer again.');
      }
      await consumeRefresh(sha(refresh));
      const issued = await issueConnectorKey(old.ownerUid || '', old.connector, old.name.replace(/^Browser\s+/, ''), old);
      await forgetKey(old.hash);
      await persistNow();
      return res.json(issued);
    }
    if (grant !== 'authorization_code') {
      return oauthError(res, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
    }
    const code = String(body.code || '');
    const stateNow = getState();
    const idx = stateNow.oauthCodes.findIndex((c) => c.code === code);
    const rec = idx >= 0 ? stateNow.oauthCodes[idx] : undefined;
    if (idx >= 0) {
      noteTombstones([`code:${code}`]);
      stateNow.oauthCodes.splice(idx, 1);
    }
    if (!rec || rec.exp < Date.now()) {
      await persistNow();
      return oauthError(res, 400, 'invalid_grant', 'The authorization code is invalid or expired. Start the connection again.');
    }
    const redirectUri = String(body.redirect_uri || rec.redirectUri);
    if (redirectUri !== rec.redirectUri) {
      await persistNow();
      return oauthError(res, 400, 'invalid_grant', 'The redirect URI does not match.');
    }
    const clientId = String(body.client_id || '');
    if (clientId && rec.clientId && clientId !== rec.clientId) {
      await persistNow();
      return oauthError(res, 400, 'invalid_grant', 'The client does not match this authorization code.');
    }
    const verifier = String(body.code_verifier || '');
    const challengeOk = !!rec.challenge && s256(verifier) === rec.challenge;
    if (!challengeOk) {
      await persistNow();
      return oauthError(res, 400, 'invalid_grant', 'PKCE verification failed.');
    }
    const connector = rec.connector || connectorFromRedirect(rec.redirectUri);
    const issued = await issueConnectorKey(rec.uid, connector, rec.label || '', rec);
    await persistNow();
    res.json(issued);
  });
}

export async function issueBrowserKey(ownerUid: string, label: string) {
  return issueConnectorKey(ownerUid, 'browser', label);
}

async function issueConnectorKey(ownerUid: string, connector: string, label: string, prior?: Partial<OauthCodeRec> & Partial<import('./core.js').ApiKeyRec>) {
  const secret = 'rk_live_' + crypto.randomBytes(18).toString('hex');
  const browser = connector === 'browser';
  const browserName = label === 'Chrome' || label === 'Edge' || label === 'Brave' ? label : 'Chromium';
  const rec = {
    id: uid('key'),
    name: browser ? `Browser ${browserName}` : connector ? `OAuth ${connector}` : 'OAuth connector',
    prefix: secret.slice(0, 12) + '…',
    hash: sha(secret.trim()),
    createdAt: new Date().toISOString(),
    lastUsed: new Date().toISOString(),
    ownerUid,
    connector: connector || undefined,
    source: connector === 'cli' ? 'cli' as const : connector === 'mcp' ? 'mcp' as const : 'oauth' as const,
    createdBy: prior?.createdBy || { uid: ownerUid },
    orgId: prior?.orgId,
    teamId: prior?.teamId,
    readOnly: prior?.readOnly === true,
    containerTags: prior?.containerTags,
    expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_SEC * 1000).toISOString(),
  };
  await rememberKey(rec);
  const body: Record<string, string | number> = {
    access_token: secret,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SEC,
    scope: prior?.readOnly ? 'memory:read' : 'memory',
  };
  if (connector) {
    const refresh = crypto.randomBytes(32).toString('hex');
    await saveRefresh({ hash: sha(refresh), keyHash: rec.hash, uid: ownerUid, exp: Date.now() + REFRESH_TOKEN_TTL_MS });
    body.refresh_token = refresh;
  }
  return body;
}

export function mcpUnauthorized(req: Request, res: Response) {
  const origin = publicOrigin(req);
  cors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  const hadToken = Boolean(String(req.headers.authorization || req.headers['x-api-key'] || '').trim());
  const params = [
    'Bearer realm="rukmer"',
    `resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    'scope="memory"',
  ];
  if (hadToken) params.push('error="invalid_token"', 'error_description="The Rukmer access token is missing, expired, or invalid."');
  res.setHeader('WWW-Authenticate', params.join(', '));
  res.status(401).json({
    jsonrpc: '2.0',
    id: null,
    error: { code: -32001, message: hadToken ? 'The Rukmer access token is invalid or expired. Reconnect the app.' : 'Sign in to Rukmer to use this MCP server.' },
  });
}
