#!/usr/bin/env node
// design-read: read the design of a website, whether it is one this skill just built (--project),
// a single file (--html) or somebody else's public page (--url, polite and robots-aware). Produces
// design-read.json and design-read.md: palette, type, spacing, motion, sections, components,
// accessibility and performance signals. With --browser a real Chromium pass adds measured colours,
// fonts, sizes, resources and screenshots. With --save the read goes into the learning store.
// Node >= 18, ESM; Playwright is optional (resolved like visual-check). Run with --help.

import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainModule, walk, relPosix } from './lib/fsutil.mjs';
import { analyzeDesign, hexToRgb, renderDesignRead } from './lib/design-analyze.mjs';
import { openStore } from './learn.mjs';
import { slugify, writeJson } from './lib/memory-store.mjs';
import { resolvePlaywright } from './visual-check.mjs';

export const EXIT = Object.freeze({ OK: 0, ERROR: 2, ROBOTS: 3, USAGE: 64 });
const UA = 'arkononion-design-read/1 (single-page design analysis; honours robots.txt)';
const SKIP_DIRS = ['node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.astro', '.turbo', '.vercel', '.cache', 'coverage', 'dist', 'build', 'out', '.arkononion', '__pycache__'];
const READ_EXT = /\.(css|scss|sass|less|pcss|html?|tsx|jsx|ts|js|mjs|vue|svelte|astro|mdx|php|liquid|njk|hbs)$/i;
const MAX_FILE_BYTES = 400_000;

export class UsageError extends Error {}

