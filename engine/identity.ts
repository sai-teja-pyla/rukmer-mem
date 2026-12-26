import type { NextFunction, Request, Response } from 'express';
import { findKey, touchKey } from './keys.js';
import { sanitizeUid } from './tenancy.js';
import { mcpUnauthorized } from './oauth.js';
import { claimPendingInvites, noteUserIdentity } from './teams.js';

export type MemoryUser = {
  uid: string;
  via: 'firebase' | 'apikey' | 'dev';
  email?: string;
  emailVerified?: boolean;
  name?: string;
  readOnly?: boolean;
  containerTags?: string[];
  teamId?: string;
  orgId?: string;
  keyId?: string;
};

declare global {
  namespace Express {
    interface Request {
      memoryUser?: MemoryUser;
    }
  }
}

function headerVal(req: Request, name: string) {
  const v = req.headers[name];
  return typeof v === 'string' ? v.trim() : '';
}

function bearer(req: Request) {
  const a = headerVal(req, 'authorization');
  if (a.toLowerCase().startsWith('bearer ')) return a.slice(7).trim();
  return '';
}

export function extractAccessToken(req: Request) {
  const q = req.query || {};
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const fromBody = String(body.api_key || body.access_token || '').trim();
  const fromHeader =
    bearer(req) ||
    headerVal(req, 'x-api-key') ||
    headerVal(req, 'x-rukmer-key') ||
    headerVal(req, 'api-key');
  if (req.path.startsWith('/mcp')) return fromHeader;
  return (
    fromHeader ||
    String(q.api_key || q.access_token || q.key || '').trim() ||
    (fromBody.startsWith('rk_live_') ? fromBody : '')
  );
}

function isLoopback(req: Request) {
  const ip = req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

type TokenCheck = { status: 'ok'; uid: string; email?: string; emailVerified?: boolean } | { status: 'invalid' } | { status: 'unavailable' };

async function verifyWithAdmin(token: string): Promise<TokenCheck> {
  try {
    const admin = (await import('firebase-admin')).default;
    if (!admin.apps.length) {
      const fs = await import('fs');
      const path = await import('path');
      const file = path.join(process.cwd(), 'service-account.json');
      if (!fs.existsSync(file)) return { status: 'unavailable' };
      const cred = JSON.parse(fs.readFileSync(file, 'utf8'));
      admin.initializeApp({ credential: admin.credential.cert(cred) });
    }
    const decoded = await admin.auth().verifyIdToken(token);
    const uid = sanitizeUid(decoded.uid);
    return uid
      ? { status: 'ok', uid, email: String(decoded.email || '').trim().toLowerCase(), emailVerified: decoded.email_verified === true }
      : { status: 'invalid' };
  } catch {
    return { status: 'invalid' };
  }
}

async function verifyWithIdentityToolkit(token: string): Promise<TokenCheck> {
  const key = process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY || '';
  if (!key) return { status: 'unavailable' };
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return res.status >= 500 ? { status: 'unavailable' } : { status: 'invalid' };
    const data = (await res.json()) as { users?: { localId?: string; email?: string; emailVerified?: boolean }[] };
    const user = data.users?.[0];
    const uid = sanitizeUid(String(user?.localId || ''));
    return uid
      ? { status: 'ok', uid, email: String(user?.email || '').trim().toLowerCase(), emailVerified: user?.emailVerified === true }
      : { status: 'invalid' };
  } catch {
    return { status: 'unavailable' };
  }
}

async function verifyFirebase(token: string): Promise<TokenCheck> {
  const admin = await verifyWithAdmin(token);
  if (admin.status === 'ok') return admin;
  const toolkit = await verifyWithIdentityToolkit(token);
  if (toolkit.status === 'ok' || toolkit.status === 'invalid') return toolkit;
  if (admin.status === 'invalid' && toolkit.status === 'unavailable') {
    const fs = await import('fs');
    const path = await import('path');
    if (fs.existsSync(path.join(process.cwd(), 'service-account.json'))) return { status: 'invalid' };
  }
  return toolkit.status === 'unavailable' && admin.status === 'unavailable' ? admin : toolkit;
}

