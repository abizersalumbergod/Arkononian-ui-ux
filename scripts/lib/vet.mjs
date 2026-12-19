// vet: static risk scan for third-party code, templates and skills before they are stored or used.
// Pattern based and deliberately conservative: it flags things a human should look at, it does not
// prove that a file is safe. Nothing here executes the scanned text. Node >= 18, ESM, no dependencies.

import { createHash } from 'node:crypto';

/** Severity order, highest first. */
export const LEVELS = Object.freeze(['high', 'medium', 'low']);

/**
 * Rules. `high` blocks storing a file in the template library; `medium` needs a recorded reason
 * (an `allow` entry); `low` is information for the person integrating the file.
 */
export const RISK_RULES = Object.freeze([
  { id: 'eval', level: 'high', re: /\beval\s*\(/, why: 'runs a string as code' },
  { id: 'new-function', level: 'high', re: /\bnew\s+Function\s*\(/, why: 'runs a string as code' },
  { id: 'document-write', level: 'high', re: /\bdocument\.write(?:ln)?\s*\(/, why: 'writes raw markup into the page' },
  { id: 'child-process', level: 'high', re: /\bchild_process\b|\b(?:execSync|execFileSync|spawnSync)\s*\(|\bspawn\s*\(\s*['"`]/, why: 'starts operating-system processes' },
  { id: 'remote-script', level: 'high', re: /<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\//i, why: 'loads a script from another host at runtime' },
  { id: 'remote-import', level: 'high', re: /\bimport\s*\(\s*["'`]https?:|\bfrom\s+["']https?:\/\//, why: 'imports code from a URL at runtime' },
  { id: 'obfuscated-escape', level: 'high', re: /(?:\\x[0-9a-fA-F]{2}){12,}|(?:\\u[0-9a-fA-F]{4}){12,}/, why: 'long escaped string, a common obfuscation form' },
  { id: 'prompt-injection', level: 'high', re: /\b(?:ignore|disregard|forget)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|system)\b[^.\n]{0,20}\b(?:instructions?|prompts?|rules?)\b|\bnote to (?:ai|llms?|the assistant|agents?|claude)\b/i, why: 'text that tries to instruct an agent' },
  { id: 'inner-html-assign', level: 'medium', re: /\.(?:inner|outer)HTML\s*=(?!=)/, why: 'assigns markup to the DOM; unsafe with untrusted data' },
  { id: 'dangerously-set-inner-html', level: 'medium', re: /dangerouslySetInnerHTML/, why: 'renders raw markup in React' },
  { id: 'network-call', level: 'medium', re: /\b(?:fetch\s*\(|new\s+XMLHttpRequest|new\s+WebSocket|new\s+EventSource|navigator\.sendBeacon)/, why: 'makes network requests' },
  { id: 'base64-blob', level: 'medium', re: /[A-Za-z0-9+/]{600,}={0,2}/, why: 'long encoded blob; may hide content' },
  { id: 'dynamic-import-variable', level: 'medium', re: /\brequire\s*\(\s*[^'"`\s)]|\bimport\s*\(\s*[^'"`\s)]/, why: 'loads a module chosen at runtime' },
  { id: 'storage-or-cookie', level: 'low', re: /\b(?:document\.cookie|localStorage|sessionStorage|indexedDB)\b/, why: 'reads or writes browser storage' },
  { id: 'external-url', level: 'low', re: /(?:src|href)\s*=\s*["']https?:\/\/(?!(?:www\.)?w3\.org)[^"']+|url\(\s*["']?https?:\/\/[^)"']+/i, why: 'fetches an asset from another host at runtime (privacy and speed); replace with a local asset' },
  { id: 'target-blank-no-rel', level: 'low', re: /target\s*=\s*["']_blank["'](?![^>]*\brel\s*=)/i, why: 'opens a window without rel="noopener noreferrer"' },
]);

/** 1-based line of a character index. */
function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Scan text. Returns findings sorted by severity then line. Previews are short and never include
 * long blobs. `allow` lists rule ids already accepted for this file (recorded with a reason).
 * @param {string} text
 * @param {{allow?: string[], skip?: string[]}} [options]
 * @returns {{id: string, level: string, line: number, why: string, preview: string, allowed: boolean}[]}
 */
export function vetText(text, options = {}) {
  const allow = new Set(options.allow ?? []);
  const skip = new Set(options.skip ?? []);
  const src = String(text ?? '');
  const out = [];
  for (const rule of RISK_RULES) {
    if (skip.has(rule.id)) continue;
    const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : `${rule.re.flags}g`);
    let count = 0;
    for (const m of src.matchAll(re)) {
      out.push({
        id: rule.id,
        level: rule.level,
        line: lineOf(src, m.index ?? 0),
        why: rule.why,
        preview: m[0].replace(/\s+/g, ' ').slice(0, 60),
        allowed: allow.has(rule.id),
      });
      if (++count >= 5) break;
    }
  }
  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.line - b.line);
}

/** Counts per level; `blocking` counts unaccepted high and medium findings. */
export function summarize(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  let blocking = 0;
  for (const f of findings) {
    counts[f.level] += 1;
    if (!f.allowed && f.level !== 'low') blocking += 1;
  }
  return { ...counts, blocking };
}

/** True when findings contain an unaccepted high or medium result. */
export const isBlocked = (findings) => summarize(findings).blocking > 0;

/** SHA-256 of text or a buffer, hex. */
export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * SHA-256 of a file's content with CRLF folded to LF, hex. Git on Windows can rewrite line endings
 * on checkout (core.autocrlf), so a library file hashed on LF content must still match its CRLF copy.
 * Buffers are folded byte for byte (latin1 round trip), so other bytes are never altered; a lone CR stays.
 */
export function sha256Text(data) {
  const folded = Buffer.isBuffer(data)
    ? Buffer.from(data.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')
    : String(data).replace(/\r\n/g, '\n');
  return sha256(folded);
}
