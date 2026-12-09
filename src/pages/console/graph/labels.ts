const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function humanizePredicate(predicate: string) {
  const text = String(predicate || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text || 'related'
}

export function isGenericSubject(name: string) {
  return /^(?:the\s+)?(?:user|i|me|myself)$/i.test(String(name || '').trim())
}

/** Drop a leading "User" / "User:" so the graph shows the memory, not the generic subject. */
export function dropLeadingUser(text: string) {
  let value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  value = value.replace(/^(?:the\s+)?user\s*[:\-–—]\s*/i, '')
  value = value.replace(/^(?:the\s+)?user\s+/i, '')
  return value.trim()
}

export function sentenceFromParts(subject?: string, predicate?: string, object?: string) {
  const sub = String(subject || '').trim()
  const obj = String(object || '').trim()
  const pred = humanizePredicate(predicate || '')
  if (!sub && !obj) return ''
  if (!predicate || pred === 'related') {
    if (isGenericSubject(sub)) return obj
    return [sub, obj].filter(Boolean).join(' ')
  }
  if (isGenericSubject(sub)) return `${pred} ${obj}`.trim()
  return `${sub} ${pred} ${obj}`.trim()
}

export function shorten(text: string, max = 42) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const slice = clean.slice(0, max - 1)
  const cut = slice.lastIndexOf(' ')
  const base = (cut >= 16 ? slice.slice(0, cut) : slice).trim()
  return `${base}…`
}

export function clipText(text: string, max = 480) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, max - 1).trim()}…`
}

export function readableMemory(input: {
  subject?: string
  predicate?: string
  object?: string
  originalText?: string
  text?: string
  label?: string
}) {
  const sentence = sentenceFromParts(input.subject, input.predicate, input.object)
  const candidates = [input.originalText, input.text, input.label]
  let full = ''
  for (const candidate of candidates) {
    const cleaned = dropLeadingUser(candidate || '')
    if (cleaned && !isGenericSubject(cleaned)) {
      full = cleaned
      break
    }
  }
  if (!full || isGenericSubject(full)) full = sentence
  if (!full || isGenericSubject(full)) full = 'Memory'
  full = clipText(full)
  return { full, short: shorten(full, 42) }
}

export function formatMemoryDate(iso?: string) {
  if (!iso) return 'Undated'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Undated'
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

export function nodeMatches(
  node: { label: string; text: string; tags: string[]; space: string },
  query: string,
  spaceName = ''
) {
  const q = query.trim().toLowerCase()
  if (!q) return false
  return `${node.label}\n${node.text}\n${node.tags.join(' ')}\n${node.space}\n${spaceName}`.toLowerCase().includes(q)
}
