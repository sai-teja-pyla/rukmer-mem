import { describe, expect, it } from 'vitest';
import { countStatuses, latestAgent, maskSecret, relativeTime, statusLabel } from './model';

describe('connector helpers', () => {
  it('masks secrets while keeping a short prefix', () => {
    expect(maskSecret('https://app.rukmer.com/mcp')).toMatch(/^https:\/\//);
    expect(maskSecret('https://app.rukmer.com/mcp')).toContain('•');
    expect(maskSecret('short')).toBe('••••••••');
  });

  it('counts connection states for the summary bar', () => {
    expect(countStatuses(['connected', 'connected', 'error', 'disconnected', 'comingSoon'])).toEqual({
      connected: 2,
      error: 1,
      disconnected: 1,
    });
  });

  it('picks the most recently used agent for a connector', () => {
    const latest = latestAgent(
      [
        { id: '1', connector: 'claude', lastUsed: '2026-01-01T00:00:00.000Z' },
        { id: '2', connector: 'claude', lastUsed: '2026-06-01T00:00:00.000Z' },
        { id: '3', connector: 'grok', lastUsed: '2026-12-01T00:00:00.000Z' },
      ],
      ['claude']
    );
    expect(latest?.id).toBe('2');
  });

  it('labels statuses the way the cards show them', () => {
    expect(statusLabel('connected')).toBe('Connected');
    expect(statusLabel('error')).toBe('Error');
    expect(statusLabel('disconnected')).toBe('Not Connected');
  });

  it('formats recent timestamps', () => {
    expect(relativeTime(new Date().toISOString())).toBe('just now');
  });
});
