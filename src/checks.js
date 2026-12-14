// The launch checks. Each check returns:
// { id, title, status: 'pass' | 'warn' | 'fail' | 'info', message, details?: string[] }
//
// Every check only reads public pages with GET requests.

import { get, redirectChain, mapLimit, isSslError } from './http.js';
import {
  stripComments,
  stripScriptBodies,
  getTitle,
  getMeta,
  getLinks,
  resourceUrls,
  anchorHrefs,
  allAbsoluteUrls,
} from './html.js';

// Hosting temporary / staging domains. Seeing one of these on a live site
// almost always means a leftover link from staging.
const STAGING_SUFFIXES = [
  'hostingersite.com',
  'wpengine.com', // live CDN is wpenginepowered.com, which is fine
  'kinsta.cloud',
  'cloudwaysapps.com',
  'myftpupload.com',
  'flywheelsites.com',
  'pantheonsite.io',
  'instawp.xyz',
  'instawp.co',
  'tastewp.com',
  'wpcomstaging.com',
  'sg-host.com',
  'stage.site',
  'onrocket.site',
  'temp.domains',
];
const STAGING_LABELS = /^(staging|stage|stg|dev|development|test|testing|uat|qa|preprod|preview)\d*$/;
const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$|\.(local|test|localhost|invalid)$/;

/** True if `host` looks like a staging / temporary / local copy of `mainHost`. */
export function isStagingHost(host, mainHost, extra = []) {
  host = host.toLowerCase().replace(/^www\./, '');
  const main = mainHost.toLowerCase().replace(/^www\./, '');
  if (host === main) return false;
  if (extra.some((h) => host === h.toLowerCase() || host.endsWith('.' + h.toLowerCase()))) return true;
  if (LOCAL_HOSTS.test(host)) return true;
  if (STAGING_SUFFIXES.some((s) => host === s || host.endsWith('.' + s))) return true;
  // staging.example.com when the live site is example.com
  const labels = host.split('.');
  if (labels.length > 2 && STAGING_LABELS.test(labels[0]) && host.endsWith('.' + main)) return true;
  // example-staging.com, staging-example.com
  if (/(^|[.-])staging([.-]|$)/.test(host) && host.includes(main.split('.')[0])) return true;
  return false;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function sameSite(a, b) {
  return a.replace(/^www\./, '') === b.replace(/^www\./, '');
}

function uniq(arr) {
  return [...new Set(arr)];
}

function result(id, title, status, message, details) {
  return details && details.length ? { id, title, status, message, details } : { id, title, status, message };
}

/**
 * Run every check on a site.
 * @param {string} input  The site URL, e.g. https://example.com
 * @param {{ maxLinks?: number, timeout?: number, stagingHosts?: string[], concurrency?: number, onProgress?: (msg: string) => void }} opts
 */
export async function runChecks(input, opts = {}) {
  const { maxLinks = 30, timeout = 15000, stagingHosts = [], concurrency = 4, onProgress = () => {} } = opts;
  const results = [];
  const add = (r) => results.push(r);

  const start = normalizeUrl(input);
  const startHost = hostOf(start);

  // 1. Can we reach the home page at all?
  onProgress('Loading the home page');
  const home = await get(start, { timeout });
  if (!home.ok) {
    const sslBad = isSslError(home.error);
    add(
      result(
        sslBad ? 'ssl' : 'reachable',
        sslBad ? 'SSL certificate' : 'Site loads',
        'fail',
        `Could not load ${start}: ${home.error}`,
      ),
    );
    return finish(start, results);
  }
  if (home.status >= 400) {
    const blocked = home.status === 403 || home.status === 429 || home.status === 503;
    add(
      result(
        'reachable',
        'Site loads',
        'fail',
        `The home page returned HTTP ${home.status}.` +
          (blocked
            ? ' A firewall or bot protection may be blocking this tool. If the site works in your browser, that same protection may also block Google: check it.'
            : ''),
      ),
    );
    return finish(start, results);
  }

  const finalUrl = home.url;
  const origin = new URL(finalUrl).origin;
  const host = hostOf(finalUrl);
  const isHttps = finalUrl.startsWith('https://');
  const isLocal = LOCAL_HOSTS.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const html = stripComments(home.body);
  const htmlNoScripts = stripScriptBodies(html);

  add(result('reachable', 'Site loads', 'pass', `Home page loads (HTTP ${home.status}).`));

  if (!sameSite(host, startHost)) {
    add(
      result(
        'final-domain',
        'Final domain',
        'warn',
        `${start} redirects to a different domain: ${origin}. Make sure that is the live domain.`,
      ),
    );
  }
  if (isStagingHost(host, '__none__', stagingHosts)) {
    add(
      result(
        'checking-staging',
        'Checking a staging URL',
        'info',
        `${host} looks like a staging or temporary domain. Run this again on the live domain after launch.`,
      ),
    );
  }

  // 2. HTTPS and redirects
  onProgress('Checking HTTPS and redirects');
  results.push(...(await checkHttps({ isHttps, host, isLocal, timeout })));

  // 3. noindex
  results.push(checkNoindex(home, html));

  // 4. robots.txt
  onProgress('Reading robots.txt');
  const robots = await get(origin + '/robots.txt', { timeout });
  const robotsInfo = parseRobots(robots.ok && robots.status === 200 ? robots.body : '');
  results.push(checkRobots(robots, robotsInfo));

  // 5. Sitemap
  onProgress('Looking for the XML sitemap');
  results.push(...(await checkSitemap({ origin, host, robotsInfo, timeout, stagingHosts })));

  // 6. Title, description, canonical
  results.push(...checkHead(html, host, stagingHosts));

  // 7. Mixed content
  if (isHttps) results.push(checkMixedContent(htmlNoScripts, host));

  // 8. Staging leftovers in the HTML
  results.push(checkStagingLeftovers(home.body, host, stagingHosts));

  // 9. PHP errors printed on the page
  results.push(checkPhpErrors(htmlNoScripts));

  // 10. Broken internal links
  onProgress('Checking internal links');
  results.push(await checkLinks({ html: htmlNoScripts, finalUrl, host, maxLinks, timeout, concurrency, onProgress }));

  // 11. 404 page
  onProgress('Checking the 404 page');
  results.push(await check404(origin, timeout));

  // 12. Favicon
  results.push(await checkFavicon(html, origin, timeout));

  // 13. Analytics (info only)
  results.push(checkAnalytics(home.body));

  return finish(start, results);
}

function finish(url, results) {
  const counts = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const r of results) counts[r.status]++;
  return { url, checkedAt: new Date().toISOString(), counts, results };
}

