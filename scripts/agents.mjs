#!/usr/bin/env node
// agents: the company of specialist agents that ships with this skill. List them, plan a build as
// waves with file ownership, install them where Claude Code can use them, and check the roster.
// Node >= 18, ESM, no dependencies. Run with --help.

import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { PACKAGE_ROOT, isMainModule, parseFrontmatter } from './lib/fsutil.mjs';

export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 64 });
const AGENTS_DIR = path.join(PACKAGE_ROOT, 'agents');
const MODELS = new Set(['haiku', 'sonnet', 'opus', 'inherit']);
const TOOLS = new Set(['Read', 'Write', 'Edit', 'Bash', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);

/** Agents that every site or app build uses. */
const CORE = ['project-orchestrator', 'learning-curator', 'template-librarian', 'design-director', 'token-engineer', 'component-builder', 'integrator', 'visual-qa-tester', 'accessibility-auditor', 'performance-auditor', 'security-reviewer', 'quality-gatekeeper', 'design-reader'];
/** Extra agents a need pulls in, and the words in a task that signal the need. */
export const NEEDS = {
  research: { agents: ['reverse-engineer'], words: /reverse.?engineer|rebuild (this|that|the) (site|page)|clone|how (does|did) .* (work|build)|replicate/i },
  competitors: { agents: ['competitor-analyst'], words: /\bcompetitors?\b|market research|\bbenchmark|compare (with|against)|\balternatives\b/i },
  intake: { agents: ['skill-intake-analyst'], words: /absorb|internalize|learn from (this|that) skill|copy (this|that|other) skill|skill repo/i },
  copy: { agents: ['copywriter'], words: /\b(?:micro|web|ad )?copy\b|copywrit|\bheadlines?\b|\bcontent\b|\bwording\b|\blanding\b|\bmarketing\b/i },
  seo: { agents: ['seo-specialist'], words: /\bseo\b|\bsearch (?:engines?|results?|rankings?|console|traffic)\b|\brank(?:s|ed|ing|ings)?\b|\bsitemap|discoverab/i },
  conversion: { agents: ['conversion-analyst'], words: /\bconver(?:t|ts|ting|sions?)\b|\bsign-?ups?\b|\bcheckout\b|\bpricing\b|\bfunnels?\b|\bleads\b|\blead (?:gen|capture|form|magnet)/i },
  motion: { agents: ['motion-engineer'], words: /\bmotion\b|\banimat|\btransitions?\b|scroll effect|\bparallax\b|\bgsap\b/i },
  '3d': { agents: ['three-d-engineer'], words: /\b3d\b|three\.?js|webgl|shader|r3f/i },
  video: { agents: ['video-producer'], words: /\bvideos?\b|\bhyperframes\b|\breels?\b|\btrailers?\b|demo film/i },
  assets: { agents: ['asset-producer'], words: /\bimages?\b|\bimagery\b|\billustrations?\b|\bicon set|\bassets?\b|\bphoto(?:s|graphy|graphs?)?\b|\baudio\b|\bmusic\b/i },
  backend: { agents: ['backend-api-engineer'], words: /\bapis?\b|\bback-?end\b|\bservers?\b|\bauth(?:entication|orization|orisation)?\b|\blog-?in\b|\bsign-?in\b|\bform submi|\bwebhooks?\b|\bpayments?\b/i },
  database: { agents: ['database-engineer'], words: /\bdatabases?\b|\bpostgres|\bsupabase\b|\bschemas?\b|\bmigrations?\b|\bstore data\b|\buser accounts?\b/i },
  release: { agents: ['devops-release-engineer'], words: /\bdeploy|\breleas(?:e|es|ing)\b|\blaunch|\bgo(?:ing)? live\b|\bproduction\b|\bci\b|\bhosting\b/i },
};

export async function loadAgents(dir = AGENTS_DIR) {
  const out = [];
  for (const f of (await readdir(dir)).filter((n) => n.endsWith('.md')).sort()) {
    const text = await readFile(path.join(dir, f), 'utf8');
    const fm = parseFrontmatter(text);
    out.push({ file: f, text, fm: fm.data ?? {}, error: fm.error });
  }
  return out;
}

async function loadMap() {
  return JSON.parse((await readFile(path.join(PACKAGE_ROOT, 'routing', 'agent-map.json'), 'utf8')).replace(/^\uFEFF/, ''));
}

/** Two glob-ish ownership patterns collide when one's fixed prefix contains the other's. */
function prefix(p) { return p.replace(/[*?{[].*$/, '').replace(/\/$/, ''); }
export function ownershipConflicts(agents) {
  const found = [];
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      for (const a of agents[i].owns) {
        for (const b of agents[j].owns) {
          const pa = prefix(a); const pb = prefix(b);
          if (pa && pb && (pa === pb || pa.startsWith(`${pb}/`) || pb.startsWith(`${pa}/`) || (pa.startsWith(pb) && !a.includes('/')))) found.push({ a: agents[i].name, b: agents[j].name, paths: [a, b] });
        }
      }
    }
  }
  return found;
}

/** Choose agents for a task and lay them out as waves. */
export async function planBuild({ task = '', needs = [], route = '' } = {}) {
  const map = await loadMap();
  const by = new Map(map.agents.map((a) => [a.name, a]));
  const chosen = new Set(CORE);
  const reasons = {};
  for (const [need, spec] of Object.entries(NEEDS)) {
    const hit = needs.includes(need) || NEEDS[need].words.test(`${task} ${route}`);
    if (hit) for (const n of spec.agents) { chosen.add(n); reasons[n] = needs.includes(need) ? `asked for: ${need}` : `task mentions ${need}`; }
  }
  const waves = map.waves.map((w) => ({ ...w, agents: [] }));
  for (const name of chosen) {
    const a = by.get(name);
    if (!a) continue;
    for (const w of a.waves) waves.find((x) => x.id === w)?.agents.push({ name, owns: a.owns, modules: a.modules, writes: a.writes, why: reasons[name] ?? 'core' });
  }
  const conflicts = [];
  for (const w of waves) {
    const writers = w.agents.filter((a) => a.writes && a.owns.length).map((a) => ({ name: a.name, owns: a.owns }));
    for (const c of ownershipConflicts(writers)) conflicts.push({ wave: w.id, ...c });
  }
  return { task, chosen: [...chosen], waves: waves.filter((w) => w.agents.length), conflicts, parallelNote: 'Agents in the same wave run at the same time; start the next wave only after every report is read.' };
}

export async function checkRoster() {
  const problems = [];
  const agents = await loadAgents();
  const map = await loadMap();
  const names = new Set();
  const modules = new Set((await readdir(path.join(PACKAGE_ROOT, 'references'))).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3)));
  for (const a of agents) {
    const where = `agents/${a.file}`;
    if (a.error) { problems.push(`${where}: front matter error: ${a.error}`); continue; }
    const { name, description, tools, model } = a.fm;
    if (!name) problems.push(`${where}: missing name`);
    else if (name !== a.file.slice(0, -3)) problems.push(`${where}: name "${name}" does not match the file name`);
    if (names.has(name)) problems.push(`${where}: duplicate name ${name}`);
    names.add(name);
    if (!description || String(description).length < 60) problems.push(`${where}: description is missing or too short to route on`);
    if (!MODELS.has(String(model))) problems.push(`${where}: model must be one of ${[...MODELS].join(', ')}`);
    const tl = String(tools ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!tl.length) problems.push(`${where}: no tools listed`);
    for (const t of tl) if (!TOOLS.has(t)) problems.push(`${where}: unknown tool ${t}`);
    if (!/## Boundaries/.test(a.text)) problems.push(`${where}: no Boundaries section`);
  }
  for (const m of map.agents) {
    if (!names.has(m.name)) problems.push(`routing/agent-map.json: ${m.name} has no agent file`);
    for (const mod of m.modules) if (!modules.has(mod)) problems.push(`routing/agent-map.json: ${m.name} reads missing module references/${mod}.md`);
  }
  for (const n of names) if (!map.agents.some((m) => m.name === n)) problems.push(`agents/${n}.md is not in routing/agent-map.json`);
  for (const core of CORE) if (!names.has(core)) problems.push(`core agent missing: ${core}`);
  return { agents: agents.length, problems };
}

