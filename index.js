// VibeCleared launch check: GitHub Action. No dependencies; Node 20+ (global fetch).
'use strict';
const fs = require('node:fs');

const input = (name, def = '') => {
  const v = process.env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`];
  return v == null || v.trim() === '' ? def : v.trim();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Workflow commands: escape data so text from the scanned site cannot inject commands.
const escData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s) => escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const cmd = (name, props, msg) => {
  const p = Object.entries(props || {}).map(([k, v]) => `${k}=${escProp(v)}`).join(',');
  process.stdout.write(`::${name}${p ? ` ${p}` : ''}::${escData(msg)}\n`);
};
// Markdown: text from the scanned site is data. No HTML, no table breaks, no links.
const md = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;')).replace(/[|`*_[\]\\]/g, '\\$&').slice(0, 240);

function setOutput(name, value) {
  const f = process.env.GITHUB_OUTPUT;
  const line = `${name}=${String(value ?? '').replace(/[\r\n]/g, ' ')}\n`;
  if (f) fs.appendFileSync(f, line); else process.stdout.write(`[output] ${line}`);
}
function summary(text) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) fs.appendFileSync(f, text); else process.stdout.write(text);
}

async function call(base, method, path, { body, key } = {}) {
  const headers = { accept: 'application/json', 'user-agent': 'vibecleared-github-action/1' };
  if (body) headers['content-type'] = 'application/json';
  if (key) headers.authorization = `Bearer ${key}`;
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(150_000) });
  let data;
  try { data = await r.json(); } catch { data = null; }
  // A reply that is not a JSON object (maintenance page, proxy error) is never a result.
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: r.status >= 400 ? r.status : 502, data: { error: `VibeCleared returned no valid answer (HTTP ${r.status}).`, code: 'bad_response' } };
  return { status: r.status, data };
}

async function run() {
  const base = input('api-base', 'https://vibecleared.com').replace(/\/+$/, '');
  const url = input('url');
  const key = input('api-key');
  const failOn = input('fail-on', 'high').toLowerCase();
  const minScore = input('min-score');
  const timeoutS = Number(input('timeout', '300')) || 300;
  const deadline = Date.now() + timeoutS * 1000;
  if (!url && !key) throw new Error('Set "url" (the site to check) or "api-key" (to re-check the site of your paid report).');
  if (key && !/^vc_[A-Za-z0-9_-]{20,64}$/.test(key)) throw new Error('api-key must be a VibeCleared report key (vc_…).');
  const gate = { fail_on: failOn, ...(minScore !== '' && { min_score: Number(minScore) }) };
  const qs = `?fail_on=${encodeURIComponent(failOn)}${minScore !== '' ? `&min_score=${encodeURIComponent(minScore)}` : ''}`;

  // Start: re-check with a key, otherwise (or when re-checks are used up) a free scan. Retry when busy.
  let r, mode = key ? 'recheck' : 'scan';
  for (;;) {
    r = mode === 'recheck'
      ? await call(base, 'POST', '/api/v1/recheck', { key, body: gate })
      : await call(base, 'POST', '/api/v1/scans', { body: { url, ...gate } });
    if (mode === 'recheck' && r.data.code === 'recheck_limit' && url) {
      cmd('warning', { title: 'VibeCleared' }, `${r.data.error} Running a free scan instead (no fix details or comparison).`);
      mode = 'scan';
      continue;
    }
    if ((r.data.code === 'busy' || r.data.code === 'rate_limited') && Date.now() + 30_000 < deadline) {
      console.log(`VibeCleared: ${r.data.error} Retrying in 30 s.`);
      await sleep(30_000);
      continue;
    }
    break;
  }
  if (r.status >= 400) throw new Error(`${r.data.error || `HTTP ${r.status}`}${r.data.code ? ` (${r.data.code})` : ''}`);

  // Wait for the result.
  let out = r.data;
  while (out.status === 'pending') {
    if (Date.now() > deadline) throw new Error(`The scan did not finish within ${timeoutS} s.`); // no scan id: logs of public repos are public
    await sleep(10_000);
    const s = await call(base, 'GET', `/api/v1/scans/${encodeURIComponent(out.scan_id)}${qs}`, { key: mode === 'recheck' ? key : '' });
    if (s.status >= 400) throw new Error(s.data.error || `HTTP ${s.status}`);
    out = { ...s.data, comparison: out.comparison || s.data.comparison };
  }
  if (out.status === 'failed') throw new Error(`The scan failed: ${out.error || 'unknown error'}`);

  // Only a finished scan with an explicit gate decision may pass or fail the step.
  if (out.status !== 'done') throw new Error(`VibeCleared returned no finished scan (status: ${out.status ?? 'missing'}).`);
  const g = out.gate;
  if (!g || typeof g.passed !== 'boolean' || !Array.isArray(g.blocking)) throw new Error('VibeCleared returned no gate decision for this scan.');
  setOutput('score', out.launch_score ?? '');
  setOutput('grade', out.grade ?? '');
  setOutput('verdict', out.verdict ?? '');
  setOutput('passed', String(!!g.passed));
  setOutput('blocking', g.blocking.length);
  setOutput('scan-id', out.scan_id);
  // A paid report's private link gives control over it, so shared places (summary, outputs) get the read-only team link.
  const shareUrl = out.paid ? out.team_url || '' : out.report_url || `${base}/scan/${out.scan_id}`;
  setOutput('report-url', shareUrl);

  for (const b of g.blocking) cmd('error', { title: `VibeCleared: ${b.severity}` }, b.title);

  const icon = g.passed ? '✅' : '❌';
  let s = `## ${icon} VibeCleared launch check\n\n`;
  s += `**${md(out.url)}** · Launch Score **${out.launch_score ?? '–'}** (${md(out.grade ?? '–')}) · ${out.checks_passed ?? '?'}/${out.checks_run ?? '?'} checks passed\n\n`;
  s += g.passed ? `Passed: no findings at or above **${failOn}**${g.min_score != null ? ` and score ≥ ${g.min_score}` : ''}.\n\n`
    : `Failed: ${g.blocking.length} finding(s) at or above **${failOn}**${g.score_below_minimum ? `, score below ${g.min_score}` : ''}.\n\n`;
  const list = (out.findings || []);
  if (list.length) {
    s += '| Severity | Finding |\n|---|---|\n';
    for (const f of list.slice(0, 40)) s += `| ${md(f.severity)} | ${md(f.title)} |\n`;
    s += '\n';
  }
  const c = out.comparison;
  if (c) s += `Since the last scan: **${c.fixed?.length ?? 0} fixed**, ${c.still_open?.length ?? 0} still open, ${c.new?.length ?? 0} new.\n\n`;
  s += out.paid
    ? (shareUrl ? `Read-only report for the team: ${shareUrl}\n` : 'Evidence, fixes and fix prompts are in your report (link in your e-mail).\n')
    : `Evidence, fixes and AI fix prompts for every finding are in the full report: ${shareUrl}\n`;
  summary(s);
  console.log(`VibeCleared: ${out.url} — Launch Score ${out.launch_score} (${out.grade}), ${g.passed ? 'passed' : `failed (${g.blocking.length} blocking)`}.`);
  if (!g.passed) process.exitCode = 1;
}

run().catch((e) => {
  const soft = input('fail-on-error', 'true').toLowerCase() === 'false';
  cmd(soft ? 'warning' : 'error', { title: 'VibeCleared' }, e.message);
  setOutput('passed', soft ? 'true' : 'false');
  if (!soft) process.exitCode = 1;
});