/** True when robots.txt text allows `urlPath` for our agent (longest matching rule wins). */
export function robotsAllows(robotsText, urlPath, agent = 'arkononion-design-read') {
  const groups = []; let cur = null;
  for (const raw of String(robotsText ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue; // blank lines, comments and unknown text do not end a group (RFC 9309)
    const k = m[1].toLowerCase();
    if (k === 'user-agent') { if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); } if (m[2].trim()) cur.agents.push(m[2].trim().toLowerCase()); }
    else if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', path: m[2].trim() });
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const star = groups.filter((g) => g.agents.includes('*'));
  const rules = (specific.length ? specific : star).flatMap((g) => g.rules).filter((r) => r.path !== '');
  let best = null;
  for (const r of rules) {
    const re = new RegExp(`^${r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
    if (re.test(urlPath) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

export async function collectProject(dir, { maxFiles = 1500 } = {}) {
  const root = path.resolve(dir);
  const st = await stat(root).catch(() => null);
  if (!st?.isDirectory()) throw new UsageError(`not a folder: ${dir}`);
  const all = (await walk(root, { exclude: SKIP_DIRS })).filter((f) => READ_EXT.test(f) || /(^|[\\/])package\.json$/.test(f));
  const files = [];
  let skipped = 0;
  for (const f of all.slice(0, maxFiles)) {
    const s = await stat(f);
    if (s.size > MAX_FILE_BYTES) { skipped++; continue; }
    files.push({ path: relPosix(root, f), text: (await readFile(f, 'utf8')).replace(/^\uFEFF/, '') });
  }
  return { files, skipped, truncated: all.length > maxFiles };
}

const PLATFORMS = [['next', /\/_next\/|__NEXT_DATA__/], ['nuxt', /__NUXT__|\/_nuxt\//], ['wordpress', /wp-content|wp-includes/], ['shopify', /cdn\.shopify\.com|Shopify\.theme/], ['webflow', /webflow\.com|data-wf-page/], ['framer', /framerusercontent|framer\.com\/m\//], ['squarespace', /squarespace/i], ['wix', /wixstatic|wixsite/], ['astro', /astro-island|\/_astro\//], ['gatsby', /___gatsby/], ['angular', /ng-version/], ['react', /data-reactroot|__reactFiber|react-dom/], ['vue', /data-v-[0-9a-f]{6}|__vue__/], ['svelte', /svelte-[a-z0-9]{5,}/]];

async function fetchLimited(url, { timeout = 15000, max = 2_500_000, redirect = 'follow' } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,text/css,*/*;q=0.8' }, redirect, signal: AbortSignal.timeout(timeout) });
  const buf = Buffer.from(await res.arrayBuffer());
  return { res, text: buf.subarray(0, max).toString('utf8'), truncated: buf.length > max };
}

const MAX_REDIRECTS = 5;

/**
 * Fetch one public page and its same-origin stylesheets, honouring robots.txt. Scripts are not fetched.
 * Redirects are followed one at a time so that robots.txt is asked before every page request, on every host.
 */
export async function fetchSite(url) {
  let u;
  try { u = new URL(url); } catch { throw new UsageError(`not a valid URL: ${url}`); }
  if (!/^https?:$/.test(u.protocol)) throw new UsageError('only http and https URLs can be read');
  if (u.username || u.password) throw new UsageError('URLs with credentials are not accepted');
  const robotsByOrigin = new Map();
  // A missing robots.txt (4xx) allows reading; a server error means "not now" (RFC 9309 section 2.3.1).
  const robotsFor = async (origin) => {
    if (!robotsByOrigin.has(origin)) {
      const r = await fetchLimited(`${origin}/robots.txt`, { max: 500_000 }).catch((e) => { throw new Error(`cannot reach ${origin}: ${e.cause?.code ?? e.message}`); });
      robotsByOrigin.set(origin, r.res.ok ? r.text : r.res.status >= 500 ? null : '');
    }
    return robotsByOrigin.get(origin);
  };
  let main;
  for (let hop = 0; ; hop++) {
    const rules = await robotsFor(u.origin);
    if (rules === null) return { blocked: 'robots-unavailable', origin: u.origin };
    if (!robotsAllows(rules, u.pathname + u.search)) return { blocked: 'robots', origin: u.origin };
    main = await fetchLimited(u.href, { redirect: 'manual' });
    const next = [301, 302, 303, 307, 308].includes(main.res.status) ? main.res.headers.get('location') : null;
    if (!next) break;
    if (hop >= MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects from ${url}`);
    const to = new URL(next, u.href);
    if (!/^https?:$/.test(to.protocol)) throw new Error(`redirect to an unsupported address: ${to.protocol}`);
    to.username = ''; to.password = '';
    u = to;
  }
  const robots = await robotsFor(u.origin);
  if (!main.res.ok) throw new Error(`HTTP ${main.res.status} for ${u.href}`);
  const html = main.text;
  const files = [{ path: 'index.html', text: html }];
  const hrefs = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /rel\s*=\s*["']?stylesheet/i.test(t)).map((t) => (t.match(/href\s*=\s*["']([^"']+)/i) ?? [])[1]).filter(Boolean);
  const sheets = [];
  for (const h of [...new Set(hrefs)].slice(0, 8)) {
    let su; try { su = new URL(h, u.href); } catch { continue; }
    const googleFonts = su.hostname === 'fonts.googleapis.com';
    if (su.origin !== u.origin && !googleFonts) continue;
    if (su.origin === u.origin && !robotsAllows(robots, su.pathname)) continue;
    try {
      const r = await fetchLimited(su.href, { max: 1_000_000 });
      if (r.res.ok && new URL(r.res.url || su.href).origin === su.origin) { files.push({ path: `css/${su.hostname}${su.pathname}`.replace(/\/+/g, '/'), text: googleFonts ? `/* ${su.href} */ @import url("${su.href}");` : r.text }); sheets.push(su.href); }
    } catch { /* an unreachable stylesheet only narrows the read */ }
  }
  const hosts = new Set();
  for (const m of html.matchAll(/(?:src|href)\s*=\s*["'](https?:\/\/[^"'/]+)/gi)) { try { const h = new URL(m[1]).hostname; if (h !== u.hostname) hosts.add(h); } catch { /* ignore */ } }
  const hdr = (k) => main.res.headers.get(k);
  return {
    files,
    meta: {
      url: u.href, status: main.res.status, truncated: main.truncated, stylesheets: sheets, thirdPartyHosts: [...hosts].sort().slice(0, 40),
      generator: (html.match(/<meta\b[^>]*name\s*=\s*["']generator["'][^>]*content\s*=\s*["']([^"']+)/i) ?? [])[1] ?? null,
      platform: PLATFORMS.filter(([, re]) => re.test(html)).map(([n]) => n),
      headers: { server: hdr('server'), poweredBy: hdr('x-powered-by'), csp: Boolean(hdr('content-security-policy')), hsts: Boolean(hdr('strict-transport-security')), compression: hdr('content-encoding'), cache: hdr('cache-control') },
      scriptUrls: [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)/gi)].map((m) => m[1]).slice(0, 30),
    },
  };
}

const PAGE_PROBE = `(() => {
  const hex = (c) => { const m = c.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?/); if (!m) return null; if (m[4] !== undefined && +m[4] < 0.5) return null; return '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join(''); };
  const bump = (o, k) => { if (k) o[k] = (o[k] || 0) + 1; };
  const text = {}, bg = {}, fam = {}, size = {};
  const els = [...document.querySelectorAll('html, body, body *')].slice(0, 3000);
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    bump(bg, hex(cs.backgroundColor));
    const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (direct) { bump(text, hex(cs.color)); bump(fam, cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()); bump(size, Math.round(parseFloat(cs.fontSize))); }
  }
  const res = performance.getEntriesByType('resource');
  const byType = {}; let transfer = 0; const hosts = new Set();
  for (const r of res) { byType[r.initiatorType] = (byType[r.initiatorType] || 0) + 1; transfer += r.transferSize || 0; try { hosts.add(new URL(r.name).hostname); } catch (e) {} }
  const globals = ['gsap', 'THREE', 'Lenis', 'jQuery', 'React', 'Vue', 'lottie', 'AOS', 'Webflow', '__NEXT_DATA__', '__NUXT__', 'Alpine', 'anime'].filter((k) => k in window);
  const struct = [...document.querySelectorAll('header, nav, main, section, footer')].slice(0, 40).map((el) => { const r = el.getBoundingClientRect(); const h = el.querySelector('h1, h2, h3'); return { tag: el.tagName.toLowerCase(), id: el.id || null, top: Math.round(r.top + scrollY), height: Math.round(r.height), heading: h ? h.textContent.trim().slice(0, 80) : null }; });
  const cssVars = {}; try { for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch (e) { continue; } for (const r of rules) if (r.selectorText === ':root' || r.selectorText === 'html') for (const p of r.style) if (p.startsWith('--') && Object.keys(cssVars).length < 60) cssVars[p] = r.style.getPropertyValue(p).trim(); } } catch (e) {}
  return { text, bg, fam, size, byType, transfer, hosts: [...hosts].slice(0, 40), globals, struct, cssVars, loadedFonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')), docHeight: document.documentElement.scrollHeight, title: document.title };
})()`;

/** Render the page in Chromium and measure what is on screen. Returns {blocked} when Playwright is missing. */
export async function browserMeasure(target, { projectDir, screenshotDir } = {}) {
  const pw = await resolvePlaywright({ projectDir });
  if (!pw.ok) return { blocked: pw.reason, tried: pw.tried };
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(target, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    const raw = await page.evaluate(PAGE_PROBE);
    const shots = [];
    if (screenshotDir) {
      await mkdir(screenshotDir, { recursive: true });
      for (const [w, h] of [[1280, 800], [375, 812]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(300);
        const file = path.join(screenshotDir, `design-read-${w}.png`);
        await page.screenshot({ path: file, fullPage: true });
        shots.push(file);
      }
    }
    const rank = (o, n = 10) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
    return {
      title: raw.title, docHeightPx: raw.docHeight, playwright: pw.version,
      textColors: rank(raw.text).map(([value, uses]) => ({ value, uses })), backgrounds: rank(raw.bg).map(([value, uses]) => ({ value, uses })),
      fontFamilies: rank(raw.fam, 6).map(([name, uses]) => ({ name, uses })), fontSizesPx: rank(raw.size, 12).map(([px, uses]) => ({ px: Number(px), uses })).sort((a, b) => a.px - b.px),
      loadedFonts: [...new Set(raw.loadedFonts)], resources: { byType: raw.byType, transferBytes: raw.transfer, hosts: raw.hosts }, globals: raw.globals, structure: raw.struct, rootVariables: raw.cssVars, screenshots: shots,
    };
  } finally { await browser.close(); }
}

/** Distance between two design reads: shared fonts, near-identical colours, section order overlap. */
export function compareReads(a, b) {
  const fa = new Set(a.typography.families.map((f) => f.name.toLowerCase())); const fb = new Set(b.typography.families.map((f) => f.name.toLowerCase()));
  const sharedFonts = [...fa].filter((f) => fb.has(f));
  const near = (x, y) => { const p = hexToRgb(x); const q = hexToRgb(y); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 24; };
  const ha = a.colors.palette.filter((c) => c.value.startsWith('#')).slice(0, 8); const hb = b.colors.palette.filter((c) => c.value.startsWith('#')).slice(0, 8);
  const sharedColors = ha.filter((x) => hb.some((y) => near(x.value, y.value))).map((c) => c.value);
  const oa = a.layout.sectionOrder; const ob = b.layout.sectionOrder;
  const commonSections = oa.filter((s) => ob.includes(s));
  return {
    sharedFonts, sharedColors, commonSections: [...new Set(commonSections)],
    onlyA: { fonts: [...fa].filter((f) => !fb.has(f)), sections: [...new Set(oa.filter((s) => !ob.includes(s)))] },
    onlyB: { fonts: [...fb].filter((f) => !fa.has(f)), sections: [...new Set(ob.filter((s) => !oa.includes(s)))] },
    motion: { a: a.motion.libraries, b: b.motion.libraries },
    stack: { a: a.stack.frameworks, b: b.stack.frameworks },
    sameFingerprint: a.fingerprint === b.fingerprint,
  };
}

/** Build a design read from a project folder, one HTML file or a public URL. */
export async function designRead(opts) {
  const kind = opts.project ? 'project' : opts.url ? 'url' : opts.html ? 'html' : null;
  if (!kind) throw new UsageError('give --project <dir>, --url <url> or --html <file>');
  let files; let source; let browserTarget = null;
  if (kind === 'project') {
    const c = await collectProject(opts.project, { maxFiles: opts.maxFiles });
    files = c.files; source = { kind, ref: path.basename(path.resolve(opts.project)), skippedLarge: c.skipped, truncated: c.truncated };
    const index = ['index.html', 'public/index.html', 'dist/index.html', 'build/index.html', 'out/index.html'].map((p) => path.resolve(opts.project, p));
    for (const p of index) if (await stat(p).catch(() => null)) { browserTarget = p; break; }
  } else if (kind === 'html') {
    const file = path.resolve(opts.html);
    files = [{ path: path.basename(file), text: await readFile(file, 'utf8') }]; source = { kind, ref: path.basename(file) }; browserTarget = file;
  } else {
    const f = await fetchSite(opts.url);
    if (f.blocked) return { blocked: f.blocked, origin: f.origin };
    files = f.files; source = { kind, ref: f.meta.url, ...f.meta }; browserTarget = f.meta.url;
  }
  const read = analyzeDesign(files, { kind });
  read.source = { ...source, readAt: (process.env.ARKONONION_NOW ? new Date(process.env.ARKONONION_NOW) : new Date()).toISOString() };
  if (opts.browser) {
    if (!browserTarget) read.measured = { blocked: 'no page to render: pass --html, --url, or a project with an index.html' };
    else {
      try { read.measured = await browserMeasure(/^https?:/.test(browserTarget) ? browserTarget : pathToFileURL(browserTarget).href, { projectDir: opts.project, screenshotDir: opts.screenshots }); }
      catch (e) { read.measured = { blocked: `browser pass failed: ${String(e.message).split('\n')[0]}` }; }
    }
    if (read.measured?.blocked) read.limits.push(`Browser pass did not run: ${read.measured.blocked}.`);
    else read.limits[0] = 'Source read plus a rendered Chromium pass; measured values describe the page as loaded at 1280 px wide.';
  }
  return { read };
}

const HELP = `Usage: node scripts/design-read.mjs (--project <dir> | --url <url> | --html <file>) [options]
       node scripts/design-read.mjs compare <a.json> <b.json>

Reads the design out of a site. --project reads the source of a site you built (components, styles,
tokens, sections); --url reads one public page and its stylesheets (robots.txt is honoured and
nothing is executed); --html reads one file.

Options:
  --browser            also render in Chromium (Playwright) and measure real colours, fonts and resources
  --screenshots <dir>  with --browser, save full-page screenshots at 1280 and 375 px
  --out <dir>          write design-read.json and design-read.md there
  --save               store the read in the learning memory (--store user|project, --name <slug>)
  --name <name>        label for the read
  --json               print JSON instead of Markdown
  --max-files <n>      project file cap (default 1500)

Exit codes: 0 ok, 2 error, 3 blocked by robots.txt, 64 bad usage.`;

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { project: { type: 'string' }, url: { type: 'string' }, html: { type: 'string' }, browser: { type: 'boolean' }, screenshots: { type: 'string' }, out: { type: 'string' }, save: { type: 'boolean' }, store: { type: 'string' }, name: { type: 'string' }, json: { type: 'boolean' }, 'max-files': { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  } catch (e) { process.stderr.write(`${e.message}\n\n${HELP}\n`); return EXIT.USAGE; }
  const { values: v, positionals } = parsed;
  if (v.help) { process.stdout.write(`${HELP}\n`); return EXIT.OK; }
  try {
    if (positionals[0] === 'compare') {
      const [a, b] = await Promise.all(positionals.slice(1, 3).map(async (f) => JSON.parse(await readFile(path.resolve(f), 'utf8'))));
      if (!a || !b) throw new UsageError('compare needs two design-read.json files');
      process.stdout.write(`${JSON.stringify(compareReads(a, b), null, 2)}\n`);
      return EXIT.OK;
    }
    const maxFiles = v['max-files'] === undefined ? undefined : Number(v['max-files']);
    if (maxFiles !== undefined && !(Number.isInteger(maxFiles) && maxFiles > 0)) throw new UsageError('--max-files must be a whole number above 0');
    const r = await designRead({ project: v.project, url: v.url, html: v.html, browser: v.browser, screenshots: v.screenshots, maxFiles });
    if (r.blocked === 'robots-unavailable') { process.stderr.write(`robots.txt at ${r.origin} answered with a server error, so the site's rules are unknown and the page was not read. Try again later.\n`); return EXIT.ROBOTS; }
    if (r.blocked) { process.stderr.write(`robots.txt at ${r.origin} disallows this path for automated readers; the page was not read. Ask the site owner or read it manually.\n`); return EXIT.ROBOTS; }
    const name = v.name ?? r.read.source.ref;
    const md = renderDesignRead(r.read, { name, readAt: r.read.source.readAt.slice(0, 10) });
    if (v.out) {
      const dir = path.resolve(v.out);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'design-read.json'), `${JSON.stringify(r.read, null, 2)}\n`);
      await writeFile(path.join(dir, 'design-read.md'), md);
    }
    if (v.save) {
      const store = openStore({ scope: v.store ?? 'user', projectDir: v.project });
      const file = path.join(store.p.designReads, `${slugify(name)}-${r.read.source.readAt.slice(0, 10)}.json`);
      await mkdir(store.p.designReads, { recursive: true });
      await writeJson(file, { name, ...r.read });
      process.stderr.write(`saved design read: ${file}\n`);
    }
    process.stdout.write(v.json ? `${JSON.stringify(r.read, null, 2)}\n` : md);
    return EXIT.OK;
  } catch (e) {
    if (e instanceof UsageError || e instanceof SyntaxError) { process.stderr.write(`${e.message}\n`); return EXIT.USAGE; }
    process.stderr.write(`design-read failed: ${e.message}\n`);
    return EXIT.ERROR;
  }
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(`${e.stack ?? e}\n`); process.exitCode = 2; });
}
