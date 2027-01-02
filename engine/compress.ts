import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const MIN_BYTES = 860;

/** Gzip JSON bodies when the client accepts gzip. Safe for existing fetch tests (they decompress). */
export function gzipJson(req: Request, res: Response, next: NextFunction) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(accept)) return next();
  const original = res.json.bind(res);
  res.json = ((body: unknown) => {
    let raw: Buffer;
    try {
      raw = Buffer.from(JSON.stringify(body ?? null));
    } catch {
      return original(body);
    }
    if (raw.length < MIN_BYTES) return original(body);
    zlib.gzip(raw, (err, compressed) => {
      if (res.headersSent) return;
      if (err) {
        original(body);
        return;
      }
      const vary = res.getHeader('Vary');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      res.end(compressed);
    });
    return res;
  }) as typeof res.json;
  next();
}
