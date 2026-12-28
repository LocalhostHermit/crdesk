/*
 * Reads and writes inside a repo's review data folder. The folder can arrive in a commit, so a
 * path through it may be a symlink pointing anywhere. Every path here is checked first: no part
 * of it below the repo may be a symlink. Temp files get random names and are created only if the
 * name is free, so a planted file or link at that name can't be written through.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export class LinkError extends Error {
  constructor(file) {
    super(`refusing to use ${file}: it goes through a symlink`);
    this.code = 'ELINK';
  }
}

/** Throws LinkError if any part of `file` below `repo` is a symlink. Parts that don't exist are fine. */
export async function noLinks(repo, file) {
  const parts = path.relative(repo, file).split(path.sep);
  if (parts[0] === '..' || path.isAbsolute(parts[0])) throw new LinkError(file);
  let at = repo;
  for (const part of parts) {
    at = path.join(at, part);
    let stat;
    try {
      stat = await fs.lstat(at);
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw err;
    }
    if (stat.isSymbolicLink()) throw new LinkError(file);
  }
}

export async function readFile(repo, file) {
  await noLinks(repo, file);
  return fs.readFile(file, 'utf8');
}

export async function readdir(repo, dir) {
  await noLinks(repo, dir);
  return fs.readdir(dir);
}

export async function mkdir(repo, dir, options) {
  await noLinks(repo, dir);
  return fs.mkdir(dir, options);
}

/** Write through a fresh temp file and rename it over `file`, which replaces a link rather than following it. */
export async function writeAtomic(repo, file, data) {
  await noLinks(repo, path.dirname(file));
  const tmp = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data, { flag: 'wx' });
  await fs.rename(tmp, file);
}