export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Give a site URL, for example: wp-launch-check https://example.com');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  return u.origin + (u.pathname === '' ? '/' : u.pathname);
}

async function checkHttps({ isHttps, host, isLocal, timeout }) {
  const out = [];
  if (!isHttps) {
    out.push(
      result(
        'https',
        'HTTPS',
        isLocal ? 'info' : 'fail',
        isLocal
          ? 'Local site on plain http: HTTPS checks skipped.'
          : 'The site ends up on http://, not https://. Install an SSL certificate and redirect all traffic to https.',
      ),
    );
    return out;
  }
  out.push(result('https', 'HTTPS', 'pass', 'Site loads over https with a valid SSL certificate.'));
  if (isLocal) return out;

  // http:// should redirect to https:// in one permanent hop.
  const chain = await redirectChain(`http://${host}/`, { timeout });
  const final = chain.final;
  const hopText = chain.hops.map((h) => `${h.status} ${h.url}`).concat([`→ ${final}`]);
  if (chain.error) {
    out.push(result('http-redirect', 'http → https redirect', 'warn', `Could not load http://${host}/: ${chain.error}`));
  } else if (!final.startsWith('https://') || !sameSite(hostOf(final), host)) {
    out.push(
      result(
        'http-redirect',
        'http → https redirect',
        'fail',
        `http://${host}/ does not redirect to https on the same site.`,
        hopText,
      ),
    );
  } else {
    const redirects = chain.hops.filter((h) => h.status >= 300 && h.status < 400);
    const temporary = redirects.filter((h) => h.status === 302 || h.status === 307);
    if (temporary.length) {
      out.push(
        result(
          'http-redirect',
          'http → https redirect',
          'warn',
          'The redirect to https is temporary (302/307). Use a permanent 301 redirect so Google moves rankings to the https URL.',
          hopText,
        ),
      );
    } else if (redirects.length > 2) {
      out.push(
        result(
          'http-redirect',
          'http → https redirect',
          'warn',
          `http → https takes ${redirects.length} redirects. One hop is faster and cleaner.`,
          hopText,
        ),
      );
    } else {
      out.push(result('http-redirect', 'http → https redirect', 'pass', 'http:// redirects permanently to https://.'));
    }
  }

  // www and non-www should end on the same host.
  const other = host.startsWith('www.') ? host.slice(4) : 'www.' + host;
  const otherChain = await redirectChain(`https://${other}/`, { timeout });
  if (otherChain.error) {
    out.push(
      result(
        'www',
        'www and non-www',
        'warn',
        `https://${other}/ does not work (${otherChain.error}). Visitors who type it get an error. Add DNS and SSL for it and redirect it to https://${host}/.`,
      ),
    );
  } else if (hostOf(otherChain.final) !== host) {
    out.push(
      result(
        'www',
        'www and non-www',
        'fail',
        `https://${other}/ does not redirect to https://${host}/. Two versions of the site can be indexed as duplicates.`,
        otherChain.hops.map((h) => `${h.status} ${h.url}`).concat([`→ ${otherChain.final}`]),
      ),
    );
  } else {
    out.push(result('www', 'www and non-www', 'pass', `https://${other}/ redirects to https://${host}/.`));
  }
  return out;
}

