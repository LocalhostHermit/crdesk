/*
 * diffx's CommentStore interface, backed by one JSON file per CR (crs/NNN/comments.json).
 * Every change is written to disk before it returns, so comments survive restarts.
 */
import * as data from './datafs.js';

export class FileCommentStore {
  /** `file` is comments.json inside `repo`'s data folder. */
  constructor(file, repo) {
    this.file = file;
    this.repo = repo;
    this.queue = Promise.resolve(); // changes run one at a time
  }

  async read() {
    try {
      return JSON.parse(await data.readFile(this.repo, this.file));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async write(comments) {
    await data.writeAtomic(this.repo, this.file, JSON.stringify(comments, null, 2) + '\n');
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
    });
  }

  update(id, fields) {
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === id);
      if (!comment) return null;
      if (fields.body !== undefined) comment.body = fields.body;
      if (fields.status !== undefined) comment.status = fields.status;
      if (fields.editedAt !== undefined) comment.editedAt = fields.editedAt;
      return comment;
    });
  }

  remove(id) {
    return this.change((comments) => {
      const index = comments.findIndex((c) => c.id === id);
      if (index === -1) return false;
      comments.splice(index, 1);
      return true;
    });
  }

  removeReply(commentId, replyId) {
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === commentId);
      const index = comment?.replies.findIndex((r) => r.id === replyId) ?? -1;
      if (!comment || index < 0) return null;
      comment.replies.splice(index, 1);
      return comment;
    });
  }

  addReply(commentId, reply) {
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === commentId);
      if (!comment) return null;
      comment.replies.push(reply);
      return comment;
    });
  }

  editReply(commentId, replyId, body, editedAt) {
    return this.change((comments) => {
      const comment = comments.find((c) => c.id === commentId);
      const reply = comment?.replies.find((r) => r.id === replyId);
      if (!reply) return null;
      reply.body = body;
      reply.editedAt = editedAt;
      return comment;
    });
  }
}
