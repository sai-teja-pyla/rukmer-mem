export function safeNext(raw: string | null | undefined) {
  if (!raw) return '/overview';
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || value.includes('\\')) {
    return '/overview';
  }
  try {
    const base = 'https://app.rukmer.com';
    const url = new URL(value, base);
    if (url.origin !== base || url.username || url.password) return '/overview';
    return `${url.pathname}${url.search}${url.hash}` || '/overview';
  } catch {
    return '/overview';
  }
}
