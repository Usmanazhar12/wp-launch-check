#!/usr/bin/env node
// wp-launch-check: check a WordPress site before (or right after) launch.
// Usage: wp-launch-check https://example.com [--json] [--max-links 30] [--staging-host old.example.com]

import { runChecks } from '../src/checks.js';
import { formatReport } from '../src/report.js';
import { readFileSync } from 'node:fs';

const HELP = `
wp-launch-check: check a WordPress site before launch.

Usage:
  wp-launch-check <site-url> [options]

Examples:
  wp-launch-check https://example.com
  wp-launch-check example.com --staging-host example.hostingersite.com
  wp-launch-check https://example.com --json > report.json

Options:
  --max-links <n>        How many internal links from the home page to test (default 30)
  --staging-host <host>  Your old staging domain, to search for leftovers (can repeat)
  --timeout <seconds>    Time to wait for each request (default 15)
  --json                 Print the report as JSON
  --no-color             Plain text output
  -v, --version          Show the version
  -h, --help             Show this help

Exit code: 0 when nothing failed, 1 when a check failed, 2 on bad usage.
The tool only reads public pages (GET requests). It never logs in or changes anything.
`;

function parseArgs(argv) {
  const opts = { stagingHosts: [], maxLinks: 30, timeout: 15, json: false, color: process.stdout.isTTY && !process.env.NO_COLOR };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-v' || a === '--version') opts.version = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--no-color') opts.color = false;
    else if (a === '--max-links') opts.maxLinks = toInt(next(), a);
    else if (a === '--timeout') opts.timeout = toInt(next(), a);
    else if (a === '--staging-host') opts.stagingHosts.push(cleanHost(next()));
    else if (a.startsWith('-')) throw new Error(`Unknown option: ${a}`);
    else rest.push(a);
  }
  opts.url = rest[0];
  return opts;
}

function toInt(v, name) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a number`);
  return n;
}

function cleanHost(v) {
  return v.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message + '\n' + HELP);
    process.exit(2);
  }
  if (opts.version) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(pkg.version);
    return;
  }
  if (opts.help || !opts.url) {
    console.log(HELP);
    process.exit(opts.help ? 0 : 2);
  }

  const showProgress = !opts.json && process.stderr.isTTY;
  const onProgress = (msg) => {
    if (showProgress) process.stderr.write(`\r\x1b[2K${msg}...`);
  };

  let report;
  try {
    report = await runChecks(opts.url, {
      maxLinks: opts.maxLinks,
      timeout: opts.timeout * 1000,
      stagingHosts: opts.stagingHosts,
      onProgress,
    });
  } catch (e) {
    if (showProgress) process.stderr.write('\r\x1b[2K');
    console.error(`Error: ${e.message}`);
    process.exit(2);
  }
  if (showProgress) process.stderr.write('\r\x1b[2K');

  if (opts.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatReport(report, { color: opts.color }));
  process.exitCode = report.counts.fail ? 1 : 0;
}

main();
