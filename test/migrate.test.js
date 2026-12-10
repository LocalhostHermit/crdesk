import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateCommand, migrateRepo, migrateSkill, migrateState } from '../lib/migrate.js';
import { DATA_DIR, EARLIER_PLACES, REF_PREFIX } from '../lib/name.js';

const [earlier] = EARLIER_PLACES;
let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const exclude = () => fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');

// A repo with review data saved under the earlier name: data folder, one hidden ref, exclude line.
beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-test-'));
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'base');
  fs.mkdirSync(path.join(repo, earlier.dataDir, 'crs', '001'), { recursive: true });
  fs.writeFileSync(path.join(repo, earlier.dataDir, 'crs', '001', 'cr.json'), '{}');
  git('update-ref', `${earlier.refPrefix}/001/rev-1/head`, 'HEAD');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), `${earlier.dataDir}/\n`);
});

afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

test('migrateRepo moves the data folder, the hidden refs and the exclude line', () => {
  const head = git('rev-parse', 'HEAD');
  migrateRepo(repo);

  assert.ok(fs.existsSync(path.join(repo, DATA_DIR, 'crs', '001', 'cr.json')));
  assert.ok(!fs.existsSync(path.join(repo, earlier.dataDir)));
  assert.equal(git('rev-parse', `${REF_PREFIX}/001/rev-1/head`), head);
  assert.equal(git('for-each-ref', `${earlier.refPrefix}/`), '');
  const lines = exclude().split('\n');
  assert.ok(lines.includes(`${DATA_DIR}/`));
  assert.ok(!lines.includes(`${earlier.dataDir}/`));

  migrateRepo(repo); // a second run changes nothing
  assert.ok(fs.existsSync(path.join(repo, DATA_DIR, 'crs', '001', 'cr.json')));
});

test('migrateRepo leaves earlier data alone when the current places exist', () => {
  fs.mkdirSync(path.join(repo, DATA_DIR));
  git('update-ref', `${REF_PREFIX}/001/rev-1/head`, 'HEAD');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), `${DATA_DIR}/\n`);
  migrateRepo(repo);

  assert.ok(fs.existsSync(path.join(repo, earlier.dataDir, 'crs', '001', 'cr.json')));
  assert.equal(fs.readdirSync(path.join(repo, DATA_DIR)).length, 0);
  assert.notEqual(git('for-each-ref', `${earlier.refPrefix}/`), '');
  // both folders stay ignored
  const lines = exclude().split('\n');
  assert.ok(lines.includes(`${DATA_DIR}/`));
  assert.ok(lines.includes(`${earlier.dataDir}/`));
});

test('migrateState moves the state folder unless the current one exists', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-state-'));
  try {
    const old = path.join(root, 'old');
    const current = path.join(root, 'nested', 'current');
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, 'repos.json'), '[]');
    migrateState([old], current);
    assert.ok(fs.existsSync(path.join(current, 'repos.json')));
    assert.ok(!fs.existsSync(old));

    fs.mkdirSync(old);
    migrateState([old], current);
    assert.ok(fs.existsSync(old));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('migrateCommand relinks the command only when the earlier name points at this hub', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-command-'));
  try {
    const hub = path.join(root, 'hub');
    const other = path.join(root, 'other');
    fs.mkdirSync(hub);
    fs.mkdirSync(other);
    const modules = path.join(root, 'prefix', 'lib', 'node_modules');
    fs.mkdirSync(modules, { recursive: true });
    const calls = [];
    const run = (args) => calls.push(args.join(' '));

    migrateCommand(hub, { prefix: path.join(root, 'prefix'), run }); // not linked at all
    fs.symlinkSync(other, path.join(modules, earlier.name));
    migrateCommand(hub, { prefix: path.join(root, 'prefix'), run }); // linked to another folder
    assert.deepEqual(calls, []);

    fs.rmSync(path.join(modules, earlier.name));
    fs.symlinkSync(hub, path.join(modules, earlier.name));
    const bin = path.join(root, 'prefix', 'bin', earlier.name);
    fs.mkdirSync(path.dirname(bin));
    fs.symlinkSync(path.join(modules, earlier.name, 'bin', 'main.js'), bin);
    migrateCommand(hub, { prefix: path.join(root, 'prefix'), run });
    assert.deepEqual(calls, ['link']);
    assert.ok(!fs.existsSync(path.join(modules, earlier.name)));
    assert.throws(() => fs.lstatSync(bin));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('migrateSkill re-points the old local-review skill link at skills/crdesk', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-skill-'));
  try {
    const hub = path.join(root, 'hub');
    const skills = path.join(root, 'skills');
    fs.mkdirSync(path.join(hub, 'skills', 'crdesk'), { recursive: true });
    fs.mkdirSync(skills);
    migrateSkill(hub, skills); // no link: nothing happens
    assert.deepEqual(fs.readdirSync(skills), []);

    fs.symlinkSync(path.join(root, 'elsewhere', 'skills', 'local-review'), path.join(skills, 'local-review'));
    migrateSkill(hub, skills); // a link to another folder stays
    assert.deepEqual(fs.readdirSync(skills), ['local-review']);

    fs.unlinkSync(path.join(skills, 'local-review'));
    fs.symlinkSync(path.join(hub, 'skills', 'local-review'), path.join(skills, 'local-review')); // dangling, as after the rename
    migrateSkill(hub, skills);
    assert.deepEqual(fs.readdirSync(skills), ['crdesk']);
    assert.equal(fs.readlinkSync(path.join(skills, 'crdesk')), path.join(hub, 'skills', 'crdesk'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
