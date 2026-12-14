# What each check means, and how to fix it

Each section below matches one line of the report. For each check:

- **Why it matters:** what goes wrong if you skip it.
- **How the tool checks:** exactly what it looks at, so you can check by hand too.
- **How to fix it in WordPress:** the usual cause and the fix.

The report links straight to the right section when a check fails or warns.

Most of these mistakes happen when a site moves from staging to the live domain. The full checklist (with the things a tool can't check, like forms and emails) is here: [WordPress staging to live checklist](https://usmanazhar.dev/insights/wordpress-staging-to-live/).

## Contents

| Check | What it catches | Level when wrong |
|---|---|---|
| [reachable](#reachable) | Site doesn't load, or blocks bots | Fail |
| [ssl](#ssl) | Expired, wrong or self-signed SSL certificate | Fail |
| [https](#https) | Site still on http:// | Fail |
| [http-redirect](#http-redirect) | http:// doesn't redirect to https://, or uses a temporary redirect | Fail / Warn |
| [www](#www) | www and non-www both live | Fail / Warn |
| [noindex](#noindex) | "Discourage search engines" left on | Fail |
| [robots](#robots) | robots.txt blocks the whole site | Fail |
| [sitemap](#sitemap) | No XML sitemap, or not in robots.txt | Fail / Warn |
| [sitemap-urls](#sitemap-urls) | Sitemap still lists the staging domain | Fail / Warn |
| [title](#title) | Missing or default title ("Just another WordPress site") | Fail / Warn |
| [description](#description) | Missing or too-long meta description | Warn |
| [canonical](#canonical) | Canonical tag points to another domain | Fail / Warn |
| [mixed-content](#mixed-content) | Images, scripts or CSS loaded over http:// | Fail |
| [staging-urls](#staging-urls) | Links or files still pointing to staging, temp or local addresses | Fail |
| [php-errors](#php-errors) | PHP warnings printed on the page | Fail |
| [links](#links) | Broken internal links from the home page | Fail / Warn |
| [404](#404) | Missing pages return 200 (soft 404) | Fail / Warn |
| [favicon](#favicon) | No site icon | Warn |
| [final-domain](#final-domain) | Site redirects to a different domain | Warn |
| [checking-staging](#checking-staging) | You're checking a staging URL | Info |
| [analytics](#analytics) | Which analytics tag was found | Info |

---

## reachable

**Site loads**

**Why it matters.** If this tool can't load the home page, Google may not be able to either.

**How the tool checks.** A normal GET request to the URL you gave, following redirects. It fails on a network error or an HTTP status of 400 or more.

**How to fix it.**
- **403, 429 or 503:** a firewall, security plugin (Wordfence, Solid Security), Cloudflare "Bot Fight Mode" or the host's bot protection blocked the request. If the site opens fine in your browser, check that the same rule doesn't block Googlebot. Search Console → URL Inspection → "Test live URL" shows what Google sees.
- **500:** a PHP fatal error. Check the host's error log or turn on `WP_DEBUG_LOG` in `wp-config.php`.
- **"domain does not resolve":** DNS for the domain isn't pointing anywhere yet. Check the A record at your domain registrar or Cloudflare.

## ssl

**SSL certificate**

**Why it matters.** Browsers show a full-page "Your connection is not private" warning. Nobody gets past it.

**How the tool checks.** Node.js checks the certificate the same way a browser does: expired, issued for another domain, self-signed or missing the intermediate certificate all fail.

**How to fix it.** In your hosting panel, issue a free Let's Encrypt (or the host's own) certificate for **both** `example.com` and `www.example.com`. If you just pointed the domain, wait for DNS to update, then issue it again. On Cloudflare, set SSL mode to "Full (strict)" once the host has a certificate.

## https

**HTTPS**

**Why it matters.** Google uses HTTPS as a ranking signal, Chrome marks http pages "Not secure", and payments and logins must be encrypted.

**How the tool checks.** After following redirects, does the home page end up on `https://`?

**How to fix it.** Install a certificate (see [ssl](#ssl)), then in **Settings → General** change both "WordPress Address" and "Site Address" to `https://`. Then add the redirect below.

## http-redirect

**http → https redirect**

**Why it matters.** Old links, bookmarks and people typing the domain still use `http://`. Without a permanent (301) redirect they either land on an insecure page or Google keeps two copies of the site.

**How the tool checks.** It requests `http://yourdomain/` and follows each redirect one hop at a time. It fails if it doesn't end on https on the same site. It warns if a redirect is temporary (302/307) or if it takes more than 2 hops.

**How to fix it.** Most hosts have a "Force HTTPS" switch. Or add this to the top of `.htaccess` (Apache/LiteSpeed):

```apache
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^(.*)$ https://%{HTTP_HOST}/$1 [L,R=301]
```

On Cloudflare: **SSL/TLS → Edge Certificates → Always Use HTTPS**.

## www

**www and non-www**

**Why it matters.** `www.example.com` and `example.com` are different sites to Google. If both load, rankings split between duplicates.

**How the tool checks.** It requests the other version (with or without `www`) on https and checks that it redirects to the version the site uses. It warns if the other version doesn't work at all (no DNS or no SSL), because some visitors will type it.

**How to fix it.** Pick one version and set it in **Settings → General**. Make sure DNS has records for both, the SSL certificate covers both, and the host redirects the other one with a 301.

## noindex

**Search engines allowed**

**Why it matters.** This is the most common launch mistake. Staging sites are hidden from Google on purpose, and the setting gets copied to the live site. Google then removes the whole site from results.

**How the tool checks.** It looks for `noindex` (or `none`) in `<meta name="robots">`, `<meta name="googlebot">` and the `X-Robots-Tag` HTTP header of the home page.

**How to fix it.**
1. **Settings → Reading** → untick **"Discourage search engines from indexing this site"** → Save.
2. In Yoast / Rank Math / SEOPress, check the home page and the global settings aren't set to noindex.
3. If the header is the cause, look in `.htaccess`, the host panel (some staging tools add it) or a security plugin.
4. In Google Search Console, use URL Inspection → Request indexing.

## robots

**robots.txt**

**Why it matters.** `Disallow: /` tells every search engine not to crawl anything. Like noindex, it is often copied from staging.

**How the tool checks.** It reads `/robots.txt` and looks at the group for `Googlebot` (or `*` if there isn't one). It fails if that group has `Disallow: /` without `Allow: /`. It warns if robots.txt is missing (WordPress normally creates a virtual one).

**How to fix it.** If there is a real `robots.txt` file in the site's root folder, edit it (or delete it to use WordPress's virtual one). Yoast and Rank Math also have a robots.txt editor. A good default for WordPress:

```
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

Sitemap: https://example.com/sitemap_index.xml
```

## sitemap

**XML sitemap**

**Why it matters.** The sitemap is the list of pages you want Google to find. It speeds up indexing of a new site a lot.

**How the tool checks.** It tries every `Sitemap:` line in robots.txt, then `/sitemap_index.xml` (Yoast, Rank Math), `/wp-sitemap.xml` (WordPress core) and `/sitemap.xml`. It passes on the first one that returns XML with `<urlset>` or `<sitemapindex>`. It warns if robots.txt doesn't list it.

**How to fix it.** Turn on the sitemap in your SEO plugin (or make sure nothing disables the core one). Add the `Sitemap:` line to robots.txt. Submit it in **Google Search Console → Sitemaps** and in Bing Webmaster Tools.

## sitemap-urls

**Sitemap URLs**

**Why it matters.** If the sitemap still lists `staging.example.com` or a temporary domain, Google crawls the wrong site.

**How the tool checks.** It reads the `<loc>` URLs of the sitemap (and the first child sitemap of an index) and fails if any are on another domain or a staging domain. It warns if any use `http://`.

**How to fix it.**
1. **Settings → General**: both addresses must be the live `https://` domain.
2. Search-replace the old address in the database with the Better Search Replace plugin, or WP-CLI: `wp search-replace 'https://old.example.com' 'https://example.com' --all-tables --dry-run` (remove `--dry-run` when the numbers look right). Take a backup first.
3. Clear caches, and in Yoast/Rank Math re-save the sitemap settings.

## title

**Page title**

**Why it matters.** The title is the blue link in Google results. "Just another WordPress site" or an empty title costs clicks.

**How the tool checks.** It reads `<title>` from the home page. It fails if it's missing or a WordPress default. It warns over 65 characters, because Google cuts long titles.

**How to fix it.** Set the home page title in your SEO plugin, or **Settings → General → Site Title** and **Tagline**. Aim for 50–60 characters: brand plus what you do.

## description

**Meta description**

**Why it matters.** Google often uses it as the grey text under your result. A good one gets more clicks.

**How the tool checks.** It reads `<meta name="description">`. Warns if missing or longer than 160 characters.

**How to fix it.** Write one in your SEO plugin's home page settings: about 140–155 characters, saying what you offer and who it's for.

## canonical

**Canonical tag**

**Why it matters.** The canonical tag tells Google which URL is the "real" one. If it points to the staging domain, Google may index staging instead of the live site.

**How the tool checks.** It reads `<link rel="canonical">`. It fails if it points to another domain. It warns if there is none, or there are two different ones (two SEO plugins fighting).

**How to fix it.** Run the search-replace from [sitemap-urls](#sitemap-urls). Keep only one SEO plugin active.

## mixed-content

**Mixed content**

**Why it matters.** On an https page, browsers block http scripts and styles (the page breaks) and warn about http images (the padlock goes away).

**How the tool checks.** It lists every image, `srcset`, script, stylesheet, iframe, video, audio and CSS `url()` on the home page that starts with `http://`.

**How to fix it.**
1. Search-replace `http://example.com` → `https://example.com` in the database (see [sitemap-urls](#sitemap-urls)).
2. **Elementor → Tools → Replace URL**, then **Elementor → Tools → Regenerate CSS & Data**.
3. Check theme options, widgets and custom CSS for hard-coded `http://` links.
4. For third-party files, use their https address or remove them.

## staging-urls

**Leftover staging URLs**

**Why it matters.** Links and images that still point to the staging copy break when staging is deleted, leak the staging address to Google, and can send visitors to a half-finished site.

**How the tool checks.** It finds every absolute URL in the home page HTML (including inline JSON from page builders) and flags hosts that look like staging, temporary or local addresses:
- `staging.`, `dev.`, `test.`, `stage.`, `uat.` and similar sub-domains of your own domain,
- hosting temporary domains such as `*.hostingersite.com`, `*.wpengine.com`, `*.kinsta.cloud`, `*.cloudwaysapps.com`, `*.myftpupload.com`, `*.flywheelsites.com`, `*.pantheonsite.io`, `*.instawp.xyz`, `*.tastewp.com`, `*.wpcomstaging.com`,
- `localhost`, `127.0.0.1`, `*.local`, `*.test`.

Use `--staging-host old.example.net` to add your own old address.

**How to fix it.** Same as [sitemap-urls](#sitemap-urls): search-replace the old address everywhere, then Elementor → Tools → Replace URL, then clear all caches.

## php-errors

**PHP errors on the page**

**Why it matters.** Lines like "Warning: Undefined variable ... on line 12" look broken to visitors, get indexed by Google, and show your server's folder paths to attackers.

**How the tool checks.** It looks for PHP's `<b>Warning</b>:`, `Notice`, `Deprecated`, `Fatal error` and `Parse error` output, and WordPress's "There has been a critical error" message.

**How to fix it.** In `wp-config.php` on the live site:

```php
define( 'WP_DEBUG', false );
define( 'WP_DEBUG_DISPLAY', false );
@ini_set( 'display_errors', 0 );
```

Then fix the cause: update the theme or plugin named in the message, or check it against your PHP version.

## links

**Internal links**

**Why it matters.** Broken links in the menu or on the home page send visitors and Google to 404 pages. After a migration they are usually links still using staging paths.

**How the tool checks.** It collects the links on the home page that point to your own site (up to `--max-links`, default 30), skips admin, login, feed and add-to-cart links, and requests each one. It fails on any 4xx/5xx or network error. It warns about internal links written with `http://`.

**How to fix it.** Edit the menu (**Appearance → Menus** or the Site Editor) and the home page. For pages that moved, add a 301 redirect with the free Redirection plugin or Rank Math's redirections.

## 404

**404 page**

**Why it matters.** A missing page should answer "404 Not Found". If it answers "200 OK" (a "soft 404"), Google can index thousands of junk URLs and wastes time crawling them.

**How the tool checks.** It requests a random address that can't exist and looks at the status code.

**How to fix it.** Usually a plugin that redirects every 404 to the home page ("404 to homepage", some SEO plugin settings). Turn that off and use a real 404 template instead. Redirect only specific old URLs to their new pages.

## favicon

**Site icon**

**Why it matters.** Google shows the site icon next to your result on mobile and desktop. Without one, you get a generic globe.

**How the tool checks.** It looks for `<link rel="icon">` or `apple-touch-icon`, then for `/favicon.ico`.

**How to fix it.** **Appearance → Customize → Site Identity → Site Icon**, or in block themes **Site Editor → Settings → Site Icon**. Use a square image at least 512×512 px.

## final-domain

**Final domain**

**Why it matters.** If the URL you checked redirects to a different domain, either you're checking the wrong site, or the site address is still set to another domain.

**How to fix it.** Check **Settings → General**. If the redirect is on purpose (an old domain moved to a new one), you can ignore this.

## checking-staging

**Checking a staging URL**

Information only. The address you checked looks like a staging or temporary domain. That's fine before launch. Run the tool again on the live domain once DNS points to it.

## analytics

**Analytics**

Information only. It reports which tags it found on the home page: Google Tag Manager, GA4, Plausible, Matomo, Meta Pixel or Microsoft Clarity. If none are found and you want visitor numbers from day one, add one before launch. A tag that only loads after cookie consent won't be seen by this tool.
