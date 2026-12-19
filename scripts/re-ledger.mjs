#!/usr/bin/env node
// re-ledger: the evidence ledger for reverse-engineering and competitor research. Every claim is
// classed observed / derived / inferred / unknown and carries its evidence; every question is marked
// answered / partial / unresolved; the scope and search boundary are written down. `check` fails when
// the ledger claims more than its evidence supports. The method follows the evidence discipline of
// the MIT-licensed REA project (morluto/rea), applied here to public websites.
// Node >= 18, ESM, no dependencies. Run with --help.

import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { isMainModule } from './lib/fsutil.mjs';
import { redact, writeJson } from './lib/memory-store.mjs';

export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 64 });
export const CLASSES = Object.freeze(['observed', 'derived', 'inferred', 'unknown']);
export const CONFIDENCE = Object.freeze(['high', 'medium', 'low']);
export const AREAS = Object.freeze(['structure', 'content', 'interaction', 'motion', 'data', 'stack', 'design', 'performance', 'accessibility', 'other']);
export const STATUSES = Object.freeze(['answered', 'partial', 'unresolved']);
const DEFAULT_FILE = 'research/reverse-engineering/ledger.json';
export class UsageError extends Error {}

const clean = (s, n = 500) => redact(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);
const nextId = (prefix, list) => `${prefix}${list.reduce((m, x) => Math.max(m, Number(String(x.id).slice(prefix.length)) || 0), 0) + 1}`;

export async function loadLedger(file) {
  if (!existsSync(file)) throw new UsageError(`no ledger at ${file}; run init first`);
  return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
}

export function newLedger({ target, scope, boundary }) {
  if (!target) throw new UsageError('init needs --target');
  if (!scope) throw new UsageError('init needs --scope: who authorised this, which pages, what is off limits');
  return { schema: 'arkononion/re-ledger@1', target: clean(target, 300), scope: clean(scope, 600), boundary: clean(boundary ?? '', 600), createdAt: new Date().toISOString(), questions: [], claims: [] };
}

export function addClaim(ledger, input) {
  const cls = input.class;
  if (!CLASSES.includes(cls)) throw new UsageError(`class must be one of: ${CLASSES.join(', ')}`);
  const text = clean(input.claim);
  if (!text) throw new UsageError('claim text is required');
  const evidence = String(input.evidence ?? '').split(';').map((s) => clean(s, 300)).filter(Boolean);
  const confidence = input.confidence ?? (cls === 'observed' ? 'high' : cls === 'unknown' ? 'low' : 'medium');
  if (!CONFIDENCE.includes(confidence)) throw new UsageError(`confidence must be one of: ${CONFIDENCE.join(', ')}`);
  const area = AREAS.includes(input.area) ? input.area : 'other';
  const claim = { id: nextId('c', ledger.claims), class: cls, area, claim: text, evidence, confidence, question: input.question ?? null, at: new Date().toISOString() };
  ledger.claims.push(claim);
  return claim;
}

export function addQuestion(ledger, text) {
  const t = clean(text, 300);
  if (!t) throw new UsageError('question text is required');
  const q = { id: nextId('q', ledger.questions), text: t, status: 'unresolved', claims: [] };
  ledger.questions.push(q);
  return q;
}

export function resolveQuestion(ledger, id, status, claims = []) {
  const q = ledger.questions.find((x) => x.id === id);
  if (!q) throw new UsageError(`unknown question ${id}`);
  if (!STATUSES.includes(status)) throw new UsageError(`status must be one of: ${STATUSES.join(', ')}`);
  q.status = status;
  q.claims = claims;
  return q;
}

/** Rules that keep the ledger honest. Returns {problems, warnings, counts}. */
export function checkLedger(ledger) {
  const problems = [];
  const warnings = [];
  if (!ledger.scope) problems.push('no scope: write down what you were allowed to look at');
  if (!ledger.boundary) warnings.push('no search boundary: say what was not looked at (pages, states, devices)');
  const byId = new Map(ledger.claims.map((c) => [c.id, c]));
  for (const c of ledger.claims) {
    if ((c.class === 'observed' || c.class === 'derived') && !c.evidence.length) problems.push(`${c.id} is ${c.class} but has no evidence reference`);
    if (c.class === 'inferred' && c.confidence === 'high') problems.push(`${c.id} is inferred but marked high confidence; observe it or lower the confidence`);
    if (c.class === 'unknown' && c.confidence !== 'low') problems.push(`${c.id} is unknown but not low confidence`);
    if (c.class === 'observed' && /\b(probably|likely|seems|might|maybe|presumably)\b/i.test(c.claim)) warnings.push(`${c.id} is observed but its wording hedges; is it really observed?`);
    if (c.class === 'derived' && !/[;]|from|because|via|using/i.test(c.claim + c.evidence.join(' '))) warnings.push(`${c.id} is derived; name what it was derived from`);
  }
  for (const q of ledger.questions) {
    if (q.status === 'answered') {
      const solid = q.claims.map((id) => byId.get(id)).filter((c) => c && (c.class === 'observed' || c.class === 'derived'));
      if (!solid.length) problems.push(`${q.id} is answered but no observed or derived claim backs it`);
    }
    if (q.status === 'unresolved' && !ledger.claims.some((c) => c.class === 'unknown' && c.question === q.id)) warnings.push(`${q.id} is unresolved; record what is unknown and why`);
    for (const id of q.claims) if (!byId.has(id)) problems.push(`${q.id} points at missing claim ${id}`);
  }
  const counts = Object.fromEntries(CLASSES.map((k) => [k, ledger.claims.filter((c) => c.class === k).length]));
  if (!ledger.claims.length) warnings.push('the ledger has no claims yet');
  return { problems, warnings, counts, questions: Object.fromEntries(STATUSES.map((s) => [s, ledger.questions.filter((q) => q.status === s).length])) };
}

