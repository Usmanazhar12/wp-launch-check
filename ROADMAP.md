# Roadmap

What is done, what comes next, and the rules every new check must follow.

## Done: v1.0.0

- 17 checks plus 3 info notes: site loads, SSL, HTTPS, http → https redirect, www, noindex, robots.txt, sitemap, sitemap URLs, title, meta description, canonical, mixed content, staging leftovers, PHP errors, internal links, 404 page, favicon, final domain, staging URL notice, analytics.
- Text and JSON reports, exit code for scripts.
- No dependencies, Node.js 18+.
- Tests with a fake broken site and a fake healthy site.
- [Step-by-step guide](docs/GUIDE.md) and [explanation of every check](docs/CHECKS.md).

## Next: v1.1.0

- [ ] Check more than the home page: the first 10 URLs from the sitemap (noindex, title, canonical, mixed content on each).
- [ ] Open Graph tags (`og:title`, `og:image`) so links look right when shared on Facebook, LinkedIn and WhatsApp.
- [ ] `ads.txt` / `llms.txt` presence (info only).
- [ ] Security headers (HSTS, X-Content-Type-Options) as info.
- [ ] Publish to npm so the command becomes `npx wp-launch-check example.com`.

## Later: v1.2.0

- [ ] A GitHub Action, so agencies can run it after every deploy.
- [ ] HTML report file (`--html report.html`) to send to clients.
- [ ] WooCommerce extras: shop, cart and checkout pages load and aren't cached with someone else's cart.

## Rules for every check

1. **Read only.** GET requests to public URLs. Never log in, never submit forms, never add to cart.
2. **Polite.** No more than 4 requests at a time, and a sensible total.
3. **No false alarms on healthy sites.** Every new check is run on several real, healthy WordPress sites before release.
4. **Explained in [CHECKS.md](docs/CHECKS.md)** with: why it matters, how the tool checks, how to fix it in WordPress.
5. **Tested** in `test/` with a case that fails and a case that passes.
6. **No dependencies** unless there's no other way.
