import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisions, watchLine } from '../lib/decisions.js';

test('decisions reads each data event of a stream, across chunk boundaries, and skips comments', async () => {
  const text = ': connected\n\ndata: {"cr":"007","state":"changes","revision":2,"sent":true}\n\n: keepalive\n\ndata: {"cr":"008","state":"approved","revision":1,"sent":false}\n\n';
  const chunks = [text.slice(0, 30), text.slice(30, 77), text.slice(77)].map((t) => new TextEncoder().encode(t));
  const got = [];
  for await (const d of decisions(chunks)) got.push(d);
  assert.deepEqual(got, [
    { cr: '007', state: 'changes', revision: 2, sent: true },
    { cr: '008', state: 'approved', revision: 1, sent: false },
  ]);
});

test('watchLine says what the owner did and where the comments are', () => {
  const base = 'http://127.0.0.1:39700/r/x/';
  assert.equal(watchLine({ cr: '008', state: 'approved', revision: 1 }, base), 'crdesk: the owner approved CR-008 (revision 1).');
  assert.match(watchLine({ cr: '007', state: 'changes', revision: 2, sent: true }, base), /sent more comments on CR-007 \(revision 2\)\. Read them: curl -s http:\/\/127\.0\.0\.1:39700\/r\/x\/cr\/007\/api\/comments$/);
  assert.match(watchLine({ cr: '007', state: 'changes', revision: 2, sent: false }, base), /requested changes on CR-007/);
  assert.match(watchLine({ cr: '007', state: 'chat', revision: 2, sent: false }, base), /wrote to you in CR-007's chat \(revision 2\)\. Read it and answer there: curl -s http:\/\/127\.0\.0\.1:39700\/r\/x\/cr\/007\/api\/chat$/);
  assert.match(watchLine({ cr: '007', state: 'changes', revision: 2, sent: false, thread: 'a.txt:2' }, base), /sent you a comment on CR-007 \(revision 2\), at a\.txt:2\. Read it: curl -s /);
  assert.equal(
    watchLine({ cr: '006', state: 'cancelled', revision: 3, sent: false, base: '0123456789abcdef0123' }, base),
    'crdesk: CR-006 was cancelled. Move any CRs stacked on it onto its base 0123456789ab (git rebase --onto 0123456789ab <its head> <branch>) and add a revision to each with the new base.',
  );
});