export function renderLedger(ledger) {
  const L = [`# Evidence ledger: ${ledger.target}`, '', `Scope: ${ledger.scope}`, `Search boundary: ${ledger.boundary || '(not written)'}`, ''];
  L.push('## Questions', ...ledger.questions.map((q) => `- ${q.id} [${q.status}] ${q.text}${q.claims.length ? ` (${q.claims.join(', ')})` : ''}`), '');
  for (const cls of CLASSES) {
    const items = ledger.claims.filter((c) => c.class === cls);
    if (!items.length) continue;
    L.push(`## ${cls[0].toUpperCase()}${cls.slice(1)}`, ...items.map((c) => `- ${c.id} [${c.area}, ${c.confidence}] ${c.claim}${c.evidence.length ? `\n  evidence: ${c.evidence.join(' | ')}` : ''}`), '');
  }
  return L.join('\n');
}

const HELP = `Usage: node scripts/re-ledger.mjs <command> [options]   (default ledger: ${DEFAULT_FILE})

Commands:
  init --target <url|name> --scope "<authorisation and limits>" [--boundary "<what was not examined>"]
  add --class observed|derived|inferred|unknown --claim "<text>" [--evidence "ref;ref"]
      [--area ${AREAS.join('|')}] [--confidence high|medium|low] [--question q1]
  ask --text "<question>"
  resolve --id q1 --status answered|partial|unresolved [--claims c1,c2]
  check        fail when the ledger claims more than its evidence supports
  show         print the ledger as Markdown

Options: --file <path>  --json  --help
Classes: observed = seen directly; derived = computed from observed facts; inferred = a reasoned guess;
unknown = could not be determined. Exit codes: 0 ok, 1 check failed, 64 bad usage.`;

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { file: { type: 'string' }, target: { type: 'string' }, scope: { type: 'string' }, boundary: { type: 'string' }, class: { type: 'string' }, claim: { type: 'string' }, evidence: { type: 'string' }, area: { type: 'string' }, confidence: { type: 'string' }, question: { type: 'string' }, text: { type: 'string' }, id: { type: 'string' }, status: { type: 'string' }, claims: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  } catch (e) { process.stderr.write(`${e.message}\n\n${HELP}\n`); return EXIT.USAGE; }
  const { values: v, positionals: [cmd] } = parsed;
  if (v.help || !cmd) { process.stdout.write(`${HELP}\n`); return cmd || v.help ? EXIT.OK : EXIT.USAGE; }
  const file = path.resolve(v.file ?? DEFAULT_FILE);
  try {
    if (cmd === 'init') {
      if (existsSync(file)) throw new UsageError(`${file} already exists; pass another --file`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeJson(file, newLedger(v));
      process.stdout.write(`ledger created: ${file}\n`);
      return EXIT.OK;
    }
    const ledger = await loadLedger(file);
    if (cmd === 'add') { const c = addClaim(ledger, v); await writeJson(file, ledger); process.stdout.write(`${c.id} ${c.class} (${c.confidence})\n`); return EXIT.OK; }
    if (cmd === 'ask') { const q = addQuestion(ledger, v.text); await writeJson(file, ledger); process.stdout.write(`${q.id} ${q.text}\n`); return EXIT.OK; }
    if (cmd === 'resolve') { const q = resolveQuestion(ledger, v.id, v.status, (v.claims ?? '').split(',').map((s) => s.trim()).filter(Boolean)); await writeJson(file, ledger); process.stdout.write(`${q.id} ${q.status}\n`); return EXIT.OK; }
    if (cmd === 'show') { process.stdout.write(v.json ? `${JSON.stringify(ledger, null, 2)}\n` : renderLedger(ledger)); return EXIT.OK; }
    if (cmd === 'check') {
      const r = checkLedger(ledger);
      process.stdout.write(v.json ? `${JSON.stringify(r, null, 2)}\n` : `claims: ${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ')}; questions: ${Object.entries(r.questions).map(([k, n]) => `${k} ${n}`).join(', ')}\n${r.problems.map((p) => `PROBLEM ${p}`).join('\n')}${r.problems.length ? '\n' : ''}${r.warnings.map((w) => `warning ${w}`).join('\n')}${r.warnings.length ? '\n' : ''}${r.problems.length ? 'ledger check failed\n' : 'ledger check passed\n'}`);
      return r.problems.length ? EXIT.FAIL : EXIT.OK;
    }
    throw new UsageError(`unknown command: ${cmd}`);
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return e instanceof UsageError ? EXIT.USAGE : EXIT.FAIL;
  }
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
