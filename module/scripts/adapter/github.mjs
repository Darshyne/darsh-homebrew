/**
 * The only network call of the module: GitHub's public issue search, on the GM's click, without a token. GitHub allows it from a
 * browser (CORS `*`) at 10 searches a minute per address. What goes out is the URL built by core/request.mjs `searchFor`: the
 * repository and the identifier, nothing else (no cookie: `credentials: "omit"`).
 *
 * A scenario replaces the search (`setSearch`) so that the bench never calls GitHub.
 */
const TIMEOUT_MS = 8000;

/** @type {null|((url: string) => Promise<object>)} */
let override = null;

/** Replaces the search (tests): a function given the URL that returns the JSON answer or throws; `null` restores GitHub. */
export function setSearch(fn) {
  override = (typeof fn === "function") ? fn : null;
}

/**
 * The answer of GitHub's search API, or throws (offline, timeout, rate limit, any non-200).
 * @param {string} url
 * @returns {Promise<object>}
 */
export async function searchIssues(url) {
  if ( override ) return override(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer",
      headers: { Accept: "application/vnd.github+json" } });
    if ( !response.ok ) throw new Error(`GitHub search: HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
