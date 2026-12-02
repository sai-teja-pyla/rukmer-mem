export function visibleMemory(doc: { title?: string; preview?: string; text?: string; originalText?: string; source?: string }) {
  const original = String(doc.originalText || '').trim();
  const preview = String(doc.preview || doc.text || '').trim();
  const title = String(doc.title || '').trim();
  const chat = doc.source === 'playground' || doc.source === 'conversation';
  const awkward = /coffee drink\b/i.test(`${title} ${preview}`) || /\?\s*$/.test(preview) || /\?\s*$/.test(title);
  if (original && (chat || awkward)) return { title: original.slice(0, 80), body: original };
  return { title: title || 'Untitled memory', body: preview || 'No text' };
}
