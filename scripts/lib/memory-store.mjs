// memory-store: where the skill keeps what it learns (mistakes, preferences, builds, design reads,
// promoted templates) and the safe primitives for reading and writing it. Storage is plain JSON and
// JSON Lines, local only, with secrets and personal paths redacted before anything is written.
// Node >= 18, ESM, no dependencies.

import { createHash, randomBytes } from 'node:crypto';
import { appendFile, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { constants, existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SECRET_PATTERNS } from './fsutil.mjs';

export const STORE_VERSION = 1;

/**
 * Store folder. Order: ARKONONION_HOME, else `<project>/.arkononion` for scope "project", else
 * `~/.arkononion` (shared across projects, so lessons carry over).
 */
export function resolveStoreDir({ scope = 'user', projectDir, env = process.env, home = os.homedir() } = {}) {
  if (env.ARKONONION_HOME) return path.resolve(env.ARKONONION_HOME);
  if (scope === 'project') return path.join(path.resolve(projectDir ?? process.cwd()), '.arkononion');
  return path.join(home, '.arkononion');
}

export function storePaths(dir) {
  const memory = path.join(dir, 'memory');
  const templates = path.join(dir, 'templates');
  return {
    root: dir,
    memory,
    preferences: path.join(memory, 'preferences.jsonl'),
    mistakes: path.join(memory, 'mistakes.jsonl'),
    builds: path.join(memory, 'builds.jsonl'),
    rules: path.join(memory, 'rules.json'),
    designReads: path.join(memory, 'design-reads'),
    templates,
    templatesIndex: path.join(templates, 'index.json'),
    sites: path.join(templates, 'sites'),
    components: path.join(templates, 'components'),
  };
}

export const learnedIndexPath = (dir) => storePaths(dir).templatesIndex;

/** Read a JSON Lines file. Bad lines are counted, never thrown. */
export async function readJsonl(file) {
  if (!existsSync(file)) return { entries: [], skipped: 0 };
  const text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  const entries = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { skipped++; }
  }
  return { entries, skipped };
}

export async function appendJsonl(file, obj) {
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(obj)}\n`);
}

/** Replace a whole file by writing a temp file next to it, then renaming. */
export async function writeAtomic(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/**
 * Copy a file that cannot be read in full to `<file>.corrupt-<modified time>`, once, so that the next
 * write cannot destroy what is still recoverable by hand. Returns the backup path.
 */
export async function keepCorrupt(file) {
  const backup = `${file}.corrupt-${Math.round(statSync(file).mtimeMs)}`;
  await copyFile(file, backup, constants.COPYFILE_EXCL).catch((e) => { if (e.code !== 'EEXIST') throw e; });
  return backup;
}

/** Delete the backups keepCorrupt made for a file (used when a person asks for their data to be wiped). */
export async function removeCorrupt(file) {
  const dir = path.dirname(file);
  if (!existsSync(dir)) return;
  for (const n of await readdir(dir)) if (n.startsWith(`${path.basename(file)}.corrupt-`)) await rm(path.join(dir, n), { force: true });
}

/** Replace a JSON Lines file. Lines that could not be parsed are backed up first, never dropped in silence. */
export async function rewriteJsonl(file, entries) {
  if ((await readJsonl(file)).skipped) await keepCorrupt(file);
  await writeAtomic(file, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''));
}

/** Read JSON, or the fallback when the file is missing. A broken file is backed up before the fallback is used. */
export async function readJsonSafe(file, fallback) {
  if (!existsSync(file)) return fallback;
  const text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  try { return JSON.parse(text); } catch { await keepCorrupt(file); return fallback; }
}

export const writeJson = (file, value) => writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const HOME_PATH = /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/Users\/|\/home\/)[^\\/\s"']+/g;
const KEY_VALUE = /\b([A-Za-z0-9_]*(?:key|token|secret|password|passwd|pwd|auth)[A-Za-z0-9_]*)\s*[:=]\s*["']?(?:(?:bearer|basic)\s+)?[^\s"',;]{6,}/gi;
// Ordinary words that only contain "key" or "auth": keyboard, keyframes, keyword, author, monkey...
const NOT_A_SECRET = /^(?:keyboards?|key_?frames?|keywords?|key_?strokes?|key_?(?:down|up|press)|keynotes?|author(?:s|ed|ing)?|monkeys?|turkey|hockey)$/i;
const LONG_TOKEN = /\b[A-Za-z0-9_-]{40,}\b/g;

/** Remove secrets, email addresses and home-folder paths from text before it is stored. */
export function redact(text) {
  let s = String(text ?? '');
  for (const { re } of SECRET_PATTERNS) s = s.replace(new RegExp(re.source, re.flags), '[redacted-secret]');
  return s
    .replace(KEY_VALUE, (m, k) => (NOT_A_SECRET.test(k) ? m : `${k}=[redacted]`))
    .replace(EMAIL, '[email]')
    .replace(HOME_PATH, '~')
    .replace(LONG_TOKEN, '[token]');
}

/** Redact every string inside a plain object or array. */
export function redactDeep(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v)]));
  return value;
}

/** Stable key for "the same mistake": category plus the summary with numbers, paths and quotes removed. */
export function fingerprint(category, summary) {
  const norm = String(summary ?? '')
    .toLowerCase()
    .replace(/["'`]/g, '')
    .replace(/[a-z]:[\\/][^\s]+|\/[^\s]+\.[a-z]{1,5}/g, ' ')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/[^\p{L}\p{M}#]+/gu, ' ') // letters of every script, so two Hindi or Japanese summaries stay apart
    .trim();
  return createHash('sha1').update(`${category}|${norm}`).digest('hex').slice(0, 12);
}

export function newId(prefix, now = new Date()) {
  return `${prefix}-${now.getTime().toString(36)}-${randomBytes(2).toString('hex')}`;
}

/** Slug safe for a folder name. A name with no Latin letters or digits gets a stable hash, so two such names never share a folder. */
export function slugify(s) {
  const text = String(s ?? '').trim();
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (slug) return slug;
  return /[\p{L}\p{N}]/u.test(text) ? `name-${createHash('sha1').update(text.normalize('NFC')).digest('hex').slice(0, 8)}` : 'untitled';
}
