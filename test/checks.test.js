import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runChecks, isStagingHost, parseRobots, blocksEverything, normalizeUrl } from '../src/checks.js';
import { parseAttrs, getMeta, resourceUrls, getTitle } from '../src/html.js';

// A fake "site" with typical launch mistakes, served on localhost.
const BAD_HOME = `<!doctype html><html><head>
<title>Just another WordPress site</title>
<meta name='robots' content='noindex, nofollow' />
<link rel="canonical" href="https://example.hostingersite.com/">
<link rel="stylesheet" href="http://cdn.example.com/style.css">
</head><body>
<img src="https://example.hostingersite.com/wp-content/uploads/logo.png">
<a href="/about/">About</a>
<a href="/missing-page/">Broken</a>
<a href="mailto:a@b.c">Mail</a>
<b>Warning</b>:  Undefined variable $foo in /home/site/wp-content/themes/x/header.php on line <b>12</b><br>
<script>var cfg = {"url":"https:\\/\\/staging.example.com\\/wp-json"};</script>
</body></html>`;

const GOOD_HOME = `<!doctype html><html><head>
<title>Example Store | Handmade bags</title>
<meta name="description" content="Handmade leather bags, shipped worldwide.">
<link rel="canonical" href="PLACEHOLDER/">
<link rel="icon" href="/icon.png">
</head><body><a href="/about/">About</a></body></html>`;