export function checkNoindex(home, html) {
  const metas = [...getMeta(html, 'robots'), ...getMeta(html, 'googlebot')];
  const header = home.headers.get('x-robots-tag') || '';
  const found = [];
  for (const m of metas) if (/noindex|none/i.test(m)) found.push(`<meta name="robots" content="${m}">`);
  if (/noindex|none/i.test(header)) found.push(`X-Robots-Tag: ${header}`);
  if (found.length) {
    return result(
      'noindex',
      'Search engines allowed',
      'fail',
      'The home page tells search engines NOT to index it. In WordPress, go to Settings → Reading and untick "Discourage search engines from indexing this site", then check your SEO plugin.',
      found,
    );
  }
  return result('noindex', 'Search engines allowed', 'pass', 'No noindex on the home page.');
}

/** Parse robots.txt into rules for * and Googlebot, plus Sitemap lines. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (!lastWasAgent || !current) {
        current = { agents: [], disallow: [], allow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === 'disallow') current.disallow.push(value);
    if (key === 'allow') current.allow.push(value);
  }
  return { groups, sitemaps };
}

/** Does robots.txt block the whole site for Google? */
export function blocksEverything(robotsInfo) {
  const google = robotsInfo.groups.filter((g) => g.agents.includes('googlebot'));
  const star = robotsInfo.groups.filter((g) => g.agents.includes('*'));
  const groups = google.length ? google : star;
  return groups.some((g) => g.disallow.includes('/') && !g.allow.some((a) => a === '/' || a === '/$'));
}

function checkRobots(res, info) {
  if (!res.ok) return result('robots', 'robots.txt', 'warn', `Could not load robots.txt: ${res.error}`);
  if (res.status === 404) {
    return result(
      'robots',
      'robots.txt',
      'warn',
      'No robots.txt (404). WordPress normally creates one. A static robots.txt file, a security plugin or a server rule may be in the way.',
    );
  }
  if (res.status !== 200) return result('robots', 'robots.txt', 'warn', `robots.txt returned HTTP ${res.status}.`);
  if (blocksEverything(info)) {
    return result(
      'robots',
      'robots.txt',
      'fail',
      'robots.txt blocks the whole site ("Disallow: /"). This is often left over from staging. Remove that line.',
    );
  }
  return result('robots', 'robots.txt', 'pass', 'robots.txt exists and does not block the whole site.');
}

