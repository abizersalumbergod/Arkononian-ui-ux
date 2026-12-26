#!/usr/bin/env node
// learn: the skill's memory. Logs the mistakes found while building sites, the design preferences a
// person shows, and each finished build; recalls the relevant lessons before the next build; turns
// repeated mistakes into pre-flight rules. Storage is local JSON Lines under ~/.arkononion (or the
// project's .arkononion with --store project, or ARKONONION_HOME). Secrets and personal paths are
// redacted before writing. Node >= 18, ESM, no dependencies. Run with --help.

import path from 'node:path';
import process from 'node:process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { isMainModule } from './lib/fsutil.mjs';
import {
  appendJsonl, fingerprint, newId, readJsonSafe, readJsonl, redact, redactDeep, removeCorrupt, resolveStoreDir, rewriteJsonl, storePaths, writeJson,
} from './lib/memory-store.mjs';

export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 64 });
export const CATEGORIES = Object.freeze(['functional', 'runtime', 'a11y', 'responsive', 'performance', 'security', 'design', 'content', 'asset', 'motion', 'seo', 'deps', 'process', 'tooling', 'other']);
export const SEVERITIES = Object.freeze(['low', 'medium', 'high', 'critical']);
export const DOMAINS = Object.freeze(['palette', 'typography', 'layout', 'motion', 'density', 'tone', 'components', 'imagery', 'process', 'stack', 'content', 'avoid', 'other']);
export const POLARITIES = Object.freeze(['like', 'dislike', 'require', 'avoid']);
const NEGATIVE = new Set(['dislike', 'avoid']);
const sevRank = (s) => Math.max(0, SEVERITIES.indexOf(s));
const nowDate = () => (process.env.ARKONONION_NOW ? new Date(process.env.ARKONONION_NOW) : new Date());
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
const clean = (s, n = 400) => redact(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);

export class UsageError extends Error {}

export function openStore(options = {}) {
  const dir = resolveStoreDir(options);
  return { dir, p: storePaths(dir) };
}

/** Words that carry meaning: four letters or more in Latin script, two or more in scripts that pack more into a character. */
const words = (s) => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 3 || (w.length > 1 && /[^\u0000-\u024f]/.test(w))));

/** rules.json, always in a usable shape. */
async function readRules(store) {
  const file = await readJsonSafe(store.p.rules, null);
  return { ...(file && typeof file === 'object' ? file : {}), version: 1, rules: Array.isArray(file?.rules) ? file.rules : [] };
}

/** A whole number from a command-line option, or the default when it was not given. */
function wholeNumber(name, value, fallback) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!String(value).trim() || !Number.isInteger(n) || n < 1) throw new UsageError(`--${name} must be a whole number above 0 (got "${value}")`);
  return n;
}