function makeServer(kind) {
  return http.createServer((req, res) => {
    const base = `http://${req.headers.host}`;
    const send = (status, body, type = 'text/html') => {
      res.writeHead(status, { 'content-type': type });
      res.end(body);
    };
    if (req.url === '/') return send(200, kind === 'bad' ? BAD_HOME : GOOD_HOME.replace('PLACEHOLDER', base));
    if (req.url === '/about/') return send(200, '<title>About</title>');
    if (req.url === '/robots.txt') {
      return send(
        200,
        kind === 'bad' ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nDisallow: /wp-admin/\nSitemap: ${base}/wp-sitemap.xml\n`,
        'text/plain',
      );
    }
    if (req.url === '/wp-sitemap.xml') {
      const loc = kind === 'bad' ? 'https://example.hostingersite.com/about/' : `${base}/about/`;
      return send(200, `<?xml version="1.0"?><urlset><url><loc>${loc}</loc></url></urlset>`, 'application/xml');
    }
    // The bad site sends every missing page to a 200 (soft 404).
    if (kind === 'bad') return send(200, '<title>Home</title>');
    return send(404, 'Not found');
  });
}

let bad, good, badUrl, goodUrl;
before(async () => {
  bad = makeServer('bad');
  good = makeServer('good');
  await new Promise((r) => bad.listen(0, '127.0.0.1', r));
  await new Promise((r) => good.listen(0, '127.0.0.1', r));
  badUrl = `http://127.0.0.1:${bad.address().port}/`;
  goodUrl = `http://127.0.0.1:${good.address().port}/`;
});
after(() => {
  bad.close();
  good.close();
});

const byId = (report, id) => report.results.find((r) => r.id === id);

test('bad site: every launch mistake is caught', async () => {
  // staging.example.com only counts as staging next to example.com, so pass it as the old staging host.
  const report = await runChecks(badUrl, { timeout: 5000, stagingHosts: ['staging.example.com'] });
  assert.equal(byId(report, 'noindex').status, 'fail');
  assert.equal(byId(report, 'robots').status, 'fail');
  assert.equal(byId(report, 'sitemap-urls').status, 'fail');
  assert.equal(byId(report, 'title').status, 'fail');
  assert.equal(byId(report, 'canonical').status, 'fail');
  assert.equal(byId(report, 'staging-urls').status, 'fail');
  assert.equal(byId(report, 'php-errors').status, 'fail');
  assert.equal(byId(report, '404').status, 'fail');
  assert.equal(byId(report, 'description').status, 'warn');
  const staging = byId(report, 'staging-urls').details.join(' ');
  assert.match(staging, /hostingersite\.com/);
  assert.match(staging, /staging\.example\.com/);
  assert.ok(report.counts.fail >= 8);
});

test('good site: no failures', async () => {
  const report = await runChecks(goodUrl, { timeout: 5000 });
  const failed = report.results.filter((r) => r.status === 'fail');
  assert.deepEqual(failed, []);
  assert.equal(byId(report, 'links').status, 'pass');
  assert.equal(byId(report, '404').status, 'pass');
  assert.equal(byId(report, 'sitemap').status, 'pass');
});

test('broken internal links are reported', async () => {
  const report = await runChecks(badUrl, { timeout: 5000 });
  // The bad server answers 200 to everything, so links pass there. Check the good one with a 404 link instead.
  assert.ok(byId(report, 'links'));
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<title>T</title><a href="/gone/">x</a><a href="/ok/">y</a>');
    }
    res.writeHead(req.url === '/ok/' ? 200 : 404);
    res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const r2 = await runChecks(`http://127.0.0.1:${srv.address().port}/`, { timeout: 5000 });
  srv.close();
  const links = byId(r2, 'links');
  assert.equal(links.status, 'fail');
  assert.match(links.details.join(' '), /404 .*\/gone\//);
});

test('unreachable site fails cleanly', async () => {
  const report = await runChecks('http://127.0.0.1:1/', { timeout: 3000 });
  assert.equal(report.results[0].status, 'fail');
});

test('isStagingHost', () => {
  assert.equal(isStagingHost('example.hostingersite.com', 'example.com'), true);
  assert.equal(isStagingHost('staging.example.com', 'example.com'), true);
  assert.equal(isStagingHost('dev.example.com', 'www.example.com'), true);
  assert.equal(isStagingHost('localhost', 'example.com'), true);
  assert.equal(isStagingHost('mysite.local', 'example.com'), true);
  assert.equal(isStagingHost('example-staging.com', 'example.com'), true);
  assert.equal(isStagingHost('old.test', 'example.com', ['old.test']), true);
  // Not staging:
  assert.equal(isStagingHost('www.example.com', 'example.com'), false);
  assert.equal(isStagingHost('dev.visualwebsiteoptimizer.com', 'example.com'), false);
  assert.equal(isStagingHost('developer.wordpress.org', 'example.com'), false);
  assert.equal(isStagingHost('example.wpenginepowered.com', 'example.com'), false);
  assert.equal(isStagingHost('fonts.googleapis.com', 'example.com'), false);
});

test('robots.txt parsing', () => {
  assert.equal(blocksEverything(parseRobots('User-agent: *\nDisallow: /')), true);
  assert.equal(blocksEverything(parseRobots('User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php')), false);
  assert.equal(blocksEverything(parseRobots('User-agent: *\nDisallow:')), false);
  // Googlebot group wins over *.
  assert.equal(blocksEverything(parseRobots('User-agent: Googlebot\nDisallow:\n\nUser-agent: *\nDisallow: /')), false);
  assert.equal(blocksEverything(parseRobots('User-agent: BadBot\nDisallow: /')), false);
  const info = parseRobots('Sitemap: https://x.com/sitemap_index.xml\nUser-agent: *\nDisallow:');
  assert.deepEqual(info.sitemaps, ['https://x.com/sitemap_index.xml']);
});

test('html helpers', () => {
  assert.deepEqual(parseAttrs(` name='robots' content="noindex, follow" data-x=1 hidden`), {
    name: 'robots',
    content: 'noindex, follow',
    'data-x': '1',
    hidden: '',
  });
  assert.deepEqual(getMeta('<meta content="A &amp; B" name="description">', 'description'), ['A & B']);
  assert.equal(getTitle('<title>\n  Hello &amp; welcome </title>'), 'Hello & welcome');
  const urls = resourceUrls('<img srcset="http://a.com/1.jpg 1x, https://a.com/2.jpg 2x"><style>.x{background:url(http://b.com/x.png)}</style>');
  assert.ok(urls.includes('http://a.com/1.jpg'));
  assert.ok(urls.includes('http://b.com/x.png'));
});

test('normalizeUrl adds https and a trailing slash', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('http://example.com'), 'http://example.com/');
  assert.throws(() => normalizeUrl(''));
});
