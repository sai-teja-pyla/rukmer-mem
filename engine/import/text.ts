export function baseName(name: string) {
  const clean = String(name || '').replace(/\\/g, '/');
  const parts = clean.split('/').filter(Boolean);
  return (parts[parts.length - 1] || clean).toLowerCase();
}

export function asIso(value: unknown): string | undefined {
  if (value == null || value === '') return undefined;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^\d+(\.\d+)?$/.test(trimmed)) return asIso(Number(trimmed));
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'object') {
    const row = value as { $date?: unknown; $numberLong?: unknown };
    if (row.$date != null) return asIso(row.$date);
    if (row.$numberLong != null) return asIso(row.$numberLong);
  }
  return undefined;
}

export function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('\n');
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    if (typeof row.text === 'string') return row.text;
    if (typeof row.content === 'string') return row.content;
    if (Array.isArray(row.parts)) return asText(row.parts);
    if (Array.isArray(row.content)) return asText(row.content);
  }
  return '';
}

export function parseJson(text: string): unknown {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  return JSON.parse(raw);
}

export function tryParseJson(text: string): unknown {
  try {
    return parseJson(text);
  } catch {
    return null;
  }
}

export function splitMemoryLines(text: string) {
  return String(text || '')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length >= 8);
}

export function clip(text: string, max = 4000) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max);
}