/** Risk tier 0-3 from 2, "2" or "T2"; null when it is missing or not a tier. */
function parseTier(value) {
  const m = String(value ?? '').trim().match(/^t?([0-3])$/i);
  return m ? Number(m[1]) : null;
}
function overlap(a, b) {
  const A = words(a); const B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

/** Record a mistake. The same mistake seen again raises its count instead of adding a row. */
export async function logMistake(store, input, now = nowDate()) {
  const category = CATEGORIES.includes(input.category) ? input.category : null;
  if (!category) throw new UsageError(`category must be one of: ${CATEGORIES.join(', ')}`);
  const summary = clean(input.summary, 240);
  if (!summary) throw new UsageError('summary is required');
  const severity = SEVERITIES.includes(input.severity) ? input.severity : 'medium';
  const fp = fingerprint(category, summary);
  const { entries } = await readJsonl(store.p.mistakes);
  const ts = now.toISOString();
  const found = entries.find((e) => e.fingerprint === fp);
  const fields = {
    symptom: clean(input.symptom), rootCause: clean(input.rootCause), fix: clean(input.fix), prevention: clean(input.prevention, 300),
  };
  if (found) {
    found.count += 1;
    found.lastSeen = ts;
    if (sevRank(severity) > sevRank(found.severity)) found.severity = severity;
    for (const k of Object.keys(fields)) if (fields[k] && !found[k]) found[k] = fields[k];
    if (fields.fix && found.status === 'open') found.status = 'fixed';
    if (input.taskType && !found.taskTypes.includes(input.taskType)) found.taskTypes.push(input.taskType);
    for (const s of list(input.stack)) if (!found.stack.includes(s)) found.stack.push(s);
    if (input.buildId && !found.builds.includes(input.buildId)) found.builds.push(input.buildId);
    await rewriteJsonl(store.p.mistakes, entries);
    return { entry: found, created: false };
  }
  const entry = {
    id: newId('mst', now), fingerprint: fp, category, severity, summary, ...fields,
    taskTypes: input.taskType ? [input.taskType] : [], stack: list(input.stack),
    source: ['build', 'visual-check', 'baseline-check', 'quality-report', 'review', 'user-feedback', 'test'].includes(input.source) ? input.source : 'build',
    builds: input.buildId ? [input.buildId] : [], count: 1, firstSeen: ts, lastSeen: ts, status: fields.fix ? 'fixed' : 'open',
  };
  await appendJsonl(store.p.mistakes, entry);
  return { entry, created: true };
}

/** Record a design or process preference. Opposite statements on the same subject supersede older ones. */
export async function logPreference(store, input, now = nowDate()) {
  const domain = DOMAINS.includes(input.domain) ? input.domain : null;
  if (!domain) throw new UsageError(`domain must be one of: ${DOMAINS.join(', ')}`);
  const polarity = POLARITIES.includes(input.polarity) ? input.polarity : 'like';
  const statement = clean(input.statement, 240);
  if (!statement) throw new UsageError('statement is required');
  const strength = input.strength === 'inferred' ? 'inferred' : 'explicit';
  const { entries } = await readJsonl(store.p.preferences);
  const ts = now.toISOString();
  const key = fingerprint(domain, statement);
  const same = entries.find((e) => e.key === key && e.polarity === polarity && e.status === 'active');
  if (same) {
    same.count += 1;
    same.lastSeen = ts;
    same.confidence = Math.min(0.98, +(same.confidence + (1 - same.confidence) * 0.3).toFixed(3));
    if (strength === 'explicit') same.strength = 'explicit';
    if (input.evidence) same.evidence = [...new Set([...same.evidence, clean(input.evidence, 200)])].slice(-5);
    await rewriteJsonl(store.p.preferences, entries);
    return { entry: same, created: false, superseded: [] };
  }
  const superseded = [];
  for (const e of entries) {
    if (e.status !== 'active' || e.domain !== domain) continue;
    const opposite = NEGATIVE.has(e.polarity) !== NEGATIVE.has(polarity);
    if (opposite && overlap(e.statement, statement) >= 0.6 && (strength === 'explicit' || e.strength === 'inferred')) {
      e.status = 'superseded';
      e.confidence = 0.1;
      superseded.push(e.id);
    }
  }
  const entry = {
    id: newId('pref', now), key, domain, polarity, statement, strength, confidence: strength === 'explicit' ? 0.85 : 0.5,
    taskType: input.taskType || null, scope: input.scope === 'project' ? 'project' : 'global',
    evidence: input.evidence ? [clean(input.evidence, 200)] : [], count: 1, firstSeen: ts, lastSeen: ts, status: 'active',
  };
  for (const e of entries) if (superseded.includes(e.id)) e.supersededBy = entry.id;
  entries.push(entry);
  await rewriteJsonl(store.p.preferences, entries);
  return { entry, created: true, superseded };
}

export async function logBuild(store, input, now = nowDate()) {
  const entry = redactDeep({
    id: newId('bld', now), ts: now.toISOString(), project: clean(input.project, 80) || 'unnamed', taskType: input.taskType || 'unknown',
    tier: parseTier(input.tier), stack: list(input.stack),
    outcome: ['shipped', 'partial', 'abandoned'].includes(input.outcome) ? input.outcome : 'partial',
    mistakes: Number(input.mistakes ?? 0) || 0, designRead: input.designRead || null, template: input.template || null, notes: clean(input.notes, 300),
  });
  await appendJsonl(store.p.builds, entry);
  return { entry };
}

/** Mark a mistake fixed, optionally with its fix and the check that prevents it. */
export async function resolveMistake(store, id, { fix, prevention } = {}) {
  const { entries } = await readJsonl(store.p.mistakes);
  const e = entries.find((x) => x.id === id);
  if (!e) throw new UsageError(`no mistake with id ${id}`);
  if (fix) e.fix = clean(fix);
  if (prevention) e.prevention = clean(prevention, 300);
  if (e.status === 'open') e.status = 'fixed';
  await rewriteJsonl(store.p.mistakes, entries);
  return e;
}

/**
 * Promote repeated or severe mistakes that have a prevention check into pre-flight rules. A mistake
 * seen `minCount` times without a prevention sentence is reported, never promoted.
 */
export async function promoteRules(store, { minCount = 3 } = {}, now = nowDate()) {
  const { entries } = await readJsonl(store.p.mistakes);
  const file = await readRules(store);
  const promoted = [];
  const needsPrevention = [];
  let rulesChanged = false;
  let mistakesChanged = false;
  for (const e of entries) {
    const id = `rule-${e.fingerprint}`;
    const rule = file.rules.find((r) => r.id === id);
    if (rule) { // already a rule: keep its count and severity current
      if (rule.seen !== e.count) { rule.seen = e.count; rulesChanged = true; }
      if (sevRank(e.severity) > sevRank(rule.severity)) { rule.severity = e.severity; rulesChanged = true; }
      if (e.status !== 'rule') { e.status = 'rule'; mistakesChanged = true; }
      continue;
    }
    if (e.status === 'rule' || e.ruleForgotten) continue; // a person deleted this rule; it does not come back by itself
    const qualifies = e.count >= minCount || (sevRank(e.severity) >= sevRank('high') && e.status === 'fixed');
    if (!qualifies) continue;
    if (!e.prevention) { needsPrevention.push(e.id); continue; }
    file.rules.push({ id, check: e.prevention, category: e.category, severity: e.severity, taskTypes: e.taskTypes, stack: e.stack, fromMistake: e.id, seen: e.count, promoted: now.toISOString() });
    e.status = 'rule';
    promoted.push(id);
    rulesChanged = true;
    mistakesChanged = true;
  }
  if (rulesChanged) await writeJson(store.p.rules, file);
  if (mistakesChanged) await rewriteJsonl(store.p.mistakes, entries);
  return { promoted, needsPrevention, total: file.rules.length };
}

const DAY = 86400000;
/** What to read before a build: rules, the most relevant mistakes, preferences, recent builds. */
export async function recall(store, { taskType, stack, limit = 8 } = {}, now = nowDate()) {
  const stackTokens = list(stack);
  const mistakes = (await readJsonl(store.p.mistakes)).entries;
  const prefs = (await readJsonl(store.p.preferences)).entries;
  const builds = (await readJsonl(store.p.builds)).entries;
  const rulesFile = await readRules(store);
  const isRule = new Set(rulesFile.rules.map((r) => r.id));
  const covered = (e) => e.status === 'rule' && isRule.has(`rule-${e.fingerprint}`); // hidden only while its rule exists
  const fits = (e) => (!taskType || !e.taskTypes?.length || e.taskTypes.includes(taskType)) && (!stackTokens.length || !e.stack?.length || e.stack.some((s) => stackTokens.includes(s)));
  const rules = rulesFile.rules.filter(fits).sort((a, b) => sevRank(b.severity) - sevRank(a.severity) || b.seen - a.seen).slice(0, 15);
  const scored = mistakes.filter((e) => !covered(e)).map((e) => {
    let score = e.count * 2 + sevRank(e.severity) * 1.5;
    if (taskType && e.taskTypes?.includes(taskType)) score += 3;
    if (e.stack?.some((s) => stackTokens.includes(s))) score += 2;
    if (now - new Date(e.lastSeen) < 30 * DAY) score += 1;
    return { e, score };
  }).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.e);
  const activePrefs = prefs.filter((p) => p.status === 'active' && p.confidence >= 0.4 && (!p.taskType || !taskType || p.taskType === taskType))
    .map((p) => ({ p, score: p.confidence * (now - new Date(p.lastSeen) < 90 * DAY ? 1 : 0.8) + (p.strength === 'explicit' ? 0.1 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 15).map((x) => x.p);
  return { rules, mistakes: scored, preferences: activePrefs, builds: builds.slice(-3).reverse(), totals: { rules: rulesFile.rules.length, mistakes: mistakes.filter((e) => !covered(e)).length, preferences: prefs.filter((p) => p.status === 'active').length, builds: builds.length } };
}

export function renderRecall(r, { taskType, dir } = {}) {
  const out = [`# Arkononion recall${taskType ? ` (task: ${taskType})` : ''}`, `store: ${dir}`, ''];
  if (!r.totals.mistakes && !r.totals.preferences && !r.totals.builds && !r.totals.rules) {
    out.push('No memory yet. Log mistakes, preferences and the build as you go; the next build will recall them.');
    return `${out.join('\n')}\n`;
  }
  out.push(`## Pre-flight rules (${r.rules.length} of ${r.totals.rules})`);
  out.push(...(r.rules.length ? r.rules.map((x) => `- [${x.category}/${x.severity}] ${x.check} (seen ${x.seen}x)`) : ['- none promoted yet']));
  out.push('', `## Mistakes to avoid (${r.mistakes.length} of ${r.totals.mistakes})`);
  out.push(...(r.mistakes.length ? r.mistakes.map((x) => `- [${x.category}/${x.severity}, ${x.count}x, ${x.status}] ${x.summary}${x.prevention ? ` -> ${x.prevention}` : x.fix ? ` (fixed by: ${x.fix})` : ''}`) : ['- none logged']));
  out.push('', `## What this person wants (${r.preferences.length} of ${r.totals.preferences})`);
  out.push(...(r.preferences.length ? r.preferences.map((x) => `- ${x.polarity.toUpperCase()} [${x.domain}] ${x.statement} (${x.strength}, confidence ${x.confidence})`) : ['- nothing recorded']));
  if (r.builds.length) { out.push('', '## Recent builds'); out.push(...r.builds.map((b) => `- ${b.ts.slice(0, 10)} ${b.project} (${b.taskType}, tier ${b.tier ?? '?'}): ${b.outcome}, ${b.mistakes} mistake(s)`)); }
  out.push('', 'Apply the rules and preferences while planning; a rule that conflicts with the person\'s current instruction loses to the instruction.');
  return `${out.join('\n')}\n`;
}

const catFromText = (t) => {
  const s = String(t).toLowerCase();
  if (/axe|aria|contrast|alt text|focus|keyboard|screen reader|label/.test(s)) return 'a11y';
  if (/overflow|viewport|clipped|reflow|breakpoint|horizontal scroll/.test(s)) return 'responsive';
  if (/broken image|asset|favicon|font file/.test(s)) return 'asset';
  if (/console|exception|request|runtime|500|404|failed to load/.test(s)) return 'runtime';
  if (/lcp|cls|inp|bundle|slow|large image|performance/.test(s)) return 'performance';
  if (/secret|cors|header|csp|auth|rls|injection|xss|token|key/.test(s)) return 'security';
  return 'functional';
};

/** Turn one of this skill's report files (or a plain findings array) into logged mistakes. */
export async function ingestReport(store, report, { taskType, stack, buildId } = {}, now = nowDate()) {
  const items = [];
  if (report?.tool === 'visual-check') {
    for (const v of report.viewports ?? []) {
      for (const m of v.critical ?? []) items.push({ category: catFromText(m), severity: 'high', summary: String(m), symptom: `viewport ${v.label}`, source: 'visual-check' });
      for (const m of v.warnings ?? []) items.push({ category: catFromText(m), severity: 'low', summary: String(m), symptom: `viewport ${v.label}`, source: 'visual-check' });
    }
  } else if (report?.tool === 'baseline-check') {
    for (const c of report.checks ?? []) {
      if (c.status !== 'fail' && c.status !== 'warn') continue;
      const cat = /lockfile|ci|docker|health|backup/i.test(`${c.id}`) ? 'process' : 'security';
      for (const f of c.findings ?? []) items.push({ category: cat, severity: f.level === 'fail' ? 'high' : 'medium', summary: `${c.title}: ${String(f.detail ?? '').slice(0, 140)}`, symptom: f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '', source: 'baseline-check' });
    }
  } else if (report?.gates && typeof report.gates === 'object') {
    const map = { B: 'functional', C: 'design', D: 'a11y', E: 'performance', F: 'responsive', G: 'asset', H: 'security', A: 'tooling' };
    for (const [letter, g] of Object.entries(report.gates)) {
      if (!['FAIL', 'BLOCKED'].includes(g.status)) continue;
      const fs = (g.findings ?? []).length ? g.findings : [{ summary: `Gate ${letter} ${g.name} ${g.status}${g.reason ? `: ${g.reason}` : ''}` }];
      for (const f of fs) items.push({ category: map[letter] ?? 'other', severity: f.severity === 'critical' ? 'critical' : g.status === 'FAIL' ? 'high' : 'medium', summary: String(f.summary ?? f.description ?? f.title ?? f).slice(0, 200), source: 'quality-report' });
    }
  } else if (Array.isArray(report)) {
    for (const f of report) if (f && f.summary) items.push({ category: CATEGORIES.includes(f.category) ? f.category : catFromText(f.summary), severity: f.severity, summary: f.summary, symptom: f.symptom, fix: f.fix, prevention: f.prevention, source: f.source });
  } else {
    throw new UsageError('unrecognised report: expected visual-check, baseline-check or quality-report JSON, or an array of {summary, category?, severity?}');
  }
  const logged = [];
  for (const it of items) logged.push((await logMistake(store, { ...it, taskType, stack, buildId }, now)).entry);
  return { read: items.length, logged: logged.length, newOnes: new Set(logged.map((e) => e.id)).size };
}

async function stats(store) {
  const m = (await readJsonl(store.p.mistakes)).entries;
  const byCat = {};
  for (const e of m) byCat[e.category] = (byCat[e.category] ?? 0) + e.count;
  const repeats = m.filter((e) => e.count > 1).sort((a, b) => b.count - a.count).slice(0, 5).map((e) => ({ id: e.id, count: e.count, summary: e.summary }));
  return { mistakes: m.length, occurrences: m.reduce((n, e) => n + e.count, 0), byCategory: byCat, topRepeats: repeats, openCount: m.filter((e) => e.status === 'open').length };
}

const HELP = `Usage: node scripts/learn.mjs <command> [options]

Commands:
  where                         print the store folder and what it holds
  recall                        what to read before a build (rules, mistakes, preferences, builds)
  log-mistake                   --category c --summary "..." [--severity s --symptom --cause --fix --prevention --source --build id]
  log-preference                --domain d --statement "..." [--polarity like|dislike|require|avoid --strength explicit|inferred --evidence "..."]
  log-build                     --project name --task type [--tier n --outcome shipped|partial|abandoned --mistakes n --design-read file --template id --notes "..."]
  ingest <report.json>          log findings from visual-check, baseline-check or a quality report
  resolve <mistake-id>          --fix "..." [--prevention "..."]
  promote-rules                 turn repeated or severe mistakes with a prevention sentence into rules [--min-count n]
  stats                         counts by category and the most repeated mistakes
  forget <id> | --all --yes     delete one entry or the whole store (your data, your call)

Common options: --store user|project (default user)  --project <dir>  --task <type>  --stack a,b  --json  --limit n
Categories: ${CATEGORIES.join(', ')}
Domains: ${DOMAINS.join(', ')}
Exit codes: 0 ok, 1 problem, 64 bad usage.`;

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv, allowPositionals: true,
      options: {
        store: { type: 'string' }, project: { type: 'string' }, task: { type: 'string' }, stack: { type: 'string' }, json: { type: 'boolean' }, limit: { type: 'string' },
        category: { type: 'string' }, summary: { type: 'string' }, severity: { type: 'string' }, symptom: { type: 'string' }, cause: { type: 'string' }, fix: { type: 'string' },
        prevention: { type: 'string' }, source: { type: 'string' }, build: { type: 'string' }, domain: { type: 'string' }, statement: { type: 'string' }, polarity: { type: 'string' },
        strength: { type: 'string' }, evidence: { type: 'string' }, scope: { type: 'string' }, tier: { type: 'string' }, outcome: { type: 'string' }, mistakes: { type: 'string' },
        'design-read': { type: 'string' }, template: { type: 'string' }, notes: { type: 'string' }, 'min-count': { type: 'string' }, all: { type: 'boolean' }, yes: { type: 'boolean' },
        name: { type: 'string' }, help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) { process.stderr.write(`${e.message}\n\n${HELP}\n`); return EXIT.USAGE; }
  const { values: v, positionals } = parsed;
  const [cmd, arg] = positionals;
  if (v.help || !cmd) { process.stdout.write(`${HELP}\n`); return cmd || v.help ? EXIT.OK : EXIT.USAGE; }
  const store = openStore({ scope: v.store ?? 'user', projectDir: v.project });
  const out = (obj, text) => process.stdout.write(v.json ? `${JSON.stringify(obj, null, 2)}\n` : text);
  try {
    if (cmd === 'where') {
      const s = await stats(store);
      const rec = await recall(store, {});
      out({ dir: store.dir, exists: existsSync(store.dir), ...rec.totals }, `${store.dir}${existsSync(store.dir) ? '' : '  (not created yet)'}\nrules ${rec.totals.rules}, mistakes ${s.mistakes} (${s.occurrences} occurrences), preferences ${rec.totals.preferences}, builds ${rec.totals.builds}\n`);
    } else if (cmd === 'recall') {
      const r = await recall(store, { taskType: v.task, stack: v.stack, limit: wholeNumber('limit', v.limit, 8) });
      out(r, renderRecall(r, { taskType: v.task, dir: store.dir }));
    } else if (cmd === 'log-mistake') {
      const r = await logMistake(store, { category: v.category, summary: v.summary, severity: v.severity, symptom: v.symptom, rootCause: v.cause, fix: v.fix, prevention: v.prevention, taskType: v.task, stack: v.stack, source: v.source, buildId: v.build });
      out(r, `${r.created ? 'logged' : `seen again (${r.entry.count}x)`}: ${r.entry.id} [${r.entry.category}/${r.entry.severity}] ${r.entry.summary}\n`);
    } else if (cmd === 'log-preference') {
      const r = await logPreference(store, { domain: v.domain, statement: v.statement, polarity: v.polarity, strength: v.strength, evidence: v.evidence, taskType: v.task, scope: v.scope });
      out(r, `${r.created ? 'logged' : 'reinforced'}: ${r.entry.id} ${r.entry.polarity} [${r.entry.domain}] ${r.entry.statement} (confidence ${r.entry.confidence})${r.superseded.length ? `; superseded ${r.superseded.join(', ')}` : ''}\n`);
    } else if (cmd === 'log-build') {
      if (v.tier !== undefined && parseTier(v.tier) === null) throw new UsageError(`--tier must be 0, 1, 2 or 3 (got "${v.tier}")`);
      const r = await logBuild(store, { project: v.project && !v.name ? path.basename(path.resolve(v.project)) : v.name, taskType: v.task, tier: v.tier, stack: v.stack, outcome: v.outcome, mistakes: v.mistakes, designRead: v['design-read'], template: v.template, notes: v.notes });
      out(r, `logged build ${r.entry.id}: ${r.entry.project} (${r.entry.taskType}) ${r.entry.outcome}\n`);
    } else if (cmd === 'ingest') {
      if (!arg) throw new UsageError('ingest needs a report file');
      const text = await readFile(path.resolve(arg), 'utf8').catch((e) => { throw new UsageError(`cannot read ${arg}: ${e.code ?? e.message}`); });
      const report = JSON.parse(text.replace(/^\uFEFF/, ''));
      const r = await ingestReport(store, report, { taskType: v.task, stack: v.stack, buildId: v.build });
      out(r, `read ${r.read} finding(s); recorded ${r.logged} (${r.newOnes} distinct)\n`);
    } else if (cmd === 'resolve') {
      const e = await resolveMistake(store, arg, { fix: v.fix, prevention: v.prevention });
      out(e, `resolved ${e.id}: ${e.status}\n`);
    } else if (cmd === 'promote-rules') {
      const r = await promoteRules(store, { minCount: wholeNumber('min-count', v['min-count'], 3) });
      out(r, `promoted ${r.promoted.length} rule(s); ${r.needsPrevention.length} repeated or severe mistake(s) still need a prevention sentence (use resolve --prevention); ${r.total} rule(s) total\n`);
    } else if (cmd === 'stats') {
      const s = await stats(store);
      out(s, `${s.mistakes} distinct mistakes, ${s.occurrences} occurrences, ${s.openCount} open\n${Object.entries(s.byCategory).map(([k, n]) => `  ${k}: ${n}`).join('\n')}\n${s.topRepeats.map((x) => `  repeat ${x.count}x ${x.summary}`).join('\n')}\n`);
    } else if (cmd === 'forget') {
      if (v.all) {
        if (!v.yes) throw new UsageError('forget --all deletes every memory file; add --yes to confirm');
        for (const f of [store.p.mistakes, store.p.preferences, store.p.builds]) await rewriteJsonl(f, []);
        await writeJson(store.p.rules, { version: 1, rules: [] });
        for (const f of [store.p.mistakes, store.p.preferences, store.p.builds, store.p.rules]) await removeCorrupt(f);
        out({ cleared: true }, 'memory cleared (templates and design reads were left alone)\n');
      } else {
        if (!arg) throw new UsageError('forget needs an id or --all --yes');
        let removed = 0;
        for (const f of [store.p.mistakes, store.p.preferences, store.p.builds]) {
          const { entries } = await readJsonl(f);
          const next = entries.filter((e) => e.id !== arg);
          if (next.length !== entries.length) { removed += entries.length - next.length; await rewriteJsonl(f, next); }
        }
        const rules = await readRules(store);
        const keep = rules.rules.filter((r) => r.id !== arg);
        if (keep.length !== rules.rules.length) {
          removed += 1;
          await writeJson(store.p.rules, { ...rules, rules: keep });
          // The mistake behind the rule goes back to the ordinary list and is not promoted again by itself.
          const { entries } = await readJsonl(store.p.mistakes);
          const source = entries.find((e) => `rule-${e.fingerprint}` === arg);
          if (source) { source.status = 'fixed'; source.ruleForgotten = true; await rewriteJsonl(store.p.mistakes, entries); }
        }
        out({ removed }, removed ? `removed ${removed} entry\n` : `no entry with id ${arg}\n`);
        return removed ? EXIT.OK : EXIT.FAIL;
      }
    } else { process.stderr.write(`unknown command: ${cmd}\n\n${HELP}\n`); return EXIT.USAGE; }
    return EXIT.OK;
  } catch (e) {
    if (e instanceof UsageError || e instanceof SyntaxError) { process.stderr.write(`${e.message}\n`); return EXIT.USAGE; }
    throw e;
  }
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