async function checkSitemap({ origin, host, robotsInfo, timeout, stagingHosts }) {
  const out = [];
  const candidates = uniq([
    ...robotsInfo.sitemaps,
    origin + '/sitemap_index.xml',
    origin + '/wp-sitemap.xml',
    origin + '/sitemap.xml',
  ]);
  let found = null;
  for (const url of candidates) {
    const res = await get(url, { timeout });
    if (res.ok && res.status === 200 && /<(urlset|sitemapindex)\b/i.test(res.body)) {
      found = { url, res };
      break;
    }
  }
  if (!found) {
    out.push(
      result(
        'sitemap',
        'XML sitemap',
        'fail',
        'No XML sitemap found. WordPress has one at /wp-sitemap.xml unless it is turned off. Yoast and Rank Math use /sitemap_index.xml. Turn one on and submit it in Google Search Console.',
        candidates.map((c) => `tried ${c}`),
      ),
    );
    return out;
  }

  const missingFromRobots = !robotsInfo.sitemaps.length;
  out.push(
    result(
      'sitemap',
      'XML sitemap',
      missingFromRobots ? 'warn' : 'pass',
      missingFromRobots
        ? `Sitemap found at ${found.url}, but robots.txt does not list it. Add "Sitemap: ${found.url}" to robots.txt.`
        : `Sitemap found at ${found.url} and listed in robots.txt.`,
    ),
  );

  // Look inside: do the URLs point at the live domain?
  let locs = extractLocs(found.res.body);
  if (/<sitemapindex\b/i.test(found.res.body) && locs.length) {
    const child = await get(locs[0], { timeout });
    if (child.ok && child.status === 200) locs = locs.concat(extractLocs(child.body));
  }
  const wrong = uniq(
    locs.filter((u) => {
      const h = hostOf(u);
      return h && (!sameSite(h, host) || isStagingHost(h, host, stagingHosts));
    }),
  );
  const insecure = locs.filter((u) => u.startsWith('http://') && sameSite(hostOf(u), host));
  if (wrong.length) {
    out.push(
      result(
        'sitemap-urls',
        'Sitemap URLs',
        'fail',
        `${wrong.length} sitemap URL(s) point to another domain, often the old staging address. Update the site URL (Settings → General) and search-replace the database.`,
        wrong.slice(0, 10),
      ),
    );
  } else if (insecure.length) {
    out.push(
      result(
        'sitemap-urls',
        'Sitemap URLs',
        'warn',
        `${insecure.length} sitemap URL(s) use http:// instead of https://. Update the site URL in Settings → General.`,
        insecure.slice(0, 10),
      ),
    );
  } else {
    out.push(result('sitemap-urls', 'Sitemap URLs', 'pass', `Sitemap URLs point to ${host}.`));
  }
  return out;
}

function extractLocs(xml) {
  const out = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) out.push(m[1].replace(/&amp;/g, '&'));
  return out;
}

