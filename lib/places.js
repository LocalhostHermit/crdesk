/*
 * Where each comment of a CR sits in its latest revision. A comment is written on the revision
 * that was latest when it was made; its line numbers are carried through git's diff from that
 * revision to the latest one. A line in an unchanged part moves by the lines added or removed above
 * it. A line inside a rewritten part goes to the line that replaced it most like it (by position
 * when none is alike), marked changed. A line whose part was deleted is outdated.
 * Additions-side lines follow the heads, and deletions-side lines follow the bases.
 */
import { fileDiff } from './git.js';

/**
 * The hunks of a -U0 diff: [oldStart, oldCount, newStart, newCount, oldLines, newLines] each, with
 * the text of the removed and added lines.
 */
function hunks(patch) {
  const out = [];
  let hunk = null;
  for (const text of patch.split('\n')) {
    const m = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (m) {
      hunk = [Number(m[1]), m[2] === undefined ? 1 : Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4]), [], []];
      out.push(hunk);
    } else if (hunk && text.startsWith('-')) hunk[4].push(text.slice(1));
    else if (hunk && text.startsWith('+')) hunk[5].push(text.slice(1));
  }
  return out;
}

/** How alike two lines are, 0 to 1: the share of their letter pairs they have in common. */
function likeness(x, y) {
  const pairs = (s) => {
    const t = s.trim().toLowerCase();
    const out = new Map();
    for (let i = 0; i < t.length - 1; i++) out.set(t.slice(i, i + 2), (out.get(t.slice(i, i + 2)) ?? 0) + 1);
    return out;
  };
  const a = pairs(x);
  const b = pairs(y);
  let shared = 0;
  let total = 0;
  for (const n of a.values()) total += n;
  for (const n of b.values()) total += n;
  for (const [k, n] of a) shared += Math.min(n, b.get(k) ?? 0);
  return total === 0 ? (x.trim() === y.trim() ? 1 : 0) : (2 * shared) / total;
}

/**
 * `line` carried through the hunks: { line, changed } with its new number, or null if a hunk
 * deleted it. In a -U0 hunk "-a,b +c,d", old lines a..a+b-1 became new lines c..c+d-1; with b = 0
 * the new lines are inserted after old line a, and with d = 0 the old lines are removed after new
 * line c.
 */
export function carry(line, list) {
  let shift = 0;
  for (const [a, b, c, d, removed, added] of list) {
    const oldFirst = b === 0 ? a + 1 : a;
    const oldAfter = b === 0 ? a + 1 : a + b;
    const newAfter = d === 0 ? c + 1 : c + d;
    if (line < oldFirst) break;
    if (line < oldAfter) {
      if (d === 0) return null;
      const old = removed[line - a] ?? '';
      let best = Math.min(line - a, d - 1);
      let score = 0;
      for (const [i, text] of added.entries()) {
        const s = likeness(old, text);
        if (s > score) [best, score] = [i, s];
      }
      return { line: c + best, changed: true };
    }
    shift = newAfter - oldAfter;
  }
  return { line: line + shift, changed: false };
}

/** The revision that was latest when `createdAt` (ms) happened: the last one made by then. */
function revisionAt(cr, createdAt) {
  let found = cr.revisions[0];
  for (const rev of cr.revisions) if (Date.parse(rev.createdAt) <= createdAt) found = rev;
  return found;
}

/**
 * { [comment id]: { side, lineNumber, startLineNumber?, changed?, outdated? } } for the latest revision.
 * A comment whose diff git can't give (a commit that no longer exists) is left out, so the page
 * falls back to matching its text.
 */
export async function commentPlaces(repo, cr, comments) {
  const latest = cr.revisions.at(-1);
  const cache = new Map();
  const hunksFor = (from, to, file) => {
    const key = `${from} ${to} ${file}`;
    if (!cache.has(key)) cache.set(key, fileDiff(repo, from, to, file).then(hunks));
    return cache.get(key);
  };
  const follow = async (rev, side, file, line) => {
    const [from, to] = side === 'additions' ? [rev.head, latest.head] : [rev.base, latest.base];
    if (from === to) return { line, changed: false };
    return carry(line, await hunksFor(from, to, file));
  };

  const places = {};
  for (const c of comments) {
    const rev = revisionAt(cr, c.createdAt);
    try {
      const end = await follow(rev, c.side, c.filePath, c.lineNumber);
      const startSide = c.startSide ?? c.side;
      const start = c.startLineNumber === undefined ? undefined : await follow(rev, startSide, c.filePath, c.startLineNumber);
      if (end === null || start === null) {
        places[c.id] = { side: c.side, lineNumber: c.lineNumber, startLineNumber: c.startLineNumber, outdated: true };
      } else {
        places[c.id] = {
          side: c.side,
          lineNumber: end.line,
          ...(start === undefined ? {} : { startLineNumber: Math.min(start.line, end.line) }),
          ...(end.changed || start?.changed ? { changed: true } : {}),
        };
      }
    } catch {
      // the commit is gone: no place, the page matches the comment's text instead
    }
  }
  return places;
}
