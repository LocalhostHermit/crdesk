import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dist = new URL('../diffx/dist/guide.mjs', import.meta.url);
const skip = !fs.existsSync(dist) && 'diffx is not built: run npm run build:diffx';

const patch = [
  'diff --git a/new.txt b/new.txt',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/new.txt',
  '@@ -0,0 +1,2 @@',
  '+one',
  '+two',
  'diff --git a/old.txt b/old.txt',
  '--- a/old.txt',
  '+++ b/old.txt',
  '@@ -3,2 +3,3 @@',
  ' keep',
  '+added',
  ' keep too',
  '',
].join('\n');

test('slicePatch: a slice as its own patch, with real line numbers', { skip }, async () => {
  const { buildGuide, slicePatch } = await import(dist.href);
  const guide = buildGuide(patch, '## s\n```show\nfile: new.txt\n```\n```show\nfile: old.txt\nfrom: added\nto: added\n```\n');
  const [whole, part] = guide.steps[0].parts;
  // A new file's old side is empty: its hunk starts at 0, never -1.
  assert.equal(slicePatch(whole).split('\n')[3], '@@ -0,0 +1,2 @@');
  assert.equal(slicePatch(part).split('\n').slice(3).join('\n'), '@@ -3,0 +4,1 @@\n+added\n');
});

test('to / until without from start at the top of the file', { skip }, async () => {
  const { buildGuide } = await import(dist.href);
  const lines = (md) => buildGuide(patch, md).steps[0].parts.map((p) => p.error ?? p.rows.filter((r) => r.t !== 'hunk').map((r) => r.s).join(','));
  assert.deepEqual(lines('## s\n```show\nfile: old.txt\nuntil: keep too\n```\n'), ['keep,added']);
  assert.deepEqual(lines('## s\n```show\nfile: old.txt\nto: added\n```\n'), ['keep,added']);
  assert.deepEqual(lines('## s\n```show\nfile: new.txt\nuntil: one\n```\n'), ['new.txt: nothing before the line containing "one"']);
});


test('stepViewedKey: named by the title; the hash changes only when the shown lines change', { skip }, async () => {
  const { buildGuide, stepViewedKey } = await import(dist.href);
  const key = (p, md) => stepViewedKey(buildGuide(p, md).steps[0]);
  const md = '## Adds a line\nWhy.\n```show\nfile: old.txt\nfrom: added\nto: added\n```\n';
  const first = key(patch, md);
  assert.equal(first.key, 'guide-step:Adds a line');
  assert.match(first.hash, /^s[0-9a-f]+$/);
  // other text in the step, or lines it doesn't show, leave the hash alone
  assert.deepEqual(key(patch, md.replace('Why.', 'Because.')), first);
  assert.deepEqual(key(patch.replace('+one', '+uno'), md), first);
  // a change to a shown line gives a new hash
  assert.notEqual(key(patch.replace('+added', '+added!'), md.replace('from: added\nto: added', 'from: added!\nto: added!')).hash, first.hash);
});
