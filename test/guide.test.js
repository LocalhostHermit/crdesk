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

