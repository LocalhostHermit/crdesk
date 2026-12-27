import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// sent.ts imports React, which npm run build:diffx installs
const skip = !fs.existsSync(new URL('../diffx/node_modules/react', import.meta.url)) && 'diffx is not installed: run npm run build:diffx';
const load = () => import('../diffx/src/ui/sent.ts');

const comment = (createdAt, replies = []) => ({ id: 'c', status: 'open', createdAt, replies });
const reply = (author, createdAt) => ({ id: `${author}-${createdAt}`, author, createdAt, body: '' });

test('countUnsent: owner messages after the last send count, unless the agent replied after them', { skip }, async () => {
  const { countUnsent } = await load();
  // never sent, and the agent read and answered it anyway
  assert.equal(countUnsent([comment(10, [reply('agent', 20)])], null), 0);
  // never sent, no answer
  assert.equal(countUnsent([comment(10)], null), 1);
  // the owner wrote again after the agent's answer: only that reply is unsent
  assert.equal(countUnsent([comment(10, [reply('agent', 20), reply('user', 30)])], null), 1);
  // a reply without an author is the agent's
  assert.equal(countUnsent([comment(10, [{ id: 'r', createdAt: 20, body: '' }])], null), 0);
  // sent at 15: the comment went with it, the later reply didn't
  assert.equal(countUnsent([comment(10, [reply('user', 20)])], 15), 1);
  // resolved threads don't count
  assert.equal(countUnsent([{ ...comment(10), status: 'resolved' }], null), 0);
});
