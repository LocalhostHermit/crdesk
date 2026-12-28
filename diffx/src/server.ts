import { readFile } from 'node:fs/promises'
import { join, extname, resolve } from 'node:path'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { repoDir, getGitDiff, getCustomGitDiff, getRepoName, getBranchName, getFileContent, getBlobContent, getWorktreeFileContent, isImageFile, getTabSizeForFiles, getUntrackedFilePaths } from './git.js'
import { loadSettings, saveSettings } from './settings.js'
import { InMemoryCommentStore } from './comments.js'
import type { CommentStore } from './comments.js'
import { isSafePath } from './path.js'
import { canDelete, canEdit } from './editable.js'
import type { BinaryFileInfo } from './types.js'

// What /api/file-content serves: images only, the page shows them with <img>.
const IMAGE_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
}
// An SVG opened on its own runs its scripts on the review page's origin: these stop that.
const FILE_CONTENT_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
}

/** Both paths of every file in the diff (old and new differ for a rename). */
function diffPaths(patch: string): Set<string> {
  const paths = new Set<string>()
  for (const line of patch.split('\n')) {
    const match = line.match(/^(?:---|\+\+\+) [ab]\/([^\t\r\n]+)$/)
    if (match) paths.add(match[1])
    const binary = line.match(/^Binary files (?:a\/(.+?)|\/dev\/null) and (?:b\/(.+?)|\/dev\/null) differ$/)
    if (binary) for (const p of binary.slice(1)) if (p) paths.add(p)
  }
  return paths
}

function parseFilePaths(patch: string): string[] {
  const paths = new Set<string>()
  for (const line of patch.split('\n')) {
    const match = line.match(/^diff --git a\/.+ b\/(.+)$/)
    if (match) paths.add(match[1])
  }
  return [...paths]
}

function parseBinaryFiles(patch: string, untrackedFiles?: Set<string>): BinaryFileInfo[] {
  const binaryFiles: BinaryFileInfo[] = []
  const lines = patch.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.startsWith('Binary files ') || !line.includes(' differ')) continue

    // Find the file path from the preceding diff --git line
    let filePath = ''
    for (let j = i - 1; j >= 0; j--) {
      const match = lines[j].match(/^diff --git a\/.+ b\/(.+)$/)
      if (match) {
        filePath = match[1]
        break
      }
    }
    if (!filePath) continue

    // Determine change type from surrounding lines
    let changeType: BinaryFileInfo['type'] = 'changed'
    for (let j = i - 1; j >= 0; j--) {
      if (lines[j].startsWith('diff --git')) break
      if (lines[j].startsWith('new file mode')) {
        changeType = 'added'
        break
      }
      if (lines[j].startsWith('deleted file mode')) {
        changeType = 'deleted'
        break
      }
    }

    if (changeType === 'added' && untrackedFiles?.has(filePath)) {
      changeType = 'untracked'
    }
    binaryFiles.push({ path: filePath, type: changeType })
  }
  return binaryFiles
}

function diffContainsFileVersion(patch: string, path: string, oldOid: string, newOid: string): boolean {
  for (const chunk of patch.split(/^(?=diff --git )/m)) {
    // Match the new-file path from the `+++ b/<path>` header (as the client
    // does); the `diff --git` line is ambiguous for paths containing ` b/`.
    const nameMatch = chunk.match(/^\+\+\+ [ab]\/([^\t\r\n]+)/m)
    if (!nameMatch || nameMatch[1].trim() !== path) continue
    const indexMatch = chunk.match(/^index ([0-9a-f]+)\.\.([0-9a-f]+)/m)
    if (indexMatch && indexMatch[1] === oldOid && indexMatch[2] === newOid) return true
  }
  return false
}

/**
 * `options.cwd` runs git there; `options.sentAt` says when the owner's comments were last sent to
 * the agent (ms, or null), so a sent comment or reply can't be deleted.
 */
