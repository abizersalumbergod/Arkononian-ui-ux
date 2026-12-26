// promote: turn a finished site into learned templates. The whole source is copied into the user's
// store (templates/sites/<slug>/), every component file and every HTML section is harvested into the
// learned index (templates/index.json) so `template-library search --learned` finds it later.
// Files that fail the secret or risk scan are skipped and reported, never copied.
// Node >= 18, ESM, no dependencies.

import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scanSecrets } from './fsutil.mjs';
import { isBlocked, sha256, vetText, summarize } from './vet.mjs';
import { readJsonSafe, redact, slugify, storePaths, writeJson } from './memory-store.mjs';
import { extractAliasImports, extractDeps } from '../template-library.mjs';
import { collectProject } from '../design-read.mjs';

const COMPONENT_FILE = /\.(tsx|jsx|vue|svelte|astro)$/i;
const SKIP_NAME = /(^|\/)(\.env[^/]*|.*\.(pem|key|p12|pfx)|id_rsa[^/]*|secrets?\.[a-z]+)$/i;
const KINDS = [
  ['hero', /hero|banner/i], ['navigation', /nav|header|menu|sidebar|tabs/i], ['footer', /footer/i], ['pricing', /pric|plan/i],
  ['testimonial', /testimonial|review|quote/i], ['form', /form|input|search|field/i], ['card', /card|tile/i], ['button', /button|btn|cta/i],
  ['overlay', /modal|dialog|drawer|tooltip|popover/i], ['media', /carousel|slider|gallery|video|image/i], ['disclosure', /accordion|faq/i],
  ['feedback', /toast|alert|loader|skeleton|progress/i], ['data-display', /table|chart|stat|metric|badge|avatar/i], ['layout', /layout|section|container|grid|shell/i],
];
const kindOf = (s) => (KINDS.find(([, re]) => re.test(s)) ?? [])[0] ?? 'other';
const frameworkOf = (file, text) => (/\.vue$/i.test(file) ? 'vue' : /\.svelte$/i.test(file) ? 'svelte' : /\.astro$/i.test(file) ? 'astro' : /\bclassName\b/.test(text) ? (/tailwind|className=["'`{][^"'`}]*\b(?:flex|grid|px-|py-|bg-|text-)/.test(text) ? 'react+tailwind' : 'react') : 'html');

/** Pull top-level landmark blocks out of an HTML document; nested same-tag blocks are kept inside their parent. */
export function htmlBlocks(html) {
  const out = [];
  const re = /<(section|header|footer|nav|aside)\b([^>]*)>/gi;
  let m;
  let cursor = 0;
  while ((m = re.exec(html))) {
    if (m.index < cursor) continue;
    const tag = m[1].toLowerCase();
    let depth = 0;
    const scan = new RegExp(`<(/?)${tag}\\b`, 'gi');
    scan.lastIndex = m.index;
    let end = -1;
    let t;
    while ((t = scan.exec(html))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) { end = html.indexOf('>', t.index) + 1; break; }
    }
    if (end < 0) continue;
    cursor = end;
    const body = html.slice(m.index, end);
    const id = (m[2].match(/\bid\s*=\s*["']([^"']+)/) ?? [])[1] ?? '';
    const cls = (m[2].match(/\bclass\s*=\s*["']([^"']+)/) ?? [])[1] ?? '';
    const heading = (body.match(/<h[1-6]\b[^>]*>([\s\S]{1,120}?)<\/h[1-6]>/i) ?? [])[1]?.replace(/<[^>]+>/g, '').trim() ?? '';
    out.push({ tag, id, cls, heading, body });
  }
  return out;
}

/**
 * Plan (and with apply, write) a promotion. Returns what was copied, harvested and skipped.
 * `read` is an optional design-read object saved next to the site.
 */
export async function promoteProject({ projectDir, name, read = null, storeDir, apply = false, now = new Date() }) {
  const slug = slugify(name);
  if (!slug) throw new Error('a --name is required to promote a site');
  const p = storePaths(storeDir);
  const { files, skipped, truncated } = await collectProject(projectDir);
  const plan = { slug, copied: [], skipped: [], components: [], notes: [] };
  if (skipped) plan.notes.push(`${skipped} file(s) over the size cap were left out.`);
  if (truncated) plan.notes.push('The project has more files than the cap; the rest were left out.');

  const kept = [];
  for (const f of files) {
    if (SKIP_NAME.test(f.path)) { plan.skipped.push({ file: f.path, why: 'secret-bearing file name' }); continue; }
    const secrets = scanSecrets(f.text);
    if (secrets.length) { plan.skipped.push({ file: f.path, why: `secret pattern ${secrets[0].pattern} at line ${secrets[0].line}` }); continue; }
    const findings = vetText(f.text);
    if (isBlocked(findings)) { plan.skipped.push({ file: f.path, why: `risk scan: ${findings.filter((x) => x.level === 'high').map((x) => x.id).join(', ')}` }); continue; }
    kept.push({ ...f, findings });
  }
  plan.copied = kept.map((f) => f.path);

  const entries = [];
  const add = (entry, text, rel, role = 'component') => {
    const findings = vetText(text);
    entries.push({
      ...entry,
      id: `learned/${slug}/${entry.id}`,
      source: 'learned',
      learned: true,
      site: slug,
      framework: entry.framework,
      files: [{ path: `components/${slug}/${rel}`, sha256: sha256(text), bytes: Buffer.byteLength(text), role }],
      deps: extractDeps(text),
      aliasImports: extractAliasImports(text),
      license: 'user-owned',
      copyright: 'Created for this user; reuse freely in their own work',
      retrieved: now.toISOString().slice(0, 10),
      vet: summarize(findings),
      _text: text,
      _rel: rel,
    });
  };
  for (const f of kept) {
    if (COMPONENT_FILE.test(f.path) && !/\.(test|spec|stories)\./i.test(f.path) && !/(^|\/)(pages?|app|routes?)\/.*(layout|page|route)\.[a-z]+$/i.test(f.path)) {
      const base = path.basename(f.path).replace(/\.[^.]+$/, '');
      add({ id: f.path.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9/_-]+/g, '-'), name: base, title: base, category: kindOf(`${base} ${path.dirname(f.path)}`), tags: [kindOf(base), frameworkOf(f.path, f.text)].filter((t) => t !== 'other'), framework: frameworkOf(f.path, f.text), description: `Component from ${name}: ${f.path}` }, f.text, f.path);
    } else if (/\.html?$/i.test(f.path)) {
      htmlBlocks(f.text).forEach((b, i) => {
        const label = b.id || b.heading.slice(0, 40) || b.cls.split(/\s+/)[0] || b.tag;
        const base = slugify(`${b.tag}-${label}`) || `${b.tag}-${i + 1}`;
        add({ id: `${path.basename(f.path, path.extname(f.path))}-${i + 1}-${base}`, name: base, title: `${b.tag}: ${label}`, category: kindOf(`${b.tag} ${b.id} ${b.cls} ${b.heading}`), tags: [b.tag, kindOf(`${b.id} ${b.cls}`)].filter((t) => t && t !== 'other'), framework: 'html', description: `${b.tag} block${b.heading ? ` "${b.heading.slice(0, 60)}"` : ''} from ${name}` }, b.body, `${path.dirname(f.path) === '.' ? '' : `${path.dirname(f.path)}/`}${path.basename(f.path, path.extname(f.path))}.${i + 1}.${b.tag}.html`);
      });
    }
  }
  plan.components = entries.map((e) => ({ id: e.id, category: e.category, framework: e.framework, file: e.files[0].path }));

  if (!apply) return { ...plan, applied: false };

  const siteDir = path.join(p.sites, slug);
  await rm(siteDir, { recursive: true, force: true });
  for (const f of kept) {
    const dest = path.join(siteDir, 'source', f.path);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, f.text);
  }
  await rm(path.join(p.components, slug), { recursive: true, force: true }); // files of an earlier promotion that no longer exist in the site
  for (const e of entries) {
    const dest = path.join(p.components, slug, e._rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, e._text);
    delete e._text; delete e._rel;
  }
  const record = {
    slug, name: redact(name), promotedAt: now.toISOString(), files: kept.length, components: entries.length,
    designRead: read ? { fingerprint: read.fingerprint, summary: read.summary, palette: read.colors?.roles, fonts: (read.typography?.families ?? []).map((f) => f.name), sections: read.layout?.sectionOrder } : null,
  };
  await mkdir(siteDir, { recursive: true });
  await writeJson(path.join(siteDir, 'template.json'), record);
  if (read) await writeJson(path.join(siteDir, 'design-read.json'), read);

  const index = await readJsonSafe(p.templatesIndex, { version: 1, sites: [], components: [] });
  if (!index || typeof index !== 'object' || Array.isArray(index)) throw new Error(`${p.templatesIndex} is not a template index; move it away and promote again`);
  index.version = 1;
  index.components = [...(index.components ?? []).filter((c) => c.site !== slug), ...entries];
  index.sites = [...(index.sites ?? []).filter((s) => s.slug !== slug), record];
  await mkdir(path.dirname(p.templatesIndex), { recursive: true });
  await writeJson(p.templatesIndex, index);
  return { ...plan, applied: true, siteDir, indexFile: p.templatesIndex };
}
