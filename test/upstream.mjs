// Redirect only in child acceptance processes, never in the shipped server.
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, options) => originalFetch(
  `${process.env.TEST_UPSTREAM}/${encodeURIComponent(String(url))}`, options);
