#!/usr/bin/env node
/*
 * Builds crdesk as a single executable (Node's single executable applications, with the built-in
 * virtual file system) from a release tree: the folder scripts/package.sh packs.
 *
 *   node scripts/build-binary.mjs --tree DIR --node NODE_BINARY --out FILE
 *
 * NODE_BINARY is the Node the executable is built on, for any platform; it must be the same
 * version as the Node running this script (26.9 or newer). Adding crdesk to Node breaks Node's
 * code signature, and Apple Silicon Macs won't run a program without a valid one. An ad hoc
 * signature is enough (no Apple Developer ID): on a Mac this signs the macOS executable with
 * `codesign --sign -`, elsewhere it says to.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import zlib from 'node:zlib';

// What runs: the same files the release tarball has, less the docs for people and the sources.
const KEEP = ['package.json', 'LICENSE', 'bin', 'lib', 'docs', 'skills', 'node_modules', 'diffx/package.json', 'diffx/dist'];

// A Mach-O binary (macOS) starts with one of these magic numbers.
function isMacBinary(file) {
  const head = Buffer.alloc(4);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  return [0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca].includes(head.readUInt32BE(0));
}

const { values } = parseArgs({ options: { tree: { type: 'string' }, node: { type: 'string' }, out: { type: 'string' } } });
if (!values.tree || !values.node || !values.out) {
  console.error('usage: node scripts/build-binary.mjs --tree DIR --node NODE_BINARY --out FILE');
  process.exit(1);
}
const tree = path.resolve(values.tree);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'crdesk-binary-'));
try {
  const files = [];
  const walk = (rel) => {
    const abs = path.join(tree, rel);
    const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const entry of fs.readdirSync(abs).sort()) walk(path.join(rel, entry));
    else if (stat.isFile()) files.push([abs, `app/${rel.split(path.sep).join('/')}`]);
  };
  for (const rel of KEEP) walk(rel);
  if (!files.some(([, name]) => name === 'app/diffx/dist/server.mjs')) throw new Error(`${tree} has no diffx/dist/server.mjs: build it first`);
  await pipeline(zlib.zipFiles(files), fs.createWriteStream(path.join(work, 'app.zip')));

  // The entry point sits at the root of the virtual file system; the app is under app/.
  fs.writeFileSync(path.join(work, 'main.mjs'), "await import('./app/bin/main.js');\n");
  fs.writeFileSync(path.join(work, 'sea.json'), JSON.stringify({
    main: 'main.mjs',
    mainFormat: 'module',
    executable: path.resolve(values.node),
    output: path.resolve(values.out),
    useVfs: true,
    vfsArchive: 'app.zip',
    disableExperimentalSEAWarning: true,
  }));
  fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
  execFileSync(process.execPath, ['--build-sea', 'sea.json'], { cwd: work, stdio: 'inherit' });
  if (isMacBinary(values.node)) {
    if (process.platform === 'darwin') execFileSync('codesign', ['--sign', '-', '--force', path.resolve(values.out)], { stdio: 'inherit' });
    else console.log(`${values.out} is for macOS: sign it on a Mac (codesign --sign - ${values.out}) before it can run`);
  }
  console.log(`${values.out}: ${files.length} files, ${(fs.statSync(values.out).size / 1e6).toFixed(0)} MB`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
