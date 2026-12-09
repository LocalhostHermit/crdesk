/*
 * diffx's CommentStore interface, backed by one JSON file per CR (crs/NNN/comments.json).
 * Every change is written to disk before it returns, so comments survive restarts.
 * `onEvent(event)` is called after each change is written (see lib/events.js for the shapes).
 */
import fs from 'node:fs/promises';

export class FileCommentStore {
  constructor(file, onEvent = () => {}) {
    this.file = file;
    this.onEvent = onEvent;
    this.queue = Promise.resolve(); // changes run one at a time
  }

  async read() {
    try {
      return JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async write(comments) {
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(comments, null, 2) + '\n');
    await fs.rename(tmp, this.file);
  }

  // Read, change, write, as one step. `fn` returns the result for the caller; null or false
  // means nothing matched, so nothing is written.
  change(fn) {
    const next = this.queue.then(async () => {
      const comments = await this.read();
      const result = fn(comments);
      if (result !== null && result !== false) await this.write(comments);
      return result;
    });
    this.queue = next.catch(() => {});
    return next;
  }

  getAll() {
    return this.read();
  }

  add(comment) {
    return this.change((comments) => {
      comments.push(comment);
      return comment;
    }).then((c) => {
      this.onEvent({ type: 'comment.added', by: 'user', comment: c.id, file: c.filePath, line: c.lineNumber, body: c.body });
      return c;
    });
  }

  update(id, fields) {
    let before;
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === id);
      if (!comment) return null;
      before = { body: comment.body, status: comment.status };
      if (fields.body !== undefined) comment.body = fields.body;
      if (fields.status !== undefined) comment.status = fields.status;
      return comment;
    }).then((c) => {
      if (c && c.status !== before.status) {
        this.onEvent({ type: c.status === 'resolved' ? 'comment.resolved' : 'comment.reopened', by: 'user', comment: c.id });
      }
      if (c && c.body !== before.body) this.onEvent({ type: 'comment.edited', by: 'user', comment: c.id, body: c.body });
      return c;
    });
  }

  remove(id) {
    return this.change((comments) => {
      const index = comments.findIndex((c) => c.id === id);
      if (index === -1) return false;
      comments.splice(index, 1);
      return true;
    }).then((removed) => {
      if (removed) this.onEvent({ type: 'comment.deleted', by: 'user', comment: id });
      return removed;
    });
  }

  addReply(commentId, reply) {
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === commentId);
      if (!comment) return null;
      comment.replies.push(reply);
      return comment;
    }).then((c) => {
      if (c) {
        this.onEvent({ type: 'comment.replied', by: reply.author === 'user' ? 'user' : 'agent', comment: c.id, body: reply.body });
      }
      return c;
    });
  }
}