async function keyUser(token: string): Promise<MemoryUser | null> {
  const raw = token.trim();
  if (!raw.startsWith('rk_live_')) return null;
  const rec = await findKey(raw);
  if (!rec) return null;
  if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) return null;
  const uid = sanitizeUid(rec.ownerUid || '');
  if (!uid) return null;
  void touchKey(rec.hash);
  return {
    uid,
    via: 'apikey',
    email: rec.createdBy?.email,
    name: rec.createdBy?.name,
    readOnly: rec.readOnly === true,
    containerTags: rec.containerTags?.length ? rec.containerTags : undefined,
    teamId: rec.teamId,
    orgId: rec.orgId,
    keyId: rec.id,
  };
}

export async function resolveIdentity(req: Request): Promise<MemoryUser> {
  const token = extractAccessToken(req);
  if (token.startsWith('rk_live_')) {
    const user = await keyUser(token);
    if (!user) throw Object.assign(new Error('Invalid API key'), { status: 401 });
    return user;
  }
  if (token && token.split('.').length === 3) {
    const verified = await verifyFirebase(token);
    if (verified.status === 'ok') {
      return { uid: verified.uid, via: 'firebase', email: verified.email || '', emailVerified: verified.emailVerified === true };
    }
    if (verified.status === 'invalid') throw Object.assign(new Error('Invalid Firebase token'), { status: 401 });
  }
  const prod = process.env.NODE_ENV === 'production' || !!process.env.K_SERVICE;
  const devHeaderOff = prod || process.env.MEMORY_REQUIRE_AUTH === '1';
  if (!devHeaderOff && isLoopback(req) && !token) {
    const dev = sanitizeUid(String(req.headers['x-rukmer-user'] || ''));
    if (dev) {
      return {
        uid: dev,
        via: 'dev',
        email: String(req.headers['x-rukmer-email'] || '').trim().toLowerCase(),
        emailVerified: String(req.headers['x-rukmer-email-verified'] || '') === '1',
      };
    }
  }
  throw Object.assign(new Error('Sign in required for memory'), { status: 401 });
}

const PUBLIC = new Set(['/health', '/v4/protocol', '/v4/client', '/v4/openai.json', '/v1/models']);

export function isPublicMemoryPath(method: string, path: string) {
  if (method === 'OPTIONS') return true;
  if (PUBLIC.has(path)) return true;
  if (path.includes('/.well-known/')) return true;
  if (path === '/oauth/authorize' || path === '/oauth/register' || path === '/oauth/token') return true;
  if (method === 'POST' && path === '/v4/connectors/browser/claim') return true;
  if (method === 'POST' && path === '/v4/teams/invites/preview') return true;
  return false;
}

export function memoryAuth(req: Request, res: Response, next: NextFunction) {
  if (isPublicMemoryPath(req.method, req.path)) return next();
  const gated =
    req.path.startsWith('/v3') ||
    req.path.startsWith('/v4') ||
    req.path.startsWith('/v1') ||
    req.path.startsWith('/mcp') ||
    req.path === '/oauth/code' ||
    req.path === '/oauth/deny' ||
    req.path === '/api/loi-accepted';
  if (!gated) return next();
  void resolveIdentity(req)
    .then((user) => {
      req.memoryUser = user;
      try {
        noteUserIdentity(user);
        if (!req.path.includes('/v4/teams/invites')) claimPendingInvites(user);
      } catch {
        /* directory updates must not block the request */
      }
      next();
    })
    .catch((e) => {
      if (req.path.startsWith('/mcp')) return mcpUnauthorized(req, res);
      res.status(e.status || 401).json({ error: e.message || 'Unauthorized' });
    });
}