export async function installAgents({ to, apply = false, force = false, only } = {}) {
  const agents = (await loadAgents()).filter((a) => !only || only.includes(a.fm.name));
  const actions = [];
  for (const a of agents) {
    const dest = path.join(to, a.file);
    const exists = existsSync(dest);
    const same = exists && (await readFile(dest, 'utf8')) === a.text;
    actions.push({ name: a.fm.name, dest, state: same ? 'same' : exists ? (force ? 'overwrite' : 'exists-different') : 'new', src: path.join(AGENTS_DIR, a.file) });
  }
  if (apply) {
    await mkdir(to, { recursive: true });
    for (const a of actions) if (a.state === 'new' || a.state === 'overwrite') await copyFile(a.src, a.dest);
  }
  return actions;
}

const HELP = `Usage: node scripts/agents.mjs <command> [options]

Commands:
  list                         the roster by wave
  plan --task "<request>"      choose agents and lay out waves with file ownership
        [--needs a,b]          force needs: ${Object.keys(NEEDS).join(', ')}
  install [--to <dir>]         copy the agents to <project>/.claude/agents (dry run unless --apply)
        [--user]               target ~/.claude/agents instead (changes your user setup: only with your approval)
        [--force] [--only a,b]
  check                        validate agents/ against routing/agent-map.json and the references

Options: --json  --help
Exit codes: 0 ok, 1 problems found, 64 bad usage.`;

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { task: { type: 'string' }, needs: { type: 'string' }, route: { type: 'string' }, to: { type: 'string' }, user: { type: 'boolean' }, apply: { type: 'boolean' }, force: { type: 'boolean' }, only: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  } catch (e) { process.stderr.write(`${e.message}\n\n${HELP}\n`); return EXIT.USAGE; }
  const { values: v, positionals: [cmd] } = parsed;
  if (v.help || !cmd) { process.stdout.write(`${HELP}\n`); return cmd || v.help ? EXIT.OK : EXIT.USAGE; }
  const names = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const say = (obj, text) => process.stdout.write(v.json ? `${JSON.stringify(obj, null, 2)}\n` : text);

  if (cmd === 'list') {
    const map = await loadMap();
    const text = map.waves.map((w) => `wave ${w.id} ${w.name}: ${w.purpose}\n${map.agents.filter((a) => a.waves.includes(w.id)).map((a) => `  ${a.name.padEnd(26)} ${a.model.padEnd(7)} ${a.writes ? 'writes' : 'read-only'}  owns ${a.owns.join(', ') || '(nothing)'}`).join('\n')}`).join('\n\n');
    say(map, `${text}\n\n${map.agents.length} agents\n`);
    return EXIT.OK;
  }
  if (cmd === 'plan') {
    if (!v.task) { process.stderr.write('plan needs --task "<request>"\n'); return EXIT.USAGE; }
    const needs = names(v.needs);
    const unknown = needs.filter((n) => !Object.hasOwn(NEEDS, n));
    if (unknown.length) { process.stderr.write(`unknown need: ${unknown.join(', ')}; use ${Object.keys(NEEDS).join(', ')}\n`); return EXIT.USAGE; }
    const plan = await planBuild({ task: v.task, needs, route: v.route });
    const text = `${plan.waves.map((w) => `wave ${w.id} ${w.name} (parallel)\n${w.agents.map((a) => `  ${a.name.padEnd(26)} ${a.why.padEnd(28)} owns ${a.owns.join(', ') || '(read-only)'}`).join('\n')}`).join('\n\n')}\n\n${plan.conflicts.length ? `OWNERSHIP CONFLICTS\n${plan.conflicts.map((c) => `  wave ${c.wave}: ${c.a} and ${c.b} overlap on ${c.paths.join(' / ')}`).join('\n')}\n` : 'no ownership conflicts inside any wave\n'}${plan.parallelNote}\n`;
    say(plan, text);
    return plan.conflicts.length ? EXIT.FAIL : EXIT.OK;
  }
  if (cmd === 'install') {
    const to = v.user ? path.join(os.homedir(), '.claude', 'agents') : path.resolve(v.to ?? path.join(process.cwd(), '.claude', 'agents'));
    const only = v.only === undefined ? undefined : names(v.only);
    const roster = new Set((await loadAgents()).map((a) => a.fm.name));
    const unknown = (only ?? []).filter((n) => !roster.has(n));
    if (unknown.length || only?.length === 0) { process.stderr.write(unknown.length ? `unknown agent: ${unknown.join(', ')} (see: agents.mjs list)\n` : '--only needs one or more agent names\n'); return EXIT.USAGE; }
    const acts = await installAgents({ to, apply: v.apply, force: v.force, only });
    say(acts, `${acts.map((a) => `${a.state === 'new' || a.state === 'overwrite' ? (v.apply ? 'installed' : 'would install') : a.state === 'same' ? 'unchanged' : 'kept (differs; use --force)'}  ${a.dest}`).join('\n')}\n${v.apply ? '' : 'dry run: add --apply to write\n'}${v.user ? 'target is your user folder; it applies to every project.\n' : ''}`);
    return EXIT.OK;
  }
  if (cmd === 'check') {
    const r = await checkRoster();
    say(r, r.problems.length ? `${r.problems.length} problem(s)\n${r.problems.map((p) => `  - ${p}`).join('\n')}\n` : `ok: ${r.agents} agents, roster and references consistent\n`);
    return r.problems.length ? EXIT.FAIL : EXIT.OK;
  }
  process.stderr.write(`unknown command: ${cmd}\n\n${HELP}\n`);
  return EXIT.USAGE;
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
