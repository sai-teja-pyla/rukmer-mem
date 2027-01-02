/** Coerce older or imported store fields that may be null, missing, or non-strings. */
export function storedText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function storedKey(value: unknown): string {
  return storedText(value).trim().toLowerCase();
}
