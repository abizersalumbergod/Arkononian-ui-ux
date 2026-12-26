#!/usr/bin/env node
// template-library: search, inspect, copy, refresh and verify the component and motion library that
// ships in templates/library (free components under permissive licences, pinned to commits, vetted
// and indexed), plus the templates this skill has learned into the user's memory store.
// Node >= 18, ESM, no dependencies. Run with --help.

import { cp, mkdir, readFile, readdir, stat, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { PACKAGE_ROOT, isMainModule } from './lib/fsutil.mjs';
import { isBlocked, sha256Text, summarize, vetText } from './lib/vet.mjs';
import { learnedIndexPath, resolveStoreDir } from './lib/memory-store.mjs';

export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 64, NETWORK: 69 });
export const LIBRARY_DIR = path.join(PACKAGE_ROOT, 'templates', 'library');
export const ALLOWED_LICENSES = Object.freeze(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'CC0-1.0', 'Unlicense']);
const TEXT_EXT = new Set(['.tsx', '.ts', '.jsx', '.js', '.mjs', '.css', '.html', '.json', '.md', '.svelte', '.vue']);

const toPosix = (p) => p.split(path.sep).join('/');
const readJson = async (file) => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

/** Package names imported by a source file (relative and alias imports ignored). */
export function extractDeps(text) {
  const set = new Set();
  for (const m of String(text).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('@/') || spec.startsWith('~/') || spec.startsWith('node:') || spec.startsWith('#')) continue;
    const parts = spec.split('/');
    set.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
  return [...set].filter((d) => d !== 'react' && d !== 'react-dom').sort();
}

