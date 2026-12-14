# wp-launch-check

Check a WordPress site before (or right after) it goes live. One command finds the mistakes that usually come along when a site moves from staging to the real domain: **noindex left on, robots.txt blocking Google, the sitemap still listing the staging domain, SSL and redirect problems, mixed content, broken links and leftover staging URLs.**

```bash
npx github:Usmanazhar12/wp-launch-check https://example.com
```

It only reads public pages, like a browser. It never logs in and never changes anything on the site. No packages to install: it only needs Node.js 18 or newer.

## Start here

1. **[Step-by-step guide](docs/GUIDE.md):** install Node.js, run the check, read the report, fix and run again.
2. **[What each check means, and how to fix it](docs/CHECKS.md):** why it matters, how the tool checks, and the fix in WordPress.

Plans for new checks are in the [roadmap](ROADMAP.md).

## Example report

```
wp-launch-check: https://example.com/

✖ FAIL  Search engines allowed
        The home page tells search engines NOT to index it. In WordPress, go to
        Settings → Reading and untick "Discourage search engines from indexing this site"...
          - <meta name="robots" content="noindex, nofollow">
        How to fix: .../docs/CHECKS.md#noindex

✖ FAIL  Leftover staging URLs
        2 link(s) or file(s) point to a staging, temporary or local address...
          - https://example.hostingersite.com/wp-content/uploads/logo.png

✔ PASS  HTTPS
        Site loads over https with a valid SSL certificate.
...
14 passed, 1 warning, 2 failed, 1 info
Fix the failed checks before you launch (or right now, if the site is already live).
```

## What it checks

| Check | Catches |
|---|---|
| Site loads | Errors, or bot protection that may also block Google |
| SSL certificate | Expired, wrong-domain or self-signed certificates |
| HTTPS + http → https redirect | Site on http, or a temporary (302) redirect |
| www and non-www | Both versions live as duplicates |
| Search engines allowed | "Discourage search engines" / noindex left on |
| robots.txt | `Disallow: /` copied from staging |
| XML sitemap + sitemap URLs | No sitemap, or sitemap still lists the staging domain |
| Title, meta description, canonical | "Just another WordPress site", missing description, canonical pointing to staging |
| Mixed content | Images, scripts and CSS loaded over http:// |
| Leftover staging URLs | staging., dev., localhost, *.hostingersite.com, *.kinsta.cloud, *.wpengine.com and more |
| PHP errors on the page | Warnings and notices printed for visitors to see |
| Internal links | Broken links from the home page |
| 404 page | Soft 404s (missing pages returning 200) |
| Site icon | Missing favicon |
| Analytics (info) | Which analytics tag was found |

Every check is explained in [docs/CHECKS.md](docs/CHECKS.md).

## Options

```
--staging-host <host>  Your old staging domain, to search for leftovers (can repeat)
--max-links <n>        Internal links from the home page to test (default 30)
--timeout <seconds>    Time to wait for each request (default 15)
--json                 Print the report as JSON
--no-color             Plain text output
```

Exit code is `1` when a check fails, so you can use it in deploy scripts and CI.

## What it doesn't check

Forms and emails, live payments, backups, Search Console setup and speed need a human. The full list is in my [WordPress staging to live checklist](https://usmanazhar.dev/insights/wordpress-staging-to-live/). For speed, see [wp-speed-snippets](https://github.com/Usmanazhar12/wp-speed-snippets).

## Run the tests

```bash
node --test test/
```

The tests start two small local servers (one "broken" site, one healthy site) and check that every mistake is caught and the healthy site passes.

## Need a hand?

I'm Usman Azhar, a WordPress and WooCommerce developer. If you'd rather have someone handle the move to live for you, I do migrations, speed and technical SEO at [usmanazhar.dev](https://usmanazhar.dev/).

Found a bug, or a staging host the tool doesn't know? Open an issue.

## License

MIT. Use it on client sites, change it, ship it.
