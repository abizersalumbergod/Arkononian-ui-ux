// The app baseline: data, generated tables, and the rule "every project takes all of it, only tasks are filtered".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBaseline, route } from '../scripts/route.mjs';
import { renderBaseline } from '../scripts/build-docs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(read('routing/app-baseline.json'));
const PROJECT_MODULE = 'references/app-baseline.md';

test('ninety-seven items, unique ids, complete rows, existing owner modules', () => {
  assert.equal(data.items.length, 97); // a deliberate number: an item must not vanish unnoticed
  assert.equal(new Set(data.items.map((i) => i.id)).size, data.items.length);
  const groups = new Set(data.groups.map((g) => g.id));
  for (const i of data.items) {
    assert.ok(groups.has(i.id.split('-')[0]), `${i.id}: unknown group`);
    assert.ok(data.when[i.when], `${i.id}: unknown class ${i.when}`);
    for (const k of ['title', 'build', 'check']) assert.ok(i[k]?.length > 2, `${i.id}: missing ${k}`);
    assert.ok(existsSync(path.join(ROOT, 'references', `${i.module}.md`)), `${i.id}: no module ${i.module}`);
    if (i.when === 'scale') assert.ok(i.trigger, `${i.id}: a scale item needs a trigger`);
    for (const p of i.patterns ?? []) assert.doesNotThrow(() => new RegExp(p, 'i'), `${i.id}: ${p}`);
  }
});

test('the Markdown tables hold every item and match the data file', () => {
  const md = read(PROJECT_MODULE);
  for (const i of data.items) assert.ok(md.includes(`| ${i.id} |`), `${i.id} is missing from app-baseline.md`);
  assert.equal(renderBaseline(ROOT).replace(/\r\n/g, '\n'), md);
});

test('every project gets the whole baseline, whatever the route', () => {
  const primaries = new Set();
  for (const prompt of ['Build a SaaS app for invoices', 'Create a landing page for a bakery', 'Build an online store for shoes', 'Create an admin dashboard app for a clinic', 'Make a portfolio website for a photographer', 'Build a 3D product website']) {
    const r = route(prompt);
    primaries.add(r.primary);
    assert.equal(r.scope, 'project', `${prompt}: ${r.scope}`);
    assert.equal(r.baseline.apply, 'all', prompt);
    assert.equal(r.baseline.count, data.items.length, prompt);
    assert.equal(Object.values(r.baseline.due).flat().length, data.items.length, prompt);
    assert.ok(r.modules.includes(PROJECT_MODULE), prompt);
  }
  assert.ok(primaries.size >= 4, `routes covered: ${[...primaries].join(', ')}`);
});

test('single and design tasks get only the items they touch', () => {
  for (const [prompt, scope] of [['Add a contact form to our site', 'single-task'], ['Create an API for my app', 'single-task'], ['Improve the colours and typography of the pricing page', 'design-task']]) {
    const r = route(prompt);
    assert.equal(r.scope, scope, prompt);
    assert.equal(r.baseline.apply, 'touched', prompt);
    assert.ok(r.baseline.items.length > 0 && r.baseline.items.length < data.items.length / 2, `${prompt}: ${r.baseline.items.length}`);
    assert.equal(r.baseline.count, r.baseline.items.length, prompt);
  }
  const form = route('Add a contact form to our site').baseline.items.map((i) => i.title.toLowerCase()).join(' | ');
  assert.match(form, /form/);
  assert.match(form, /validation/);
});

test('each short request from the second list is a task that carries its own item', () => {
  const asks = {
    'SEC-17': 'Add passkeys to my app', 'SEC-18': 'Scan my code for secrets', 'SEC-19': 'Scan uploads for malware', 'SEC-20': 'Sign my container images',
    'SEC-21': 'Rotate the encryption keys', 'SEC-22': 'Give services minimum access', 'SEC-23': 'Add bot detection',
    'RE-17': 'Split reads and writes (CQRS)', 'RE-18': 'Add distributed locks', 'RE-19': 'Shard my database', 'RE-20': 'Limit jobs running at once',
    'RE-21': 'Broadcast WebSocket messages', 'RE-22': 'Put an API gateway in front',
    'OP-11': 'Set an SLO and an error budget', 'OP-12': 'Run chaos tests', 'OP-13': 'Add API contract tests', 'OP-14': 'Use blue-green deployment', 'OP-15': 'Set my RTO and RPO',
    'PF-16': 'Add ETags to my API', 'PF-17': 'Cancel outdated requests', 'PF-18': 'Batch the database writes', 'PF-19': 'Run EXPLAIN ANALYZE on queries',
    'UX-14': 'Add an offline mode', 'UX-15': 'Warn about unsaved changes', 'UX-16': 'Say why a button is disabled', 'UX-17': 'Add a version history', 'UX-18': 'Add a notification inbox',
  };
  assert.equal(Object.keys(asks).length, 27);
  for (const [id, prompt] of Object.entries(asks)) {
    const r = route(prompt);
    assert.notEqual(r.scope, 'project', prompt);
    assert.ok(r.baseline.items?.some((i) => i.id === id), `${prompt}: ${id} missing from ${r.baseline.items?.map((i) => i.id).join(', ')}`);
  }
});

test('the new task words do not turn a project into a task', () => {
  for (const prompt of ['Give me a website for my bakery', 'Use Next.js to build a store', 'Sign up platform for volunteers, build the app', 'Put together a portfolio site', 'Build an app with passkeys and an offline mode']) {
    assert.equal(route(prompt).scope, 'project', prompt);
  }
});

test('a broken baseline is an error, never an empty list', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arkon-baseline-'));
  try {
    const file = async (name, text) => { const f = path.join(dir, name); await writeFile(f, text); return f; };
    const item = { id: 'PF-01', title: 'CDN', module: 'performance' };
    assert.throws(() => loadBaseline(path.join(dir, 'missing.json')), /cannot read/);
    for (const [name, value] of [['empty.json', { items: [] }], ['noid.json', { items: [{ title: 'x' }] }], ['dup.json', { items: [item, item] }]]) {
      const f = await file(name, JSON.stringify(value));
      assert.throws(() => loadBaseline(f), undefined, name);
    }
    await mkdir(path.join(dir, 'routing')); await mkdir(path.join(dir, 'references'));
    await cp(path.join(ROOT, 'routing', 'app-baseline.json'), path.join(dir, 'routing', 'app-baseline.json'));
    await writeFile(path.join(dir, 'references', 'app-baseline.md'), '# no markers\n');
    assert.throws(() => renderBaseline(dir), /markers are missing/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the skill, the build workflows and the agents point at the baseline', () => {
  assert.match(read('SKILL.md'), /app baseline is priority work on every project/i);
  for (const w of ['new-product', 'landing-page', 'dashboard', 'ecommerce', 'cinematic-3d', 'existing-project', 'design-system', 'reverse-engineer-and-build']) assert.ok(read(`workflows/${w}.md`).includes('app-baseline.md'), w);
  const map = JSON.parse(read('routing/agent-map.json'));
  for (const a of ['project-orchestrator', 'component-builder', 'backend-api-engineer', 'database-engineer', 'devops-release-engineer', 'quality-gatekeeper', 'integrator', 'performance-auditor']) {
    assert.ok(read(`agents/${a}.md`).includes('app-baseline.md'), a);
    assert.ok(map.agents.find((x) => x.name === a).modules.includes('app-baseline'), a);
  }
});
