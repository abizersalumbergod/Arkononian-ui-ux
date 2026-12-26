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

test('seventy items, unique ids, complete rows, existing owner modules', () => {
  assert.equal(data.items.length, 70);
  assert.equal(new Set(data.items.map((i) => i.id)).size, 70);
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
    assert.equal(r.baseline.count, 70, prompt);
    assert.equal(Object.values(r.baseline.due).flat().length, 70, prompt);
    assert.ok(r.modules.includes(PROJECT_MODULE), prompt);
  }
  assert.ok(primaries.size >= 4, `routes covered: ${[...primaries].join(', ')}`);
});

test('single and design tasks get only the items they touch', () => {
  for (const [prompt, scope] of [['Add a contact form to our site', 'single-task'], ['Create an API for my app', 'single-task'], ['Improve the colours and typography of the pricing page', 'design-task']]) {
    const r = route(prompt);
    assert.equal(r.scope, scope, prompt);
    assert.equal(r.baseline.apply, 'touched', prompt);
    assert.ok(r.baseline.items.length > 0 && r.baseline.items.length < 70, `${prompt}: ${r.baseline.items.length}`);
    assert.equal(r.baseline.count, r.baseline.items.length, prompt);
  }
  const form = route('Add a contact form to our site').baseline.items.map((i) => i.title.toLowerCase()).join(' | ');
  assert.match(form, /form/);
  assert.match(form, /validation/);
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