function checkHead(html, host, stagingHosts) {
  const out = [];
  const title = getTitle(html);
  if (!title) {
    out.push(result('title', 'Page title', 'fail', 'The home page has no <title>.'));
  } else if (/^(just another wordpress site|my blog|my wordpress|home|untitled)$/i.test(title) || /just another wordpress site/i.test(title)) {
    out.push(result('title', 'Page title', 'fail', `The title is a WordPress default: "${title}". Set a real title in your SEO plugin or Settings → General.`));
  } else if (title.length > 65) {
    out.push(result('title', 'Page title', 'warn', `The title is ${title.length} characters. Google usually cuts it after about 60: "${title}"`));
  } else {
    out.push(result('title', 'Page title', 'pass', `"${title}" (${title.length} characters)`));
  }

  const desc = getMeta(html, 'description')[0];
  if (!desc) {
    out.push(result('description', 'Meta description', 'warn', 'No meta description on the home page. Add one in your SEO plugin (Yoast, Rank Math, SEOPress).'));
  } else if (desc.length > 160) {
    out.push(result('description', 'Meta description', 'warn', `The meta description is ${desc.length} characters. Google usually shows about 155.`));
  } else {
    out.push(result('description', 'Meta description', 'pass', `${desc.length} characters.`));
  }

  const canonicals = getLinks(html, 'canonical').map((l) => l.href).filter(Boolean);
  if (!canonicals.length) {
    out.push(result('canonical', 'Canonical tag', 'warn', 'No canonical tag on the home page. Most SEO plugins add one automatically.'));
  } else {
    const c = canonicals[0];
    const h = hostOf(c);
    if (h && (!sameSite(h, host) || isStagingHost(h, host, stagingHosts))) {
      out.push(result('canonical', 'Canonical tag', 'fail', `The canonical tag points to another domain: ${c}. Google may index that domain instead.`));
    } else if (canonicals.length > 1 && uniq(canonicals).length > 1) {
      out.push(result('canonical', 'Canonical tag', 'warn', 'There is more than one canonical tag with different URLs. Two plugins may be adding one each.', uniq(canonicals)));
    } else {
      out.push(result('canonical', 'Canonical tag', 'pass', c));
    }
  }
  return out;
}