/** Project-alias imports (`@/...`) a component expects to find in the host project. */
export function extractAliasImports(text) {
  const set = new Set();
  for (const m of String(text).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](@\/[^'"]+)['"]/g)) set.add(m[1]);
  return [...set].sort();
}

/** First "Copyright ..." line of a licence text. */
export function parseCopyright(licenseText) {
  const m = String(licenseText).match(/^\s*Copyright\b.*$/im);
  return m ? m[0].trim() : '';
}

/** True when a licence text is the plain MIT licence (the only one this library vendors today). MIT with a Commons Clause is not. */
export function looksLikeMit(licenseText) {
  const t = String(licenseText).replace(/\s+/g, ' ');
  return !/commons clause/i.test(t) && /permission is hereby granted, free of charge/i.test(t) && /the above copyright notice and this permission notice shall be included/i.test(t);
}

export async function loadSources() {
  return readJson(path.join(LIBRARY_DIR, 'sources.json'));
}

export async function loadIndex() {
  const file = path.join(LIBRARY_DIR, 'index.json');
  if (!existsSync(file)) return { version: 1, sources: [], components: [] };
  return readJson(file);
}

/** Learned templates (promoted from earlier builds) from the memory store; empty when none. */
export async function loadLearned(options = {}) {
  const file = learnedIndexPath(resolveStoreDir(options));
  if (!existsSync(file)) return [];
  try {
    const j = await readJson(file);
    return (j.components ?? []).map((c) => ({ ...c, source: c.source ?? 'learned', learned: true }));
  } catch {
    return [];
  }
}

/**
 * Rank components for a query. Every query word must match somewhere; ranking weighs the name, then
 * tags, category, framework and description.
 */
export function searchComponents(components, query, filters = {}) {
  const words = String(query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const run = (requireAll) => {
    const scored = [];
    for (const c of components) {
      if (filters.category && c.category !== filters.category) continue;
      if (filters.framework && !String(c.framework).includes(filters.framework)) continue;
      if (filters.source && c.source !== filters.source) continue;
      if (filters.tag && !(c.tags ?? []).includes(filters.tag)) continue;
      let score = 0;
      let missed = 0;
      for (const w of words) {
        let s = 0;
        if (String(c.id).toLowerCase().includes(w) || String(c.title ?? '').toLowerCase().includes(w)) s += 5;
        if ((c.tags ?? []).some((t) => t.toLowerCase().includes(w))) s += 3;
        if (String(c.category).toLowerCase().includes(w)) s += 2;
        if (String(c.framework).toLowerCase().includes(w)) s += 1;
        if (String(c.description ?? '').toLowerCase().includes(w)) s += 1;
        if (s === 0) missed++;
        score += s;
      }
      if (requireAll ? missed === 0 : score > 0) scored.push({ c, score: words.length ? score : 1 });
    }
    return scored.sort((a, b) => b.score - a.score || String(a.c.id).localeCompare(String(b.c.id))).map((x) => x.c);
  };
  const all = run(true);
  return all.length || words.length < 2 ? all : run(false);
}

async function fetchText(url, { token } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'arkononion-template-library', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

/** Keep only the non-code parts of a Magic UI registry item (dependencies, keyframes, variables). */
function trimRegistryMeta(meta) {
  const keep = {};
  for (const k of ['dependencies', 'registryDependencies', 'tailwind', 'cssVars', 'css']) if (meta[k] !== undefined) keep[k] = meta[k];
  return keep;
}

/**
 * Download every pinned file listed in sources.json into templates/library and rebuild index.json.
 * Dry run by default: nothing is written without apply:true. Network: raw.githubusercontent.com.
 */
export async function syncLibrary({ only, apply = false, log = () => {}, token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN } = {}) {
  const spec = await loadSources();
  const sources = spec.sources.filter((s) => !only || s.id === only);
  if (!sources.length) throw new Error(`no source matches "${only}"`);
  const problems = [];
  const written = [];
  const components = [];
  const prevIndex = await loadIndex();
  for (const src of sources) {
    if (!ALLOWED_LICENSES.includes(src.license)) { problems.push(`${src.id}: licence ${src.license} is not on the allow list`); continue; }
    if (!/^[0-9a-f]{40}$/.test(src.ref ?? '')) { problems.push(`${src.id}: ref must be a full commit SHA`); continue; }
    const raw = (p) => `https://raw.githubusercontent.com/${src.repo}/${src.ref}/${p}`;
    const licenseText = await fetchText(raw(src.licensePath ?? 'LICENSE'), { token });
    if (src.license === 'MIT' && !looksLikeMit(licenseText)) { problems.push(`${src.id}: LICENSE text is not the MIT licence`); continue; }
    const base = path.join(LIBRARY_DIR, 'components', src.id);
    const copyright = parseCopyright(licenseText);
    log(`${src.id}: ${src.items.length} item(s) at ${src.ref.slice(0, 7)}`);
    const results = await mapLimit(src.items, 6, async (item) => {
      const files = [];
      const text = await fetchText(raw(item.path), { token });
      const ext = path.extname(item.path);
      const outName = item.out ?? path.basename(item.path);
      files.push({ rel: outName, body: text, role: 'component' });
      if (item.meta) {
        try {
          const m = trimRegistryMeta(JSON.parse(await fetchText(raw(item.meta), { token })));
          if (Object.keys(m).length) files.push({ rel: outName.replace(/\.[^.]+$/, '') + '.meta.json', body: `${JSON.stringify(m, null, 2)}\n`, role: 'meta' });
          item._registryDeps = m.registryDependencies ?? [];
          item._metaDeps = m.dependencies ?? [];
        } catch (e) {
          return { item, error: `meta: ${e.message}` };
        }
      }
      const vet = files.filter((f) => f.role === 'component').flatMap((f) => vetText(f.body, { allow: Object.keys(item.allow ?? {}) }));
      return { item, files, ext, vet, text };
    });
    for (const r of results) {
      if (r.error) { problems.push(`${src.id}/${r.item.id}: ${r.error}`); continue; }
      const { item, files, vet, text } = r;
      if (isBlocked(vet)) { problems.push(`${src.id}/${item.id}: blocked by vet (${vet.filter((f) => !f.allowed && f.level !== 'low').map((f) => f.id).join(', ')})`); continue; }
      const entryFiles = files.map((f) => ({
        path: toPosix(path.posix.join('components', src.id, f.rel)),
        sha256: sha256Text(f.body),
        bytes: Buffer.byteLength(f.body),
        role: f.role,
      }));
      const deps = [...new Set([...extractDeps(text), ...(item._metaDeps ?? [])])].filter((d) => d !== 'react' && d !== 'react-dom').sort();
      components.push({
        id: `${src.id}/${item.id}`,
        source: src.id,
        name: item.id,
        title: item.title ?? item.id.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        category: item.category,
        tags: [...new Set(item.tags ?? [])].sort(),
        framework: item.framework ?? src.framework,
        description: item.description ?? '',
        files: entryFiles,
        deps,
        registryDeps: item._registryDeps ?? [],
        aliasImports: extractAliasImports(text),
        support: item.support ?? src.support ?? [],
        license: src.license,
        copyright,
        sourceUrl: `https://github.com/${src.repo}/blob/${src.ref}/${item.path}`,
        retrieved: src.retrieved,
        vet: { ...summarize(vet), allow: item.allow ?? {} },
      });
      if (apply) {
        for (const f of files) {
          const dest = path.join(base, f.rel);
          await mkdir(path.dirname(dest), { recursive: true });
          await writeFile(dest, f.body);
          written.push(toPosix(path.relative(LIBRARY_DIR, dest)));
        }
      }
    }
    for (const sup of src.supportFiles ?? []) {
      const body = await fetchText(raw(sup.path), { token });
      if (isBlocked(vetText(body, { allow: Object.keys(sup.allow ?? {}) }))) { problems.push(`${src.id}: support file ${sup.path} blocked by vet`); continue; }
      if (apply) {
        const dest = path.join(base, 'support', sup.out ?? path.basename(sup.path));
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, body);
        written.push(toPosix(path.relative(LIBRARY_DIR, dest)));
      }
    }
    if (apply) {
      await mkdir(base, { recursive: true });
      await writeFile(path.join(base, 'LICENSE'), licenseText);
    }
  }
  // Components of sources that were not part of this run are kept as they are.
  const kept = (prevIndex.components ?? []).filter((c) => only && c.source !== only);
  const merged = [...kept, ...components].sort((a, b) => a.id.localeCompare(b.id));
  const index = {
    version: 1,
    note: 'Generated by scripts/template-library.mjs sync. Do not edit by hand; edit sources.json and run sync --apply.',
    sources: spec.sources.map((s) => ({ id: s.id, repo: s.repo, ref: s.ref, license: s.license, retrieved: s.retrieved })),
    components: merged,
  };
  if (apply && !problems.length) await writeFile(path.join(LIBRARY_DIR, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return { problems, written, count: components.length, index };
}

/** Offline integrity check of the shipped library. */
export async function verifyLibrary() {
  const problems = [];
  const index = await loadIndex();
  const spec = await loadSources();
  const ids = new Set();
  for (const c of index.components) {
    if (ids.has(c.id)) problems.push(`duplicate id ${c.id}`);
    ids.add(c.id);
    if (!ALLOWED_LICENSES.includes(c.license)) problems.push(`${c.id}: licence ${c.license} not allowed`);
    if (!existsSync(path.join(LIBRARY_DIR, 'components', c.source, 'LICENSE'))) problems.push(`${c.id}: licence file missing for source ${c.source}`);
    if (!c.sourceUrl || !c.copyright) problems.push(`${c.id}: provenance incomplete`);
    for (const f of c.files) {
      const file = path.join(LIBRARY_DIR, f.path);
      if (!existsSync(file)) { problems.push(`${c.id}: missing file ${f.path}`); continue; }
      const body = await readFile(file);
      if (sha256Text(body) !== f.sha256) problems.push(`${c.id}: hash mismatch for ${f.path}`);
      if (f.role === 'component') {
        const vet = vetText(body.toString('utf8'), { allow: Object.keys(c.vet?.allow ?? {}) });
        if (isBlocked(vet)) problems.push(`${c.id}: ${f.path} has unaccepted risk findings (${vet.filter((x) => !x.allowed && x.level !== 'low').map((x) => x.id).join(', ')})`);
      }
    }
  }
  for (const s of spec.sources) {
    for (const item of s.items) if (!ids.has(`${s.id}/${item.id}`)) problems.push(`sources.json item ${s.id}/${item.id} is not in index.json (run sync --apply)`);
  }
  return { problems, components: index.components.length, sources: index.sources.length };
}

/** Copy a library component into a project and optionally record its notice. */
export async function useComponent(entry, destDir, { apply = false, noticesFile, base = LIBRARY_DIR } = {}) {
  const actions = [];
  for (const f of entry.files.filter((x) => x.role === 'component')) {
    const from = path.join(base, f.path);
    const to = path.join(destDir, path.basename(f.path));
    actions.push({ from, to, exists: existsSync(to) });
  }
  const blocked = actions.filter((a) => a.exists);
  if (apply && !blocked.length) {
    for (const a of actions) {
      await mkdir(path.dirname(a.to), { recursive: true });
      await cp(a.from, a.to);
    }
    if (noticesFile && !entry.learned) {
      const line = `- ${entry.title} (${entry.id}): ${entry.sourceUrl.split('/blob/')[0]} @ ${entry.sourceUrl.split('/blob/')[1]?.split('/')[0]?.slice(0, 7)}, ${entry.license}, ${entry.copyright}\n`;
      const header = existsSync(noticesFile) ? '' : '# Third-party notices\n\nComponents copied from open-source libraries. Each licence requires keeping its copyright notice and permission text; the full texts are in the source repositories.\n\n';
      await mkdir(path.dirname(noticesFile), { recursive: true });
      await appendFile(noticesFile, header + line);
    }
  }
  return { actions, blocked, installHint: entry.deps.length ? `npm install ${entry.deps.join(' ')}` : null };
}

const HELP = `Usage: node scripts/template-library.mjs <command> [options]

Commands:
  list                         counts by source and category
  search <words...>            find components (all words must match)
  show <id>                    metadata for one component (--code prints its source)
  use <id...> --to <dir>       copy components into a project (dry run unless --apply); learned ids work too
  promote --project <dir> --name <n>   save a finished site as a learned template and harvest every
                               component into your store (dry run unless --apply; --design-read <json>)
  verify                       offline integrity check: hashes, licences, risk scan, index
  vet <file-or-dir>            run the risk scan on any file or folder
  sync                         re-download every pinned file (network; dry run unless --apply)
  sources                      list library sources and reference-only sites

Options:
  --category <c>  --framework <f>  --source <s>  --tag <t>  --limit <n>  --json
  --learned       also search templates learned from earlier builds (memory store)
  --to <dir>      destination for use         --notices <file>  append a third-party notice entry
  --apply         write changes               --only <source>   limit sync to one source
  --code          print source with show      --help

Exit codes: 0 ok, 1 problems found, 64 bad usage, 69 network error.`;

function printRows(rows) {
  for (const c of rows) process.stdout.write(`${c.id.padEnd(46)} ${String(c.category).padEnd(12)} ${String(c.framework).padEnd(20)} ${c.description ? c.description.slice(0, 70) : c.title}\n`);
}

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        category: { type: 'string' }, framework: { type: 'string' }, source: { type: 'string' }, tag: { type: 'string' },
        limit: { type: 'string' }, json: { type: 'boolean' }, learned: { type: 'boolean' }, to: { type: 'string' },
        notices: { type: 'string' }, apply: { type: 'boolean' }, only: { type: 'string' }, code: { type: 'boolean' },
        store: { type: 'string' }, project: { type: 'string' }, name: { type: 'string' }, 'design-read': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${HELP}\n`);
    return EXIT.USAGE;
  }
  const { values, positionals } = parsed;
  const [cmd, ...rest] = positionals;
  if (values.help || !cmd) { process.stdout.write(`${HELP}\n`); return cmd || values.help ? EXIT.OK : EXIT.USAGE; }
  const storeOpts = { scope: values.store ?? 'user', projectDir: values.project };
  const out = (obj, text) => process.stdout.write(values.json ? `${JSON.stringify(obj, null, 2)}\n` : text);

  if (cmd === 'list') {
    const idx = await loadIndex();
    const by = {};
    for (const c of idx.components) { by[c.source] ??= {}; by[c.source][c.category] = (by[c.source][c.category] ?? 0) + 1; }
    out({ sources: by, total: idx.components.length }, `${idx.components.length} components\n${Object.entries(by).map(([s, cats]) => `  ${s}: ${Object.entries(cats).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('\n')}\n`);
    return EXIT.OK;
  }
  if (cmd === 'search') {
    const idx = await loadIndex();
    const pool = [...idx.components, ...(values.learned ? await loadLearned(storeOpts) : [])];
    const limit = Number(values.limit ?? 12);
    if (!Number.isInteger(limit) || limit < 1) { process.stderr.write(`--limit must be a whole number above 0 (got "${values.limit}")\n`); return EXIT.USAGE; }
    const rows = searchComponents(pool, rest.join(' '), values).slice(0, limit);
    out(rows, rows.length ? '' : 'no match\n');
    if (!values.json) printRows(rows);
    return EXIT.OK;
  }
  if (cmd === 'show') {
    const idx = await loadIndex();
    const pool = [...idx.components, ...(await loadLearned(storeOpts))];
    const c = pool.find((x) => x.id === rest[0]);
    if (!c) { process.stderr.write(`unknown component: ${rest[0] ?? '(none)'}\n`); return EXIT.USAGE; }
    out(c, `${JSON.stringify(c, null, 2)}\n`);
    if (values.code && !values.json) {
      const f = c.files.find((x) => x.role === 'component');
      const base = c.learned ? path.dirname(learnedIndexPath(resolveStoreDir(storeOpts))) : LIBRARY_DIR;
      const body = await readFile(path.join(base, f.path), 'utf8');
      process.stdout.write(`\n--- ${f.path} ---\n${body.slice(0, 20000)}\n`);
    }
    return EXIT.OK;
  }
  if (cmd === 'use') {
    if (!values.to || !rest.length) { process.stderr.write('use needs one or more ids and --to <dir>\n'); return EXIT.USAGE; }
    const idx = await loadIndex();
    const learned = await loadLearned(storeOpts);
    let bad = 0;
    for (const id of rest) {
      const c = idx.components.find((x) => x.id === id) ?? learned.find((x) => x.id === id);
      if (!c) { process.stderr.write(`unknown component: ${id}\n`); bad++; continue; }
      const base = c.learned ? path.dirname(learnedIndexPath(resolveStoreDir(storeOpts))) : LIBRARY_DIR;
      const r = await useComponent(c, path.resolve(values.to), { apply: values.apply, base, noticesFile: values.notices ? path.resolve(values.notices) : undefined });
      for (const a of r.actions) process.stdout.write(`${values.apply && !r.blocked.length ? 'copied' : 'would copy'} ${a.from} -> ${a.to}${a.exists ? '  (EXISTS: nothing was written; choose another folder)' : ''}\n`);
      if (r.installHint) process.stdout.write(`  dependencies: ${r.installHint}\n`);
      if (c.support?.length) process.stdout.write(`  also needs: ${c.support.map((s) => `templates/library/${s}`).join(', ')}\n`);
      const others = (c.aliasImports ?? []).filter((a) => a !== '@/lib/utils');
      if (others.length) process.stdout.write(`  imports project modules you must provide or adapt: ${others.join(', ')}\n`);
      process.stdout.write(c.learned ? `  learned template from your earlier site "${c.site}"\n` : `  licence: ${c.license}, ${c.copyright}; keep the notice (use --notices <file> to record it)\n`);
      if (r.blocked.length) bad++;
    }
    if (!values.apply) process.stdout.write('dry run: add --apply to copy\n');
    return bad ? EXIT.FAIL : EXIT.OK;
  }
  if (cmd === 'promote') {
    if (!values.project || !values.name) { process.stderr.write('promote needs --project <dir> and --name <name>\n'); return EXIT.USAGE; }
    const { promoteProject } = await import('./lib/promote.mjs');
    let read = null;
    if (values['design-read']) { try { read = await readJson(path.resolve(values['design-read'])); } catch (e) { process.stderr.write(`cannot read --design-read: ${e.message}\n`); return EXIT.USAGE; } }
    let r;
    try { r = await promoteProject({ projectDir: values.project, name: values.name, read, storeDir: resolveStoreDir(storeOpts), apply: Boolean(values.apply) }); }
    catch (e) { process.stderr.write(`promote failed: ${e.message}\n`); return EXIT.USAGE; }
    out(r, `${r.applied ? 'promoted' : 'would promote'} "${r.slug}": ${r.copied.length} file(s), ${r.components.length} component(s)\n${r.skipped.map((s) => `  skipped ${s.file}: ${s.why}`).join('\n')}${r.skipped.length ? '\n' : ''}${r.notes.map((n) => `  note: ${n}`).join('\n')}${r.notes.length ? '\n' : ''}${r.applied ? `  site: ${r.siteDir}\n  index: ${r.indexFile}\n` : 'dry run: add --apply to write to your store\n'}`);
    return EXIT.OK;
  }
  if (cmd === 'verify') {
    const r = await verifyLibrary();
    out(r, r.problems.length ? `${r.problems.length} problem(s)\n${r.problems.map((p) => `  - ${p}`).join('\n')}\n` : `ok: ${r.components} components from ${r.sources} sources verified\n`);
    return r.problems.length ? EXIT.FAIL : EXIT.OK;
  }
  if (cmd === 'vet') {
    const target = rest[0] ? path.resolve(rest[0]) : null;
    const st = target ? await stat(target).catch(() => null) : null;
    if (!st) { process.stderr.write('vet needs an existing file or folder\n'); return EXIT.USAGE; }
    const files = [];
    const walkDir = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git') continue; const p = path.join(d, e.name); if (e.isDirectory()) await walkDir(p); else if (TEXT_EXT.has(path.extname(e.name))) files.push(p); } };
    if (st.isDirectory()) await walkDir(target); else files.push(target);
    const results = [];
    for (const f of files) results.push({ file: f, findings: vetText(await readFile(f, 'utf8')) });
    const flagged = results.filter((r) => r.findings.length);
    out(results, flagged.length ? flagged.map((r) => `${r.file}\n${r.findings.map((x) => `  ${x.level.padEnd(6)} line ${x.line} ${x.id}: ${x.why}`).join('\n')}`).join('\n') + '\n' : `ok: ${files.length} file(s), no findings\n`);
    return results.some((r) => isBlocked(r.findings)) ? EXIT.FAIL : EXIT.OK;
  }
  if (cmd === 'sources') {
    const spec = await loadSources();
    const rows = [...spec.sources.map((s) => ({ id: s.id, repo: s.repo, license: s.license, vendored: true, items: s.items.length })), ...(spec.reference ?? []).map((r) => ({ id: r.id, repo: r.url, license: r.license, vendored: false, why: r.why }))];
    out(rows, rows.map((r) => `${r.vendored ? 'vendored ' : 'reference'} ${String(r.id).padEnd(18)} ${String(r.license).padEnd(22)} ${r.vendored ? `${r.items} items` : r.why}`).join('\n') + '\n');
    return EXIT.OK;
  }
  if (cmd === 'sync') {
    if (values.only && !(await loadSources()).sources.some((s) => s.id === values.only)) { process.stderr.write(`unknown source: ${values.only}\n`); return EXIT.USAGE; }
    try {
      const r = await syncLibrary({ only: values.only, apply: values.apply, log: (m) => process.stderr.write(`${m}\n`) });
      process.stdout.write(`${values.apply ? 'wrote' : 'would write'} ${r.count} component(s)${values.apply ? `, ${r.written.length} file(s)` : ' (dry run: add --apply)'}\n`);
      if (r.problems.length) process.stdout.write(`${r.problems.length} problem(s):\n${r.problems.map((p) => `  - ${p}`).join('\n')}\n`);
      return r.problems.length ? EXIT.FAIL : EXIT.OK;
    } catch (e) {
      process.stderr.write(`sync failed: ${e.message}\n`);
      return EXIT.NETWORK;
    }
  }
  process.stderr.write(`unknown command: ${cmd}\n\n${HELP}\n`);
  return EXIT.USAGE;
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
