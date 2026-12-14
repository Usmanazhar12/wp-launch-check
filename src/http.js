// Small HTTP helpers. Only GET requests, like a browser. Never logs in, never posts.

export const USER_AGENT =
  'Mozilla/5.0 (compatible; wp-launch-check/1.0; +https://github.com/Usmanazhar12/wp-launch-check)';

const MAX_BODY = 5 * 1024 * 1024; // 5 MB is plenty for one HTML page or sitemap.

/**
 * GET a URL. Never throws: network errors come back as { ok: false, error }.
 * @param {string} url
 * @param {{ timeout?: number, redirect?: 'follow' | 'manual', body?: boolean }} [opts]
 */
export async function get(url, opts = {}) {
  const { timeout = 15000, redirect = 'follow', body = true } = opts;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect,
      signal: ctrl.signal,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    let text = '';
    if (body) {
      text = await res.text();
      if (text.length > MAX_BODY) text = text.slice(0, MAX_BODY);
    } else {
      await res.body?.cancel();
    }
    return {
      ok: true,
      status: res.status,
      url: res.url || url,
      headers: res.headers,
      body: text,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      headers: new Headers(),
      body: '',
      error: describeError(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Follow redirects one hop at a time so we can show the whole chain.
 * @returns {Promise<{ hops: {url: string, status: number}[], final: string, error?: string }>}
 */
export async function redirectChain(url, opts = {}) {
  const hops = [];
  let current = url;
  for (let i = 0; i < 10; i++) {
    const res = await get(current, { ...opts, redirect: 'manual', body: false });
    if (!res.ok) return { hops, final: current, error: res.error };
    hops.push({ url: current, status: res.status });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).href;
      continue;
    }
    return { hops, final: current };
  }
  return { hops, final: current, error: 'too many redirects (more than 10)' };
}

/** Run async jobs with a small concurrency limit, to stay polite to the server. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function describeError(err) {
  if (err?.name === 'AbortError') return 'timed out';
  const code = err?.cause?.code || err?.code;
  const known = {
    ENOTFOUND: 'domain does not resolve (DNS)',
    ECONNREFUSED: 'connection refused',
    ECONNRESET: 'connection reset',
    UND_ERR_CONNECT_TIMEOUT: 'connection timed out (check the domain and DNS)',
    ETIMEDOUT: 'connection timed out',
    CERT_HAS_EXPIRED: 'SSL certificate has expired',
    ERR_TLS_CERT_ALTNAME_INVALID: 'SSL certificate is for a different domain',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'SSL certificate is self-signed',
    SELF_SIGNED_CERT_IN_CHAIN: 'SSL certificate chain is self-signed',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'SSL certificate chain is incomplete',
  };
  if (code && known[code]) return `${known[code]} [${code}]`;
  if (code) return String(code);
  return err?.cause?.message || err?.message || String(err);
}

export function isSslError(error) {
  return typeof error === 'string' && /SSL|CERT|TLS/i.test(error);
}
