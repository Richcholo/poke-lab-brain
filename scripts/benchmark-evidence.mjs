export function normalizeEvidence(value) {
  if (Array.isArray(value)) return value.map(normalizeEvidence);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key,
      typeof value.url === 'string' && value.url.startsWith('file:') && key === 'retrievedAt' ? '<local-file-mtime>' :
        normalizeEvidence(child)]));
  }
  if (typeof value === 'string' && value.startsWith('file:')) {
    const url = new URL(value);
    return `file:///<workspace>/${url.pathname.split('/').at(-1)}`;
  }
  return value;
}
