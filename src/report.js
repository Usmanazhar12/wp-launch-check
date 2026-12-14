// Turns check results into a readable report for the terminal.

const DOCS = 'https://github.com/Usmanazhar12/wp-launch-check/blob/main/docs/CHECKS.md';

export function formatReport(report, { color = true } = {}) {
  const c = colors(color);
  const icon = {
    pass: c.green('✔ PASS'),
    warn: c.yellow('▲ WARN'),
    fail: c.red('✖ FAIL'),
    info: c.cyan('ℹ INFO'),
  };
  const lines = [];
  lines.push('');
  lines.push(c.bold(`wp-launch-check: ${report.url}`));
  lines.push(c.dim(`Checked ${new Date(report.checkedAt).toLocaleString()}`));
  lines.push('');

  const order = { fail: 0, warn: 1, info: 2, pass: 3 };
  const sorted = [...report.results].sort((a, b) => order[a.status] - order[b.status]);
  for (const r of sorted) {
    lines.push(`${icon[r.status]}  ${c.bold(r.title)}`);
    lines.push(`        ${r.message}`);
    for (const d of r.details || []) lines.push(c.dim(`          - ${d}`));
    if (r.status === 'fail' || r.status === 'warn') lines.push(c.dim(`        How to fix: ${DOCS}#${r.id}`));
    lines.push('');
  }

  const { pass, warn, fail, info } = report.counts;
  const summary = `${pass} passed, ${warn} warning${warn === 1 ? '' : 's'}, ${fail} failed, ${info} info`;
  lines.push(c.bold(fail ? c.red(summary) : warn ? c.yellow(summary) : c.green(summary)));
  lines.push(
    fail
      ? 'Fix the failed checks before you launch (or right now, if the site is already live).'
      : warn
        ? 'No blockers found. Review the warnings, then launch.'
        : 'All clear. Ready to launch.',
  );
  lines.push('');
  lines.push(c.dim('Full launch checklist: https://usmanazhar.dev/insights/wordpress-staging-to-live/'));
  lines.push('');
  return lines.join('\n');
}

function colors(on) {
  const wrap = (open, close) => (s) => (on ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));
  return {
    bold: wrap(1, 22),
    dim: wrap(2, 22),
    red: wrap(31, 39),
    green: wrap(32, 39),
    yellow: wrap(33, 39),
    cyan: wrap(36, 39),
  };
}