export function createApp(
  clientDir: string,
  customDiffArgs?: string[],
  commentStore?: CommentStore,
  options: { cwd?: string; sentAt?: () => Promise<number | null> } = {},
) {
  const app = new Hono()
  if (options.cwd) {
    const cwd = options.cwd
    app.use('*', (c, next) => repoDir.run(cwd, next))
  }
  const isCustomMode = !!customDiffArgs
  // The hub passes a CR as one `A..B` argument: whole files (images) are read from those commits.
  const rangeMatch = customDiffArgs?.length === 1 ? /^([^.\s]+)\.\.([^.\s]+)$/.exec(customDiffArgs[0]) : null
  const fileRange = rangeMatch ? { old: rangeMatch[1], new: rangeMatch[2] } : undefined
  const store = commentStore ?? new InMemoryCommentStore()
  const viewedFiles = new Map<string, string>()

  app.get('/api/diff', (c) => {
    let patch: string
    const staged = c.req.query('staged') === 'true'
    const untracked = c.req.query('untracked') === 'true'
    if (isCustomMode) {
      patch = getCustomGitDiff(customDiffArgs)
    } else {
      patch = getGitDiff({ staged, untracked })
    }
    const repoName = getRepoName()
    const branch = getBranchName()
    const untrackedFiles = untracked ? getUntrackedFilePaths() : []
    const untrackedSet = new Set(untrackedFiles)
    const binaryFiles = parseBinaryFiles(patch, untrackedSet)
    const filePaths = parseFilePaths(patch)
    const tabSizeMap = getTabSizeForFiles(filePaths)
    return c.json({ patch, repoName, branch, customMode: isCustomMode, binaryFiles, tabSizeMap, untrackedFiles })
  })

  // A CR's range never changes, so its paths are read once.
  let rangePaths: Set<string> | null = null
  const pathsInDiff = () => {
    if (!isCustomMode) return diffPaths(getGitDiff({ staged: true, untracked: true }))
    rangePaths ??= diffPaths(getCustomGitDiff(customDiffArgs))
    return rangePaths
  }

  // An image in the diff, either side, for the page's previews. Nothing else in the repo.
  app.get('/api/file-content', (c) => {
    const path = c.req.query('path')
    const version = c.req.query('version') as 'old' | 'new'
    if (!path || (version !== 'old' && version !== 'new')) {
      return c.json({ error: 'Missing path or version' }, 400)
    }
    const contentType = IMAGE_TYPES[extname(path).toLowerCase()]
    if (!contentType || !pathsInDiff().has(path)) {
      return c.json({ error: 'File not found' }, 404)
    }
    const content = getFileContent(path, version, fileRange)
    if (!content) {
      return c.json({ error: 'File not found' }, 404)
    }
    return new Response(new Uint8Array(content), {
      headers: { 'Content-Type': contentType, ...FILE_CONTENT_HEADERS },
    })
  })

  // Full old/new file contents for a diffed file, so the client can build a
  // non-partial diff that supports expanding context around hunks.
  // `oldOid`/`newOid` are blob ids from the patch's `index` line. The diff is
  // regenerated and the requested oids must match its `index` line for the
  // requested path: this keeps arbitrary repository blobs unreachable, and
  // rejects requests whose patch no longer matches the worktree (git recomputes
  // the worktree blob hash on every diff, so any edit changes the new oid).
  app.get('/api/file-versions', (c) => {
    const path = c.req.query('path')
    const oldOid = c.req.query('oldOid')
    const newOid = c.req.query('newOid')
    if (!path || !oldOid || !newOid) {
      return c.json({ error: 'Missing path or oids' }, 400)
    }
    const staged = c.req.query('staged') === 'true'
    const untracked = c.req.query('untracked') === 'true'
    const patch = isCustomMode ? getCustomGitDiff(customDiffArgs) : getGitDiff({ staged, untracked })
    if (!diffContainsFileVersion(patch, path, oldOid, newOid)) {
      return c.json({ error: 'File version not in current diff' }, 404)
    }
    // A zero oid is git's `/dev/null` — an absent side (creation/deletion), so
    // its content is empty. A non-zero oid that is missing from the object
    // database is the worktree blob of an unstaged change (git computes its
    // hash without storing it), so fall back to reading the worktree.
    const oldContent = /^0+$/.test(oldOid) ? '' : getBlobContent(oldOid)
    const newContent = /^0+$/.test(newOid) ? '' : getBlobContent(newOid) ?? getWorktreeFileContent(path)
    if (oldContent == null || newContent == null) {
      return c.json({ error: 'Content unavailable' }, 404)
    }
    return c.json({ old: oldContent, new: newContent })
  })

  app.get('/api/settings', (c) => {
    return c.json(loadSettings())
  })

  app.put('/api/settings', async (c) => {
    const body = await c.req.json()
    const settings = saveSettings(body)
    return c.json(settings)
  })

  app.get('/api/viewed', (c) => {
    return c.json(Object.fromEntries(viewedFiles))
  })

  app.put('/api/viewed', async (c) => {
    const { filePath, viewed, contentHash } = await c.req.json<{ filePath: string; viewed: boolean; contentHash?: string }>()
    if (viewed) {
      if (typeof contentHash !== 'string' || contentHash.length === 0) {
        return c.json({ error: 'non-empty contentHash required when marking viewed' }, 400)
      }
      viewedFiles.set(filePath, contentHash)
    } else {
      viewedFiles.delete(filePath)
    }
    return c.json({ ok: true })
  })

  app.get('/api/comments', async (c) => {
    const comments = await store.getAll()
    return c.json(comments)
  })

  app.post('/api/comments', async (c) => {
    const body = await c.req.json()
    const comment = {
      id: crypto.randomUUID(),
      filePath: body.filePath,
      side: body.side,
      lineNumber: body.lineNumber,
      ...(Number.isInteger(body.startLineNumber) && body.startLineNumber > 0 &&
        (body.startSide === 'deletions' || body.startSide === 'additions') && body.startSide !== body.side
        ? { startLineNumber: body.startLineNumber, startSide: body.startSide }
        : Number.isInteger(body.startLineNumber) && body.startLineNumber < body.lineNumber
          ? { startLineNumber: body.startLineNumber }
          : {}),
      lineContent: body.lineContent,
      body: body.body,
      status: 'open' as const,
      createdAt: Date.now(),
      replies: [],
    }
    const created = await store.add(comment)
    return c.json(created, 201)
  })

  app.put('/api/comments/:id', async (c) => {
    const id = c.req.param('id')
    const { body, status } = await c.req.json()
    if (status !== undefined && status !== 'open' && status !== 'resolved') {
      return c.json({ error: 'status must be "open" or "resolved"' }, 400)
    }
    let editedAt: number | undefined
    if (body !== undefined) {
      if (typeof body !== 'string' || !body.trim()) return c.json({ error: 'body must be non-empty text' }, 400)
      const comment = (await store.getAll()).find((x) => x.id === id)
      if (!comment) return c.json({ error: 'Comment not found' }, 404)
      if (!canEdit(comment)) return c.json({ error: 'the agent has replied: reply instead' }, 409)
      editedAt = Date.now()
    }
    const updated = await store.update(id, { body, status, editedAt })
    if (!updated) return c.json({ error: 'Comment not found' }, 404)
    return c.json(updated)
  })

  app.post('/api/comments/:id/replies', async (c) => {
    const commentId = c.req.param('id')
    const { body, author } = await c.req.json()
    if (author !== undefined && author !== 'user' && author !== 'agent') {
      return c.json({ error: 'author must be "user" or "agent"' }, 400)
    }
    const reply = {
      id: crypto.randomUUID(),
      body,
      createdAt: Date.now(),
      author: author ?? 'agent',
    }
    const updated = await store.addReply(commentId, reply)
    if (!updated) return c.json({ error: 'Comment not found' }, 404)
    return c.json(updated)
  })

  app.put('/api/comments/:id/replies/:replyId', async (c) => {
    const { id, replyId } = c.req.param()
    const { body } = await c.req.json()
    if (typeof body !== 'string' || !body.trim()) return c.json({ error: 'body must be non-empty text' }, 400)
    const comment = (await store.getAll()).find((x) => x.id === id)
    if (!comment?.replies.some((r) => r.id === replyId)) return c.json({ error: 'Reply not found' }, 404)
    if (!canEdit(comment, replyId)) return c.json({ error: "only your own replies, before the agent's next reply" }, 409)
    const updated = await store.editReply(id, replyId, body, Date.now())
    if (!updated) return c.json({ error: 'Reply not found' }, 404)
    return c.json(updated)
  })

  const DELETE_REFUSED = "only your own comments and replies that the agent hasn't been sent, and a comment only while it has no replies"

  app.delete('/api/comments/:id', async (c) => {
    const id = c.req.param('id')
    const comment = (await store.getAll()).find((x) => x.id === id)
    if (!comment) return c.json({ error: 'Comment not found' }, 404)
    if (!canDelete(comment, undefined, await options.sentAt?.())) return c.json({ error: DELETE_REFUSED }, 409)
    const removed = await store.remove(id)
    if (!removed) return c.json({ error: 'Comment not found' }, 404)
    return c.json({ ok: true })
  })

  app.delete('/api/comments/:id/replies/:replyId', async (c) => {
    const { id, replyId } = c.req.param()
    const comment = (await store.getAll()).find((x) => x.id === id)
    if (!comment?.replies.some((r) => r.id === replyId)) return c.json({ error: 'Reply not found' }, 404)
    if (!canDelete(comment, replyId, await options.sentAt?.())) return c.json({ error: DELETE_REFUSED }, 409)
    const updated = await store.removeReply(id, replyId)
    if (!updated) return c.json({ error: 'Reply not found' }, 404)
    return c.json(updated)
  })

  app.get('/*', async (c) => {
    let filePath = c.req.path
    if (filePath === '/') filePath = '/index.html'

    const relativePath = filePath.slice(1)
    if (!isSafePath(relativePath, clientDir)) {
      return c.text('Forbidden', 403)
    }
    const fullPath = resolve(clientDir, relativePath)
    try {
      const content = await readFile(fullPath)
      const ext = extname(fullPath)
      const contentType = MIME_TYPES[ext] || 'application/octet-stream'
      // Files under assets/ have a content hash in their name and never change; pages are checked
      // with the server on every load, so a new build shows up at once.
      const cacheControl = relativePath.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
      return new Response(content, {
        headers: { 'Content-Type': contentType, 'Cache-Control': cacheControl },
      })
    } catch {
      const indexContent = await readFile(join(clientDir, 'index.html'))
      return new Response(indexContent, {
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' },
      })
    }
  })

  return app
}

export function startServer(options: {
  port: number
  host: string
  clientDir: string
  customDiffArgs?: string[]
}): Promise<{ port: number }> {
  const app = createApp(options.clientDir, options.customDiffArgs)

  return new Promise((resolve) => {
    const server = serve({
      fetch: app.fetch,
      port: options.port,
      hostname: options.host,
    }, (info) => {
      resolve({ port: info.port })
    })
  })
}
export { loadSettings, saveSettings } from './settings.js'
