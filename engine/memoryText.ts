const EXPLICIT_REMEMBER = /\b(remember that|please remember|save this|note that|don't forget|do not forget)\b/i;

/** A recall question, not a statement of fact. Explicit "remember that …" instructions stay facts. */
export function isQuestion(text: string) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 400) return false;
  const asks =
    /\?/.test(t) ||
    /^(what|who|where|when|why|how|which|whose|whats|what's)\b/i.test(t) ||
    /^(do|does|did|can|could|would|should|is|are|am|was|were)\s+(i|we|you|they|he|she|it|my|your|there|this|that)\b/i.test(t) ||
    /^(tell me|show me|remind me)\b/i.test(t) ||
    /\b(what kind of|what do i|what(?:'s| is|s) my|do i (?:like|prefer|love|drink|want)|remind me)\b/i.test(t);
  if (!asks) return false;
  if (EXPLICIT_REMEMBER.test(t) && !/\?\s*$/.test(t) && !/\b(remember|forget)\b(?:\s+\w+){0,6}\s+(what|who|where|when|why|how|which)\b/i.test(t)) {
    return false;
  }
  return true;
}

const AUTO_SOURCES = new Set(['playground', 'conversation', 'gemini-router', 'openai-router', 'anthropic-router', 'grok-router']);

function cleanStored(value: string) {
  return String(value || '')
    .replace(/\s+coffee drink\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Text shown on /memories. Questions saved from chat are omitted.
 * Preference lines keep the person's words instead of the search suffix.
 */
export function memoryDisplay(doc: { title?: string; text?: string; preview?: string; originalText?: string; source?: string }) {
  const original = cleanStored(doc.originalText || '');
  const stored = cleanStored(doc.preview || doc.text || '');
  const title = cleanStored(doc.title || '');
  const rawStored = String(doc.preview || doc.text || '');
  const auto = AUTO_SOURCES.has(String(doc.source || ''));
  const garbledFact = /\bprefers\b[^.\n]*\?/i.test(rawStored) || (/\scoffee drink\b/i.test(rawStored) && /\?/.test(rawStored));
  if (garbledFact) return null;
  if (auto && original && isQuestion(original)) return null;
  if (auto && !original && isQuestion(stored || title)) return null;
  const body = original || stored || title;
  if (!body || (auto && isQuestion(body))) return null;
  const heading = original || title || body;
  return { title: heading, body };
}
