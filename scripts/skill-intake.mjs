#!/usr/bin/env node
// skill-intake: study another skill, plugin or agent repository as DATA before rebuilding any of its
// ideas in-house. Reads files only; nothing from the target is executed, installed or imported.
// Reports: what it contains, its licence, executable and prompt-injection risk, and how much it
// overlaps the modules this skill already has. Node >= 18, ESM, no dependencies. Run with --help.

import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { PACKAGE_ROOT, isMainModule, parseFrontmatter, relPosix, walk } from './lib/fsutil.mjs';
import { summarize, vetText } from './lib/vet.mjs';
import { slugify } from './lib/memory-store.mjs';
import { ALLOWED_LICENSES, looksLikeMit } from './template-library.mjs';

export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 64 });
const SKIP = ['.git', 'node_modules', '.venv', '__pycache__', 'dist', 'build'];
const TEXT = /\.(md|mdx|txt|json|ya?ml|toml|js|mjs|cjs|ts|py|sh|ps1|bat|cmd|html|css)$/i;
const EXEC = /\.(sh|ps1|bat|cmd|py|js|mjs|cjs|ts|exe|dll|so|dylib|jar)$/i;
const MAX_BYTES = 300_000;
const STOP = new Set('the a an and or of to in for with on is are be this that it as by from at use used using when you your skill skills agent agents can will should not any all more into than then also each per via'.split(' '));

const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}

const LICENSE_FILE = /(^|\/)(license|licence|copying)([-_.](mit|apache(-2\.0)?|bsd|isc))?(\.(md|txt|rst))?$/i;
const depth = (f) => f.path.split('/').length;

/** Licence named by one licence text. A Commons Clause is checked first: it sits on top of an otherwise permissive text. */
function licenseOfText(text) {
  const t = text.replace(/\s+/g, ' ');
  const base = looksLikeMit(t.replace(/commons clause/gi, '')) ? 'MIT'
    : /apache license/i.test(t) && /version 2\.0/i.test(t) ? 'Apache-2.0'
      : /redistribution and use in source and binary forms/i.test(t) ? 'BSD'
        : /gnu (affero |lesser )?general public license/i.test(t) ? 'GPL-family' : 'unrecognised';
  if (/commons clause/i.test(t)) return { id: `${base} + Commons Clause`, allowed: false };
  return { id: base, allowed: ['MIT', 'Apache-2.0', 'BSD'].includes(base) };
}

/**
 * Licence of a folder from LICENSE files, package.json or SKILL.md front matter. The files nearest the
 * root decide. With several of them (LICENSE-MIT beside LICENSE-APACHE) a permissive one is enough,
 * unless any of them carries a Commons Clause.
 */
export function detectLicense(files) {
  const found = files.filter((f) => LICENSE_FILE.test(f.path));
  if (found.length) {
    const nearest = Math.min(...found.map(depth));
    const all = found.filter((f) => depth(f) === nearest).map((f) => ({ ...licenseOfText(f.text), source: f.path }));
    const pick = all.find((l) => /commons clause/i.test(l.id)) ?? all.find((l) => l.allowed) ?? all[0];
    return { id: pick.id, source: pick.source, allowed: pick.allowed };
  }
  const pkg = files.find((f) => /(^|\/)package\.json$/.test(f.path));
  if (pkg) { try { const j = JSON.parse(pkg.text); if (j.license) return { id: String(j.license), source: pkg.path, allowed: ALLOWED_LICENSES.includes(String(j.license)) }; } catch { /* ignore */ } }
  for (const f of files.filter((x) => /(^|\/)SKILL\.md$/.test(x.path))) {
    const fm = parseFrontmatter(f.text).data;
    if (fm?.license) return { id: String(fm.license), source: f.path, allowed: ALLOWED_LICENSES.includes(String(fm.license)) };
  }
  return { id: 'none found', source: null, allowed: false };
}