function checkMixedContent(html, host) {
  const insecure = uniq(resourceUrls(html).filter((u) => /^http:\/\//i.test(u)));
  if (insecure.length) {
    return result(
      'mixed-content',
      'Mixed content',
      'fail',
      `${insecure.length} file(s) load over http:// on an https page. Browsers block or warn about these. Run a search-replace from http://${host.replace(/^www\./, '')} to https://.`,
      insecure.slice(0, 15),
    );
  }
  return result('mixed-content', 'Mixed content', 'pass', 'All images, scripts and styles load over https.');
}

function checkStagingLeftovers(rawHtml, host, stagingHosts) {
  const hits = uniq(
    allAbsoluteUrls(rawHtml).filter((u) => {
      const h = hostOf(u);
      return h && isStagingHost(h, host, stagingHosts);
    }),
  );
  if (hits.length) {
    return result(
      'staging-urls',
      'Leftover staging URLs',
      'fail',
      `${hits.length} link(s) or file(s) point to a staging, temporary or local address. Search-replace the old address in the database (Better Search Replace or WP-CLI) and check Elementor → Tools → Replace URL.`,
      hits.slice(0, 15),
    );
  }
  return result('staging-urls', 'Leftover staging URLs', 'pass', 'No staging, temporary or local addresses found on the home page.');
}

function checkPhpErrors(html) {
  const re = /<b>\s*(Warning|Notice|Deprecated|Fatal error|Parse error)\s*<\/b>:\s*([^<]{0,160})/gi;
  const hits = [];
  let m;
  while ((m = re.exec(html)) && hits.length < 5) hits.push(`${m[1]}: ${m[2].trim()}`);
  if (/There has been a critical error on this website/i.test(html)) hits.push('WordPress "critical error" message');
  if (hits.length) {
    return result(
      'php-errors',
      'PHP errors on the page',
      'fail',
      'PHP errors are printed on the page. Visitors and Google can see them, and they can leak file paths. In wp-config.php set WP_DEBUG_DISPLAY to false (and WP_DEBUG to false on live), then fix the cause.',
      hits,
    );
  }
  return result('php-errors', 'PHP errors on the page', 'pass', 'No PHP warnings or errors printed on the home page.');
}

async function checkLinks({ html, finalUrl, host, maxLinks, timeout, concurrency, onProgress }) {
  const skip = /\/wp-(admin|login\.php)|[?&](add-to-cart|add_to_wishlist|action=logout|replytocom)=|\/feed\/?$|\/wp-json\//i;
  const links = [];
  const insecure = [];
  for (const href of anchorHrefs(html)) {
    if (/^(mailto:|tel:|javascript:|#|data:|sms:|whatsapp:)/i.test(href)) continue;
    let u;
    try {
      u = new URL(href, finalUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, host)) continue;
    if (u.protocol === 'http:' && finalUrl.startsWith('https://')) insecure.push(u.href);
    u.hash = '';
    if (skip.test(u.href)) continue;
    links.push(u.href);
  }
  const list = uniq(links).filter((u) => u !== finalUrl).slice(0, maxLinks);
  if (!list.length) {
    return result('links', 'Internal links', 'warn', 'No internal links found on the home page. If the menu is built with JavaScript, check links by hand.');
  }
  let done = 0;
  const statuses = await mapLimit(list, concurrency, async (url) => {
    const res = await get(url, { timeout, body: false });
    done++;
    onProgress(`Checking internal links (${done}/${list.length})`);
    return { url, status: res.status, error: res.error };
  });
  const broken = statuses.filter((s) => s.status === 0 || s.status >= 400);
  const details = broken.map((b) => `${b.status || b.error} ${b.url}`);
  if (insecure.length) details.push(...uniq(insecure).slice(0, 5).map((u) => `http:// link ${u}`));
  if (broken.length) {
    return result('links', 'Internal links', 'fail', `${broken.length} of ${list.length} internal links from the home page are broken.`, details);
  }
  if (insecure.length) {
    return result('links', 'Internal links', 'warn', `All ${list.length} internal links work, but some use http:// instead of https://.`, details);
  }
  return result('links', 'Internal links', 'pass', `All ${list.length} internal links from the home page work.`);
}

async function check404(origin, timeout) {
  const url = `${origin}/wp-launch-check-${Math.random().toString(36).slice(2, 10)}-not-found/`;
  const res = await get(url, { timeout, body: false });
  if (!res.ok) return result('404', '404 page', 'warn', `Could not test the 404 page: ${res.error}`);
  if (res.status === 404 || res.status === 410) {
    return result('404', '404 page', 'pass', 'A missing page returns HTTP 404.');
  }
  if (res.status >= 200 && res.status < 300) {
    return result(
      '404',
      '404 page',
      'fail',
      `A page that does not exist returns HTTP ${res.status} instead of 404 (a "soft 404"). Google may index junk URLs. Check redirect plugins that send all 404s to the home page.`,
      [url],
    );
  }
  return result('404', '404 page', 'warn', `A missing page returns HTTP ${res.status} (expected 404).`, [url]);
}

async function checkFavicon(html, origin, timeout) {
  const icons = findIconLinks(html);
  if (icons.length) return result('favicon', 'Site icon', 'pass', 'Site icon (favicon) is set.');
  const res = await get(origin + '/favicon.ico', { timeout, body: false });
  if (res.ok && res.status === 200) return result('favicon', 'Site icon', 'pass', '/favicon.ico exists.');
  return result('favicon', 'Site icon', 'warn', 'No site icon found. Add one in Appearance → Customize → Site Identity (or Site Editor → Site Icon). Google shows it next to your results.');
}

function findIconLinks(html) {
  return [...getLinks(html, 'icon'), ...getLinks(html, 'apple-touch-icon')];
}

function checkAnalytics(html) {
  const tools = [];
  if (/googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,}/.test(html)) tools.push('Google Tag Manager');
  if (/googletagmanager\.com\/gtag\/js|gtag\(\s*['"]config['"]\s*,\s*['"]G-/.test(html)) tools.push('Google Analytics 4');
  if (/plausible\.io\/js/.test(html)) tools.push('Plausible');
  if (/matomo|piwik/i.test(html)) tools.push('Matomo');
  if (/connect\.facebook\.net\/[^"']*fbevents\.js/.test(html)) tools.push('Meta Pixel');
  if (/clarity\.ms\/tag/.test(html)) tools.push('Microsoft Clarity');
  if (tools.length) return result('analytics', 'Analytics', 'info', `Found: ${uniq(tools).join(', ')}.`);
  return result(
    'analytics',
    'Analytics',
    'info',
    'No analytics tag found on the home page. If you want visitor stats from day one, add GA4 (Site Kit) or another tool before launch. It may also load only after cookie consent.',
  );
}
