// design-analyze: reads the design out of source files (CSS, markup, components, config). Pure
// functions over in-memory files: no network, no file system, nothing is executed. The result is a
// "design read": palette, type, spacing, motion, layout, sections, components, accessibility and
// performance signals. Everything here is static and heuristic, and the output says so.
// Node >= 18, ESM, no dependencies.

import { sha256 } from './vet.mjs';

export const READ_SCHEMA = 'arkononion/design-read@1';
const MAX_FILE = 1_500_000;

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const top = (map, n = 12) => [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n);
const inc = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const hex2 = (n) => Math.round(clamp01(n / 255) * 255).toString(16).padStart(2, '0');

export function normalizeHex(h) {
  let s = h.replace('#', '').toLowerCase();
  if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
  return `#${s.slice(0, 6)}`;
}
const rgbToHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
/**
 * First plain colour of a CSS value as #rrggbb, or null when there is none to measure (gradients,
 * unresolved var(), named colours other than black and white, mostly transparent colours).
 */
export function cssColorToHex(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v || /gradient\(|var\(/.test(v)) return null;
  const hex = v.match(/^#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/);
  if (hex) {
    const s = hex[1].length <= 4 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return s.length === 8 && parseInt(s.slice(6), 16) < 128 ? null : normalizeHex(hex[0]);
  }
  const alpha = v.match(/^(?:rgb|hsl)a?\([^)]*?(?:\/\s*|,[^,]*,[^,]*,\s*)([\d.]+)(%?)\s*\)/);
  if (alpha && Number(alpha[1]) / (alpha[2] ? 100 : 1) < 0.5) return null;
  const rgb = v.match(new RegExp(`^${RGB_RE.source}`, 'i'));
  if (rgb) return rgbToHex(+rgb[1], +rgb[2], +rgb[3]);
  const hsl = v.match(new RegExp(`^${HSL_RE.source}`, 'i'));
  if (hsl) return hslToHex(+hsl[1], +hsl[2], +hsl[3]);
  const named = v.match(/^(white|black)\b/);
  return named ? { white: '#ffffff', black: '#000000' }[named[1]] : null;
}
export function hexToRgb(hex) {
  const s = normalizeHex(hex).slice(1);
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}
export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return +((x + 0.05) / (y + 0.05)).toFixed(2);
}
export function saturation(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const RGB_RE = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+[\d.%]+)?\s*\)/gi;
const HSL_RE = /hsla?\(\s*(\d{1,3}(?:\.\d+)?)(?:deg)?[\s,]+(\d{1,3}(?:\.\d+)?)%[\s,]+(\d{1,3}(?:\.\d+)?)%/gi;
const OKLCH_RE = /oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)/gi;
const TW_COLOR_RE = /\b(?:bg|text|border|from|to|via|ring|fill|stroke|outline|decoration|shadow|accent|divide)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(50|100|200|300|400|500|600|700|800|900|950)\b/g;
const GENERIC_FONTS = new Set(['sans-serif', 'serif', 'monospace', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'inherit', 'initial', 'cursive', 'fantasy', 'emoji', 'math', '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'roboto', 'helvetica neue', 'helvetica', 'arial', 'unset']);

const MOTION_LIBS = {
  gsap: /\bgsap\b/, scrolltrigger: /ScrollTrigger/, 'framer-motion': /framer-motion/, motion: /(?:from\s+['"]motion(?:\/react)?['"]|\bmotion\/react\b)/, lenis: /\blenis\b/i,
  'locomotive-scroll': /locomotive-scroll/, lottie: /lottie/i, 'anime.js': /anime(?:js)?\b/, three: /\bthree\b|@react-three/, 'react-spring': /react-spring/, aos: /\baos\b/i,
  swiper: /\bswiper\b/i, embla: /embla-carousel/, 'auto-animate': /auto-animate/, splitting: /splitting|SplitText|split-type/, barba: /barba/i, 'view-transitions': /startViewTransition|view-transition/, 'css-scroll-timeline': /animation-timeline|scroll-timeline/,
};
const FRAMEWORKS = { next: /"next"\s*:/, react: /"react"\s*:/, vue: /"vue"\s*:/, nuxt: /"nuxt"\s*:/, svelte: /"svelte"\s*:/, sveltekit: /@sveltejs\/kit/, astro: /"astro"\s*:/, remix: /@remix-run/, angular: /@angular\/core/, vite: /"vite"\s*:/, solid: /solid-js/, qwik: /@builder\.io\/qwik/ };
const STYLING = { tailwind: /tailwindcss/, 'styled-components': /styled-components/, emotion: /@emotion/, 'css-modules': /\.module\.(?:css|scss)/, sass: /"sass"\s*:/, 'vanilla-extract': /@vanilla-extract/, 'panda-css': /@pandacss/, unocss: /unocss/, 'shadcn-ui': /@radix-ui\/react-|class-variance-authority/, 'mui': /@mui\/material/, chakra: /@chakra-ui/, mantine: /@mantine/ };

const SECTION_HINTS = [
  ['hero', /hero|banner|masthead|jumbotron|intro/], ['features', /feature|benefit|capabilit|services?/], ['pricing', /pricing|plans?|tiers?/], ['testimonials', /testimonial|reviews?|quotes?|proof/],
  ['faq', /faq|questions?/], ['cta', /cta|call-to-action|get-started|signup|sign-up|newsletter|subscribe/], ['contact', /contact|get-in-touch/], ['about', /about|story|mission|team/],
  ['work', /work|projects?|portfolio|case-?stud|gallery/], ['blog', /blog|posts?|articles?|journal/], ['stats', /stats?|metrics|numbers|counters?/], ['logos', /logos?|clients?|partners?|trusted/],
  ['footer', /footer/], ['nav', /nav|header|menu/],
];
const COMPONENT_KINDS = [
  ['button', /button|btn|cta/i], ['navigation', /nav|header|menu|breadcrumb|sidebar|tabs?\b/i], ['hero', /hero|banner/i], ['footer', /footer/i], ['overlay', /modal|dialog|drawer|popover|tooltip|sheet|dropdown/i],
  ['form', /form|input|select|checkbox|radio|field|textarea|search/i], ['card', /card|tile/i], ['data-display', /table|chart|graph|stat|metric|badge|avatar|list/i], ['disclosure', /accordion|collapse|faq/i],
  ['media', /carousel|slider|gallery|image|video|player|lightbox/i], ['pricing', /pric(?:e|ing)|plan/i], ['testimonial', /testimonial|review|quote/i], ['feedback', /toast|alert|notification|snackbar|banner|progress|skeleton|spinner|loader/i],
  ['layout', /layout|container|grid|section|wrapper|shell|page/i], ['text-effect', /text|heading|typography|marquee|ticker/i],
];

const toPx = (num, unit) => (unit === 'rem' || unit === 'em' ? +(Number(num) * 16).toFixed(2) : Number(num));
const stripTags = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
const isStyleFile = (p) => /\.(css|scss|sass|less|pcss)$/i.test(p);
const isMarkupFile = (p) => /\.(html?|tsx|jsx|vue|svelte|astro|mdx|php|liquid|njk|hbs|ejs)$/i.test(p);
const isCodeFile = (p) => /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/i.test(p);

/**
 * Analyse files. `files` is [{path, text}] (paths use forward slashes). `ctx` may carry package.json
 * text and the kind of source ("project", "url" or "html") for the limits note.
 */
export function analyzeDesign(files, ctx = {}) {
  const colors = new Map(); const twColors = new Map(); const families = new Map(); const familySource = new Map();
  const sizes = new Map(); const weights = new Map(); const spacing = new Map(); const radii = new Map();
  const durations = new Map(); const easings = new Map(); const keyframes = new Set(); const breakpoints = new Map();
  const containers = new Map(); const cssVars = {}; const libs = new Set(); const sections = []; const headings = []; const components = [];
  const stats = { gridUses: 0, flexUses: 0, shadows: 0, transitions: 0, animations: 0, scrollEffects: false, reducedMotion: false, darkMode: false, colorSchemeQuery: false };
  const a11y = { lang: null, imgTotal: 0, imgNoAlt: 0, ariaAttrs: 0, roles: 0, labels: 0, buttons: 0, clickableDivs: 0, skipLink: false, focusVisible: false, positiveTabindex: 0, inputs: 0 };
  const perf = { imgLazy: 0, imgNoSize: 0, preloads: 0, fontDisplay: false, scriptTags: 0, stylesheetLinks: 0 };
  const seo = { title: false, description: false, canonical: false, openGraph: false, jsonLd: false, h1: 0, robotsNoindex: false };
  const content = { ctas: 0, forms: 0, images: 0, videos: 0, links: 0 };
  let bytes = 0;
  const pkgText = ctx.packageJson ?? files.find((f) => /(^|\/)package\.json$/.test(f.path))?.text ?? '';

  for (const file of files) {
    const text = file.text.length > MAX_FILE ? file.text.slice(0, MAX_FILE) : file.text;
    bytes += file.text.length;
    const p = file.path;
    // colour values
    for (const m of text.matchAll(HEX_RE)) {
      const before = text.slice(Math.max(0, m.index - 8), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 3).trimStart();
      if (/(?:href|id|for|to)\s*=\s*["'{]?$/i.test(before) || after.startsWith('{') || after.startsWith(',') && /[a-z.]\s*$/i.test(before)) continue;
      inc(colors, normalizeHex(m[0]));
    }
    for (const m of text.matchAll(RGB_RE)) inc(colors, rgbToHex(+m[1], +m[2], +m[3]));
    for (const m of text.matchAll(HSL_RE)) inc(colors, hslToHex(+m[1], +m[2], +m[3]));
    for (const m of text.matchAll(OKLCH_RE)) inc(colors, `oklch(${m[1]} ${m[2]} ${m[3]})`);
    for (const m of text.matchAll(TW_COLOR_RE)) inc(twColors, `${m[1]}-${m[2]}`);
    // custom properties
    if (isStyleFile(p) || /<style/i.test(text)) {
      for (const m of text.matchAll(/(--[a-z0-9_-]+)\s*:\s*([^;}{]{1,120})/gi)) if (Object.keys(cssVars).length < 80 && !(m[1] in cssVars)) cssVars[m[1]] = m[2].trim();
    }
    // fonts
    for (const m of text.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) {
      const first = m[1].split(',')[0].replace(/\s*!important/i, '').replace(/["']/g, '').trim();
      if (first && !first.startsWith('var(') && !GENERIC_FONTS.has(first.toLowerCase())) { inc(families, first); familySource.set(first, familySource.get(first) ?? 'css'); }
    }
    for (const m of text.matchAll(/@font-face\s*{[^}]*font-family\s*:\s*["']?([^;"'}]+)/gi)) { const n = m[1].trim(); inc(families, n); familySource.set(n, 'self-hosted'); }
    for (const m of text.matchAll(/fonts\.googleapis\.com\/css2?\?([^"')\s>]+)/gi)) {
      for (const f of m[1].matchAll(/family=([^&:;]+)/g)) { const n = decodeURIComponent(f[1]).replace(/\+/g, ' '); inc(families, n); familySource.set(n, 'google'); }
    }
    for (const m of text.matchAll(/import\s*{([^}]+)}\s*from\s*['"]next\/font\/google['"]/g)) {
      for (const n of m[1].split(',')) { const name = n.trim().replace(/_/g, ' '); if (name) { inc(families, name); familySource.set(name, 'google'); } }
    }
    for (const m of text.matchAll(/@fontsource(?:-variable)?\/([a-z0-9-]+)/gi)) { const n = m[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); inc(families, n); familySource.set(n, 'fontsource'); }
    if (/font-display\s*:\s*(swap|optional|fallback)/i.test(text)) perf.fontDisplay = true;
    // type
    for (const m of text.matchAll(/font-size\s*:\s*([\d.]+)(px|rem|em)\b/gi)) inc(sizes, toPx(m[1], m[2].toLowerCase()));
    for (const m of text.matchAll(/\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g)) inc(sizes, toPx(m[1], m[2]));
    for (const m of text.matchAll(/\btext-(xs|sm|base|lg|xl|[2-9]xl)\b/g)) inc(sizes, { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36, '5xl': 48, '6xl': 60, '7xl': 72, '8xl': 96, '9xl': 128 }[m[1]]);
    for (const m of text.matchAll(/font-weight\s*:\s*(\d{3}|bold|normal|lighter|bolder)/gi)) inc(weights, m[1].toLowerCase() === 'bold' ? '700' : m[1].toLowerCase() === 'normal' ? '400' : m[1]);
    for (const m of text.matchAll(/\bfont-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)\b/g)) inc(weights, { thin: '100', extralight: '200', light: '300', normal: '400', medium: '500', semibold: '600', bold: '700', extrabold: '800', black: '900' }[m[1]]);
    for (const m of text.matchAll(/\bfont-(sans|serif|mono)\b/g)) { inc(families, `tailwind:${m[1]}`); familySource.set(`tailwind:${m[1]}`, 'tailwind'); }
    // spacing, radius, shadow
    for (const m of text.matchAll(/(?:padding|margin|gap|row-gap|column-gap|inset|top|bottom|left|right)(?:-(?:top|bottom|left|right|inline|block))?\s*:\s*([^;}{]+)/gi)) {
      for (const v of m[1].matchAll(/(-?[\d.]+)(px|rem|em)\b/g)) { const n = Math.abs(toPx(v[1], v[2])); if (n > 0 && n <= 400) inc(spacing, n); }
    }
    for (const m of text.matchAll(/\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-[xy])-(\d+(?:\.5)?)\b/g)) inc(spacing, +(Number(m[1]) * 4).toFixed(1));
    for (const m of text.matchAll(/border-radius\s*:\s*([^;}{]+)/gi)) inc(radii, m[1].trim().slice(0, 30));
    for (const m of text.matchAll(/\brounded(?:-(none|sm|md|lg|xl|2xl|3xl|full))?\b/g)) inc(radii, `tw:${m[1] ?? 'default'}`);
    stats.shadows += (text.match(/box-shadow\s*:|\bshadow(?:-(?:sm|md|lg|xl|2xl|inner))?\b/g) ?? []).length;
    // breakpoints, containers
    for (const m of text.matchAll(/@media[^{]*\((?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)/gi)) inc(breakpoints, toPx(m[1], m[2].toLowerCase()));
    for (const m of text.matchAll(/\b(sm|md|lg|xl|2xl):/g)) inc(breakpoints, `tw:${m[1]}`);
    for (const m of text.matchAll(/max-width\s*:\s*(\d+(?:px|rem|ch|em))/gi)) inc(containers, m[1]);
    for (const m of text.matchAll(/\bmax-w-(screen-(?:sm|md|lg|xl|2xl)|[0-9]?xl|[2-7]xl|prose|full)\b/g)) inc(containers, `tw:${m[1]}`);
    // layout
    stats.gridUses += (text.match(/display\s*:\s*grid|\bgrid(?:-cols-\d+)?\b(?=[\s"'`])/g) ?? []).length;
    stats.flexUses += (text.match(/display\s*:\s*flex|\bflex\b(?=[\s"'`])/g) ?? []).length;
    // motion
    for (const m of text.matchAll(/(?:transition(?:-duration)?|animation(?:-duration)?)\s*:\s*[^;}{]*?(\d*\.?\d+)(ms|s)\b/gi)) inc(durations, Math.round(Number(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1)));
    for (const m of text.matchAll(/\bduration-(\d+)\b/g)) inc(durations, Number(m[1]));
    for (const m of text.matchAll(/cubic-bezier\([^)]+\)/g)) inc(easings, m[0].replace(/\s+/g, ''));
    for (const m of text.matchAll(/\b(ease-in-out|ease-in|ease-out|linear|steps\([^)]*\))\b(?=[\s;,)])/g)) inc(easings, m[1]);
    for (const m of text.matchAll(/type\s*:\s*['"]spring['"]|useSpring|spring\(/g)) inc(easings, 'spring');
    for (const m of text.matchAll(/@keyframes\s+([\w-]+)/g)) keyframes.add(m[1]);
    stats.transitions += (text.match(/\btransition(?:-[a-z]+)?\s*:|\btransition(?:-all|-colors|-opacity|-transform)?\b(?=[\s"'`])/g) ?? []).length;
    stats.animations += (text.match(/\banimation\s*:|\banimate-[a-z-]+\b|\bwhileInView\b|\bwhileHover\b|\banimate=\{/g) ?? []).length;
    if (/prefers-reduced-motion|motion-reduce:|useReducedMotion|matchMedia\(['"]\(prefers-reduced-motion/.test(text)) stats.reducedMotion = true;
    if (/ScrollTrigger|IntersectionObserver|animation-timeline|useScroll|whileInView|position\s*:\s*sticky|\bsticky\b|scroll-snap/.test(text)) stats.scrollEffects = true;
    if (/prefers-color-scheme\s*:\s*dark/.test(text)) { stats.colorSchemeQuery = true; stats.darkMode = true; }
    if (/\.dark\b|\[data-theme=["']?dark|\bdark:[a-z]/.test(text)) stats.darkMode = true;
    for (const [lib, re] of Object.entries(MOTION_LIBS)) if (re.test(text)) libs.add(lib);
    // accessibility, performance, seo, content (markup files and any file with tags)
    const markup = isMarkupFile(p) || /<(?:html|body|div|section|img)\b/i.test(text);
    if (markup) {
      const htmlLang = text.match(/<html\b[^>]*\blang\s*=\s*["'{]([^"'}]+)/i); if (htmlLang) a11y.lang = htmlLang[1];
      const imgs = [...text.matchAll(/<img\b[^>]*>/gi)];
      a11y.imgTotal += imgs.length; content.images += imgs.length;
      for (const i of imgs) {
        if (!/\balt\s*=/.test(i[0])) a11y.imgNoAlt += 1;
        if (/loading\s*=\s*["']lazy/.test(i[0])) perf.imgLazy += 1;
        if (!(/\bwidth\s*=/.test(i[0]) && /\bheight\s*=/.test(i[0]))) perf.imgNoSize += 1;
      }
      a11y.ariaAttrs += (text.match(/\baria-[a-z]+\s*=/g) ?? []).length;
      a11y.roles += (text.match(/\brole\s*=\s*["'][a-z]+/g) ?? []).length;
      a11y.labels += (text.match(/<label\b/gi) ?? []).length;
      a11y.buttons += (text.match(/<button\b/gi) ?? []).length;
      a11y.inputs += (text.match(/<(?:input|select|textarea)\b/gi) ?? []).length;
      a11y.clickableDivs += (text.match(/<(?:div|span)\b[^>]*\bon[Cc]lick\s*=/g) ?? []).length;
      a11y.positiveTabindex += (text.match(/tabindex\s*=\s*["']?[1-9]/gi) ?? []).length;
      if (/href\s*=\s*["']#(?:main|content|primary)|skip to (?:main )?content|skip-link/i.test(text)) a11y.skipLink = true;
      content.videos += (text.match(/<video\b/gi) ?? []).length;
      content.forms += (text.match(/<form\b/gi) ?? []).length;
      content.links += (text.match(/<a\b[^>]*href/gi) ?? []).length;
      content.ctas += (text.match(/<(?:a|button|Link|Button)\b[^>]*(?:class(?:Name)?|variant)\s*=\s*["'{][^"'}]*(?:btn|button|cta|primary)/gi) ?? []).length;
      perf.preloads += (text.match(/<link\b[^>]*rel\s*=\s*["']?(?:preload|preconnect|modulepreload)/gi) ?? []).length;
      perf.scriptTags += (text.match(/<script\b/gi) ?? []).length;
      perf.stylesheetLinks += (text.match(/<link\b[^>]*rel\s*=\s*["']?stylesheet/gi) ?? []).length;
      if (/<title>[^<]+/i.test(text)) seo.title = true;
      if (/<meta\b[^>]*name\s*=\s*["']description/i.test(text)) seo.description = true;
      if (/rel\s*=\s*["']canonical/i.test(text)) seo.canonical = true;
      if (/property\s*=\s*["']og:/i.test(text)) seo.openGraph = true;
      if (/application\/ld\+json/i.test(text)) seo.jsonLd = true;
      if (/<meta\b[^>]*name\s*=\s*["']robots["'][^>]*noindex/i.test(text)) seo.robotsNoindex = true;
      for (const m of text.matchAll(/<h([1-6])\b[^>]*>([\s\S]{1,200}?)<\/h\1>/gi)) {
        const t = stripTags(m[2]);
        if (m[1] === '1') seo.h1 += 1;
        if (t && t.length > 1 && headings.length < 60) headings.push({ level: +m[1], text: t.slice(0, 120), file: p });
      }
      for (const m of text.matchAll(/<(header|nav|main|section|footer|aside|article)\b([^>]*)>/gi)) {
        const attrs = m[2];
        const id = (attrs.match(/\bid\s*=\s*["']([^"']+)/) ?? [])[1] ?? '';
        const cls = (attrs.match(/\bclass(?:Name)?\s*=\s*["'{`]([^"'}`]+)/) ?? [])[1] ?? '';
        const label = (attrs.match(/aria-label\s*=\s*["']([^"']+)/) ?? [])[1] ?? '';
        const window = text.slice(m.index + m[0].length, m.index + 900);
        const next = window.search(/<(?:header|nav|main|section|footer|aside|article)\b/i);
        const after = next === -1 ? window : window.slice(0, next);
        const h = after.match(/<h[1-6]\b[^>]*>([\s\S]{1,160}?)<\/h[1-6]>/i);
        const probe = `${id} ${cls} ${label}`.toLowerCase();
        const hint = (SECTION_HINTS.find(([, re]) => re.test(probe)) ?? SECTION_HINTS.find(([name]) => name === m[1].toLowerCase()) ?? [])[0] ?? null;
        if (sections.length < 80) sections.push({ tag: m[1].toLowerCase(), id: id || null, hint, heading: h ? stripTags(h[1]).slice(0, 100) : null, file: p });
      }
    }
    if (/:focus-visible/.test(text)) a11y.focusVisible = true;
    // components
    if (isCodeFile(p) && /(^|\/)(components?|ui|blocks|sections|widgets|partials|layouts?)\//i.test(p) && !/\.(test|spec|stories)\./i.test(p)) {
      const base = p.split('/').pop().replace(/\.[^.]+$/, '');
      const kind = (COMPONENT_KINDS.find(([, re]) => re.test(base)) ?? [])[0] ?? 'other';
      const deps = [...new Set([...text.matchAll(/from\s+['"]([^'".@/][^'"]*|@[^'"/]+\/[^'"/]+)/g)].map((m) => m[1].split('/').slice(0, m[1].startsWith('@') ? 2 : 1).join('/')))].filter((d) => d !== 'react').slice(0, 8);
      if (components.length < 400) components.push({ name: base, kind, file: p, lines: text.split('\n').length, bytes: file.text.length, deps });
    }
  }

  // stack
  const stack = { frameworks: [], styling: [], libraries: [...libs].sort() };
  const pk = pkgText + files.map((f) => (/(?:^|\/)(?:tailwind|postcss)\.config\./.test(f.path) ? 'tailwindcss' : '')).join('');
  for (const [n, re] of Object.entries(FRAMEWORKS)) if (re.test(pk)) stack.frameworks.push(n);
  for (const [n, re] of Object.entries(STYLING)) if (re.test(pk) || (n === 'css-modules' && files.some((f) => re.test(f.path))) || (n === 'tailwind' && twColors.size > 3)) stack.styling.push(n);
  for (const [lib, re] of Object.entries(MOTION_LIBS)) if (re.test(pk)) libs.add(lib);
  stack.libraries = [...libs].sort();

  // palette and roles
  const paletteAll = top(colors, 40).map(([value, uses]) => ({ value, uses }));
  const hexes = paletteAll.filter((c) => c.value.startsWith('#'));
  const neutrals = hexes.filter((c) => saturation(c.value) < 0.12);
  const chromatic = hexes.filter((c) => saturation(c.value) >= 0.25 && luminance(c.value) > 0.02 && luminance(c.value) < 0.9);
  const light = neutrals.find((c) => luminance(c.value) > 0.8); const dark = neutrals.find((c) => luminance(c.value) < 0.08);
  const darkFirst = dark && (!light || dark.uses > light.uses);
  // what html/body/:root actually declare beats a guess from usage counts
  const declaredColor = (prop) => {
    const re = new RegExp(`(?:html|body|:root)\\s*\\{[^}]*?(?<![\\w-])${prop}\\s*:\\s*([^;}]+)`, 'gi');
    for (const f of files) {
      for (const m of f.text.matchAll(re)) {
        let v = m[1].trim();
        for (let i = 0; i < 5 && /var\(/.test(v); i++) v = v.replace(/var\(\s*(--[a-z0-9_-]+)\s*(?:,\s*([^()]*))?\)/gi, (all, name, fallback) => cssVars[name] ?? fallback ?? all);
        const hex = cssColorToHex(v);
        if (hex) return hex;
      }
    }
    return null;
  };
  const declaredBg = declaredColor('background(?:-color)?'); const declaredFg = declaredColor('color');
  const roles = { background: declaredBg ?? (darkFirst ? dark : light)?.value ?? null, text: declaredFg ?? (darkFirst ? light : dark)?.value ?? null, accent: chromatic[0]?.value ?? null, secondaryAccent: chromatic[1]?.value ?? null };
  const textContrast = roles.background && roles.text ? contrast(roles.background, roles.text) : null;
  for (const c of paletteAll) {
    if (!c.value.startsWith('#')) continue;
    c.role = c.value === roles.background ? 'background' : c.value === roles.text ? 'text' : c.value === roles.accent ? 'accent' : c.value === roles.secondaryAccent ? 'secondary-accent' : saturation(c.value) < 0.12 ? 'neutral' : 'color';
  }

  // type scale
  const sizeList = [...sizes.keys()].filter((n) => n >= 11 && n <= 120).sort((a, b) => a - b);
  const ratios = [];
  for (let i = 1; i < sizeList.length; i++) { const r = sizeList[i] / sizeList[i - 1]; if (r > 1.05 && r < 1.9) ratios.push(r); }
  const med = ratios.length ? ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)] : null;
  const snap = med ? [1.125, 1.2, 1.25, 1.333, 1.414, 1.5, 1.618].reduce((best, r) => (Math.abs(r - med) < Math.abs(best - med) ? r : best)) : null;
  const scaleRatio = med && Math.abs(snap - med) < 0.04 ? snap : null;

  // spacing base
  const spacingVals = [...spacing.entries()];
  const total = spacingVals.reduce((n, [, c]) => n + c, 0) || 1;
  const frac = (k) => spacingVals.filter(([v]) => Math.abs(v / k - Math.round(v / k)) < 0.01).reduce((n, [, c]) => n + c, 0) / total;
  const spacingBase = total > 5 ? (frac(8) >= 0.7 ? 8 : frac(4) >= 0.75 ? 4 : null) : null;

  const sectionKinds = sections.map((s) => s.hint ?? s.tag);
  const read = {
    schema: READ_SCHEMA,
    stack,
    colors: { palette: paletteAll.slice(0, 16), roles, textContrast, tailwindColors: top(twColors, 10).map(([name, uses]) => ({ name, uses })), cssVariables: cssVars, darkMode: stats.darkMode, prefersColorScheme: stats.colorSchemeQuery },
    typography: { families: top(families, 8).map(([name, uses]) => ({ name, uses, source: familySource.get(name) ?? 'unknown' })), sizesPx: sizeList.slice(0, 16), weights: top(weights, 6).map(([w]) => w), scaleRatio, baseSizePx: sizes.has(16) ? 16 : sizeList[0] ?? null },
    spacing: { basePx: spacingBase, commonPx: top(spacing, 10).map(([v]) => v), radii: top(radii, 6).map(([v]) => v), shadowUses: stats.shadows },
    layout: { gridUses: stats.gridUses, flexUses: stats.flexUses, breakpoints: top(breakpoints, 8).map(([v]) => v), containers: top(containers, 5).map(([v]) => v), sections: sections.slice(0, 40), sectionOrder: sectionKinds.slice(0, 30) },
    motion: { durationsMs: top(durations, 8).map(([v]) => v), easings: top(easings, 6).map(([v]) => v), keyframes: [...keyframes].sort().slice(0, 30), transitionUses: stats.transitions, animationUses: stats.animations, scrollEffects: stats.scrollEffects, reducedMotion: stats.reducedMotion, libraries: [...libs].sort() },
    components: { count: components.length, items: components.slice(0, 120), byKind: Object.fromEntries(top(components.reduce((m, c) => { inc(m, c.kind); return m; }, new Map()), 20)) },
    content: { headings: headings.slice(0, 40), ...content },
    accessibility: { ...a11y, reducedMotion: stats.reducedMotion },
    performance: { ...perf },
    seo,
  };
  const fpSource = JSON.stringify([read.colors.palette.slice(0, 6).map((c) => c.value), read.typography.families.slice(0, 3).map((f) => f.name), sectionKinds.slice(0, 12), read.stack.frameworks]);
  read.fingerprint = sha256(fpSource).slice(0, 16);
  read.stats = { filesAnalysed: files.length, bytes };
  read.limits = [
    ctx.kind === 'url' ? 'Read from fetched HTML and same-origin stylesheets; scripts were not executed, so client-rendered content and computed styles are not captured unless a browser pass was added.' : 'Static read of source text; nothing was executed and no computed styles were measured.',
    'Colours, sizes and spacing are counted from declarations, so counts show emphasis, not what is visible on screen.',
    'Roles (background, text, accent) and the type-scale ratio are heuristics; confirm them against the rendered page.',
  ];
  read.summary = summarize(read);
  return read;
}

function summarize(r) {
  const fam = r.typography.families.slice(0, 2).map((f) => f.name).join(' + ') || 'no named font';
  const pal = [r.colors.roles.background, r.colors.roles.text, r.colors.roles.accent].filter(Boolean).join(', ') || 'no palette found';
  const bits = [
    `${r.stack.frameworks.join('/') || 'plain'} with ${r.stack.styling.join('/') || 'plain CSS'}`,
    `palette ${pal}${r.colors.darkMode ? ' (dark mode present)' : ''}`,
    `type ${fam}${r.typography.scaleRatio ? `, scale about ${r.typography.scaleRatio}` : ''}`,
    r.spacing.basePx ? `${r.spacing.basePx}px spacing rhythm` : 'no clear spacing rhythm',
    `${r.layout.sections.length} section(s)`,
    `${r.components.count} component file(s)`,
    r.motion.libraries.length ? `motion via ${r.motion.libraries.join(', ')}` : r.motion.animationUses + r.motion.transitionUses ? 'CSS motion only' : 'little motion',
    r.motion.reducedMotion ? 'reduced-motion handled' : 'no reduced-motion handling found',
  ];
  return bits.join('; ');
}

/** Markdown report for a design read. */
export function renderDesignRead(r, meta = {}) {
  const row = (a) => a.filter(Boolean).join(' | ');
  const L = [`# Design read${meta.name ? `: ${meta.name}` : ''}`, '', r.summary, '', `Fingerprint \`${r.fingerprint}\`; ${r.stats.filesAnalysed} files read${meta.readAt ? `; ${meta.readAt}` : ''}.`, ''];
  L.push('## Palette', '', '| Colour | Uses | Role |', '|---|---|---|', ...r.colors.palette.slice(0, 12).map((c) => `| ${c.value} | ${c.uses} | ${c.role ?? ''} |`));
  if (r.colors.textContrast) L.push('', `Text on background contrast (heuristic pair): ${r.colors.textContrast}:1.`);
  L.push('', '## Typography', '', ...r.typography.families.map((f) => `- ${f.name} (${f.source}, ${f.uses} uses)`), `- sizes (px): ${r.typography.sizesPx.join(', ') || 'none found'}${r.typography.scaleRatio ? `; ratio about ${r.typography.scaleRatio}` : ''}`, `- weights: ${r.typography.weights.join(', ') || 'none found'}`);
  L.push('', '## Spacing and shape', '', `- rhythm: ${r.spacing.basePx ? `${r.spacing.basePx}px base` : 'no clear base'}; common values (px): ${r.spacing.commonPx.join(', ') || 'none'}`, `- radii: ${r.spacing.radii.join(', ') || 'none'}; shadow uses: ${r.spacing.shadowUses}`);
  L.push('', '## Layout', '', `- grid ${r.layout.gridUses}, flex ${r.layout.flexUses}; breakpoints: ${r.layout.breakpoints.join(', ') || 'none'}; containers: ${r.layout.containers.join(', ') || 'none'}`, `- section order: ${r.layout.sectionOrder.join(' > ') || 'none found'}`);
  L.push('', '## Motion', '', `- durations (ms): ${r.motion.durationsMs.join(', ') || 'none'}; easings: ${r.motion.easings.join(', ') || 'none'}`, `- libraries: ${r.motion.libraries.join(', ') || 'none'}; keyframes: ${r.motion.keyframes.slice(0, 8).join(', ') || 'none'}; scroll effects: ${r.motion.scrollEffects}; reduced motion: ${r.motion.reducedMotion}`);
  L.push('', '## Components', '', `${r.components.count} component files. By kind: ${Object.entries(r.components.byKind).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}.`);
  L.push('', '## Accessibility and performance signals', '', `- lang ${r.accessibility.lang ?? 'MISSING'}; images ${r.accessibility.imgTotal}, without alt ${r.accessibility.imgNoAlt}; skip link ${r.accessibility.skipLink}; focus-visible ${r.accessibility.focusVisible}; clickable divs ${r.accessibility.clickableDivs}`, `- lazy images ${r.performance.imgLazy} of ${r.accessibility.imgTotal}; images without width and height ${r.performance.imgNoSize}; font-display ${r.performance.fontDisplay}`, `- SEO: title ${r.seo.title}, description ${r.seo.description}, canonical ${r.seo.canonical}, Open Graph ${r.seo.openGraph}, JSON-LD ${r.seo.jsonLd}, h1 count ${r.seo.h1}`);
  L.push('', '## Headings', '', ...r.content.headings.slice(0, 12).map((h) => `- h${h.level}: ${h.text}`));
  L.push('', '## Limits', '', ...r.limits.map((x) => `- ${x}`), '');
  return row([L.join('\n')]);
}