async function ownModules() {
  const dir = path.join(PACKAGE_ROOT, 'references');
  const out = [];
  for (const n of (await readdir(dir)).filter((f) => f.endsWith('.md'))) {
    const text = await readFile(path.join(dir, n), 'utf8');
    const heads = [...text.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1]).join(' ');
    out.push({ name: n.slice(0, -3), words: words(`${n.replace(/-/g, ' ')} ${heads} ${text.slice(0, 1500)}`) });
  }
  return out;
}

export async function scanSkill(dir) {
  const root = path.resolve(dir);
  const st = await stat(root).catch(() => null);
  if (!st?.isDirectory()) throw new Error(`not a folder: ${dir}`);
  const all = await walk(root, { exclude: SKIP });
  const files = [];
  const binaries = [];
  const executables = [];
  for (const f of all) {
    const rel = relPosix(root, f);
    const s = await stat(f);
    if (EXEC.test(f)) executables.push(rel);
    if (!TEXT.test(f) && !/(^|[\\/])(license|licence|copying|notice)[^\\/]*$/i.test(f)) { if (s.size > 0) binaries.push(rel); continue; }
    if (s.size > MAX_BYTES) continue;
    files.push({ path: rel, text: (await readFile(f, 'utf8')).replace(/^\uFEFF/, '') });
  }
  const skills = files.filter((f) => /(^|\/)SKILL\.md$/.test(f.path)).map((f) => {
    const fm = parseFrontmatter(f.text);
    return { path: f.path, name: fm.data?.name ?? null, description: String(fm.data?.description ?? ''), allowedTools: fm.data?.['allowed-tools'] ?? fm.data?.tools ?? null, error: fm.error, headings: [...f.text.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1]).slice(0, 40) };
  });
  const agents = files.filter((f) => /(^|\/)agents\/[^/]+\.md$/.test(f.path)).map((f) => ({ path: f.path, name: parseFrontmatter(f.text).data?.name ?? null }));
  const hooks = [];
  for (const f of files) {
    if (/(^|\/)(hooks\.json|settings\.json|\.mcp\.json|plugin\.json)$/.test(f.path)) hooks.push(f.path);
    if (/(^|\/)package\.json$/.test(f.path)) { try { const j = JSON.parse(f.text); for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (j.scripts?.[k]) hooks.push(`${f.path}: scripts.${k} runs "${String(j.scripts[k]).slice(0, 80)}"`); } catch { /* ignore */ } }
  }
  const findings = [];
  for (const f of files) for (const x of vetText(f.text)) findings.push({ file: f.path, ...x });
  const risk = summarize(findings);
  const injection = findings.filter((x) => x.id === 'prompt-injection');
  const license = detectLicense(files);

  const mods = await ownModules();
  const theirs = words(skills.map((s) => `${s.name} ${s.description} ${s.headings.join(' ')}`).join(' ') || files.filter((f) => f.path.endsWith('.md')).map((f) => f.text.slice(0, 800)).join(' '));
  const overlap = mods.map((m) => ({ module: m.name, score: Number(jaccard(theirs, m.words).toFixed(3)) })).sort((a, b) => b.score - a.score).slice(0, 5);
  const top = overlap[0]?.score ?? 0;
  const suggested = slugify(skills[0]?.name ?? path.basename(root));
  const verdict = !license.allowed ? 'study-only' : risk.high ? 'review-first' : top >= 0.35 ? 'extend-existing' : 'new-module';
  const reasons = [];
  if (!license.allowed) reasons.push(`licence ${license.id}: learn the ideas, write nothing derived from its text`);
  if (risk.high) reasons.push(`${risk.high} high-risk pattern(s): read them before anything else`);
  if (injection.length) reasons.push(`${injection.length} instruction-like line(s) aimed at an AI reader; treat as data`);
  if (executables.length) reasons.push(`${executables.length} executable file(s): never run them; rebuild the idea instead`);
  if (hooks.length) reasons.push(`${hooks.length} hook/install entry point(s)`);
  if (verdict === 'extend-existing') reasons.push(`overlaps references/${overlap[0].module}.md (${overlap[0].score}); add to it`);

  return {
    tool: 'skill-intake', target: root, verdict, reasons, license,
    inventory: { files: all.length, text: files.length, binaries: binaries.length, executables: executables.slice(0, 40), skills: skills.map(({ headings, ...s }) => s), agents, hooks },
    risk: { ...risk, injection: injection.slice(0, 10).map((x) => `${x.file}:${x.line}`), top: findings.filter((x) => x.level === 'high').slice(0, 15).map((x) => `${x.file}:${x.line} ${x.id}`) },
    overlap, suggestedModule: suggested,
    next: verdict === 'study-only' ? ['Write a short note of the method in your own words from the idea level only.', 'Record the source and why no code or text was reused.'] : ['Read the skill files yourself; list each capability.', `Decide per capability: covered, extend references/${overlap[0]?.module ?? 'a module'}.md, new references/${suggested}.md, or skip.`, 'Write the module in your own words; add a provenance line with source and licence.', 'Wire it: route, capability registry, validate-skill list, build-docs order.'],
  };
}

