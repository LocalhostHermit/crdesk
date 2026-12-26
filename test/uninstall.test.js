import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addAiderRead } from '../lib/install.js';
import { removeAiderRead, uninstallPlan } from '../lib/uninstall.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uninstall-test-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('aider: uninstall takes the guide back out of read:', () => {
  const g = '/g.md';
  assert.equal(removeAiderRead('read:\n    - a.md\n    - "/g.md"\nmodel: x\n', g), 'read:\n    - a.md\nmodel: x\n');
  assert.equal(removeAiderRead('model: x\nread:\n  - "/g.md"\n', g), 'model: x\n', 'an emptied read: goes too');
  assert.equal(removeAiderRead('read: [a.md, "/g.md"]\n', g), 'read: [a.md]\n');
  assert.equal(removeAiderRead('read: ["/g.md"]\n', g), '');
  assert.equal(removeAiderRead('read:\n  - a.md\n', g), null, 'not there');
  assert.equal(removeAiderRead('read: |\n  "/g.md"\n', g), null, 'written another way');
  for (const t of ['', 'model: x\n', 'read:\n    - a.md\nmodel: x\n', 'read: [a.md]\n']) assert.equal(removeAiderRead(addAiderRead(t, g), g), t);
});

test('uninstall plans to edit the Aider config and the Windows PATH it added to', () => {
  const home = fs.mkdtempSync(path.join(tmp, 'plan-'));
  const conf = path.join(home, '.aider.conf.yml');
  fs.writeFileSync(conf, 'read:\n  - a.md\n  - "/g.md"\n');
  const base = { installed: [], pluginDir: path.join(home, 'none'), install: 'binary', exe: path.join(home, 'bin', 'x.exe'), hubDir: home, stateDir: path.join(home, 'none'), repos: [], purge: false, aiderConfig: conf, aiderGuide: '/g.md' };
  const steps = uninstallPlan({ ...base, userPath: `C:\\a;${path.join(home, 'BIN')}` });
  assert.deepEqual(steps.find((s) => s.kind === 'aider'), { kind: 'aider', path: conf, text: 'read:\n  - a.md\n' });
  assert.deepEqual(steps.find((s) => s.kind === 'path'), { kind: 'path', path: path.join(home, 'bin') }, 'PATH entries match without case');
  assert.equal(uninstallPlan({ ...base, userPath: 'C:\\a' }).find((s) => s.kind === 'path'), undefined);
  assert.equal(uninstallPlan(base).find((s) => s.kind === 'path'), undefined, 'not on Windows');
  const win = 'C:\\hub\\docs\\agent-guide.md';
  fs.writeFileSync(conf, addAiderRead('model: x\n', win));
  assert.deepEqual(uninstallPlan({ ...base, aiderGuide: win }).find((s) => s.path === conf), { kind: 'aider', path: conf, text: 'model: x\n' }, 'a Windows path, written with its backslashes doubled');
  fs.writeFileSync(conf, 'read: |\n  "/g.md"\n');
  assert.equal(uninstallPlan(base).find((s) => s.path === conf).kind, 'note', 'a list it does not edit is left to the owner');
});
