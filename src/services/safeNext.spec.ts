import { describe, expect, it } from 'vitest';
import { safeNext } from './safeNext';

describe('safeNext', () => {
  it('keeps the OAuth consent path and query, including https redirect URIs', () => {
    const next = '/connect/oauth?response_type=code&client_id=https://claude.ai/oauth/mcp-oauth-client-metadata&redirect_uri=https://claude.ai/api/mcp/auth_callback&state=s1';
    expect(safeNext(next)).toBe(next);
  });

  it('rejects open redirects', () => {
    expect(safeNext('https://evil.example/phish')).toBe('/overview');
    expect(safeNext('//evil.example/phish')).toBe('/overview');
    expect(safeNext('/\\evil')).toBe('/overview');
  });
});