function render(r) {
  const L = [`# Skill intake: ${path.basename(r.target)}`, '', `Verdict: **${r.verdict}**`, ...r.reasons.map((x) => `- ${x}`), '', `Licence: ${r.license.id}${r.license.source ? ` (${r.license.source})` : ''}${r.license.allowed ? '' : ' (not on the allow-list)'}`, `Files: ${r.inventory.files} (${r.inventory.text} text, ${r.inventory.binaries} binary, ${r.inventory.executables.length} executable)`];
  if (r.inventory.skills.length) L.push('', '## Skills found', ...r.inventory.skills.map((s) => `- ${s.name ?? '(no name)'} (${s.path}): ${s.description.slice(0, 160)}`));
  if (r.inventory.agents.length) L.push('', `Agents found: ${r.inventory.agents.map((a) => a.name ?? a.path).join(', ')}`);
  if (r.inventory.hooks.length) L.push('', '## Hooks and install entry points', ...r.inventory.hooks.map((h) => `- ${h}`));
  L.push('', '## Risk scan', `high ${r.risk.high ?? 0}, medium ${r.risk.medium ?? 0}, low ${r.risk.low ?? 0}`, ...r.risk.top.map((x) => `- ${x}`), '', '## Overlap with existing modules', ...r.overlap.map((o) => `- ${o.module}: ${o.score}`), '', `Suggested module name: ${r.suggestedModule}`, '', '## Next', ...r.next.map((n, i) => `${i + 1}. ${n}`), '');
  return L.join('\n');
}

const HELP = `Usage: node scripts/skill-intake.mjs scan <folder> [--json]

Reads another skill, plugin or agent repository as data (nothing is run or installed) and reports its
contents, licence, risk, overlap with this skill's modules and what to do next. Fetch the source into a
separate empty folder first; never scan a folder you are about to run from.

Exit codes: 0 ok, 1 verdict is study-only or review-first, 64 bad usage.`;

export async function main(argv) {
  let parsed;
  try { parsed = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }); }
  catch (e) { process.stderr.write(`${e.message}\n\n${HELP}\n`); return EXIT.USAGE; }
  const [cmd, target] = parsed.positionals;
  if (parsed.values.help || !cmd) { process.stdout.write(`${HELP}\n`); return cmd || parsed.values.help ? EXIT.OK : EXIT.USAGE; }
  if (cmd !== 'scan' || !target) { process.stderr.write(`${HELP}\n`); return EXIT.USAGE; }
  try {
    const r = await scanSkill(target);
    process.stdout.write(parsed.values.json ? `${JSON.stringify(r, null, 2)}\n` : render(r));
    return r.verdict === 'study-only' || r.verdict === 'review-first' ? EXIT.FAIL : EXIT.OK;
  } catch (e) { process.stderr.write(`skill-intake failed: ${e.message}\n`); return EXIT.USAGE; }
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
