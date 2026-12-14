# Step-by-step guide

From "I've never used a command line tool" to a full launch report in about 10 minutes.

---

## Step 1: Install Node.js (one time)

wp-launch-check runs on Node.js, the same free program many web tools use.

1. Go to [nodejs.org](https://nodejs.org/) and download the **LTS** version.
2. Install it with the default options.
3. Open a terminal:
   - **Windows:** press Start, type `PowerShell`, press Enter.
   - **Mac:** press Cmd+Space, type `Terminal`, press Enter.
4. Type `node -v` and press Enter. If you see a version number like `v22.11.0` (18 or higher), you're ready.

## Step 2: Run the check

In the same terminal, type this with your own domain and press Enter:

```bash
npx github:Usmanazhar12/wp-launch-check https://example.com
```

The first time, `npx` asks to download the tool. Type `y` and press Enter. Nothing is installed on your website. It runs on your computer and visits the site like a browser does.

It takes 10 to 60 seconds, depending on how many links your home page has.

**Prefer to download it?**

```bash
git clone https://github.com/Usmanazhar12/wp-launch-check.git
cd wp-launch-check
node bin/wp-launch-check.js https://example.com
```

There are no packages to install. The tool only uses what comes with Node.js.

## Step 3: Read the report

Each line has one of four labels:

| Label | Meaning | What to do |
|---|---|---|
| ✖ **FAIL** | Will hurt the launch: Google can't index the site, visitors see errors, or links break | Fix before launch, or right away if the site is live |
| ▲ **WARN** | Not a blocker, but worth fixing | Fix in the first week |
| ✔ **PASS** | Fine | Nothing |
| ℹ **INFO** | Just information | Read it |

Fails and warnings come first. Under each one there is a **How to fix** link to the right section of [CHECKS.md](CHECKS.md), which explains why it matters and how to fix it in WordPress.

At the end you get a summary like `15 passed, 2 warnings, 1 failed, 1 info`.

## Step 4: Fix, then run it again

Fix the fails (CHECKS.md has the steps), clear every cache (caching plugin, host, Cloudflare), then run the same command again until there are no fails.

## Step 5: When to run it

- **Before launch, on staging:** most checks still help (titles, PHP errors, links). The noindex and robots checks will fail on purpose on staging, which is fine at this point.
- **Right after the domain goes live:** the most important run. This is when the staging leftovers, noindex, SSL and redirects show up.
- **After every migration, theme change or big plugin update.**
- **On client sites before handover**, and save the report: `--json > report.json`.

---

## Options

| Option | What it does | Example |
|---|---|---|
| `--staging-host <host>` | Also search for your old staging address. Use it after a migration. Repeat for more than one. | `--staging-host old.example.net` |
| `--max-links <n>` | How many internal links from the home page to test. Default 30. | `--max-links 100` |
| `--timeout <seconds>` | How long to wait for a slow page. Default 15. | `--timeout 30` |
| `--json` | Print the report as JSON, for saving or for other tools | `--json > report.json` |
| `--no-color` | Plain text, for pasting into an email or ticket | `--no-color > report.txt` |

Example after moving a site from Hostinger's temporary domain:

```bash
npx github:Usmanazhar12/wp-launch-check https://example.com --staging-host example.hostingersite.com
```

## Use it in a script or CI

The tool exits with code `1` when any check fails, `0` when none do, and `2` if the command was wrong. That means a deploy script can stop when a launch check fails:

```bash
npx github:Usmanazhar12/wp-launch-check https://example.com --no-color || echo "Launch check failed"
```

## Is it safe to run on any site?

Yes. It only sends normal GET requests (like opening pages in a browser): about 45 with the default settings, 4 at a time. It never logs in, never submits forms, never adds to cart and never changes anything. Admin, login, logout and add-to-cart links are skipped on purpose.

## What it doesn't check

A tool can't replace a human for these, so check them by hand (the [staging to live checklist](https://usmanazhar.dev/insights/wordpress-staging-to-live/) covers them):

- Contact forms send and emails arrive (SMTP).
- Checkout and payments work in live mode.
- Backups are scheduled on the live server.
- Google Search Console and Analytics are connected.
- Speed (use PageSpeed Insights, and see [wp-speed-snippets](https://github.com/Usmanazhar12/wp-speed-snippets)).
