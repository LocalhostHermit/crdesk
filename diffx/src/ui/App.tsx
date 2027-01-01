import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { Resizable } from 'react-resizable'
import { parsePatchFiles } from '@pierre/diffs'
import { Virtualizer } from '@pierre/diffs/react'
import type { FileDiffMetadata } from '@pierre/diffs'
import type { ReviewComment } from '../types'
import { useDiff } from './hooks/useDiff'
import { useComments } from './hooks/useComments'
import { useSettings } from './hooks/useSettings'
import { useViewed } from './hooks/useViewed'
import { buildGuide, stepViewedKey, uncoveredLines } from '../guide'
import { useFullDiffs, fileKey } from './hooks/useFullDiffs'
import { Toolbar } from './components/Toolbar'
import { DiffViewer } from './components/DiffViewer'
import { FileTree } from './components/FileTree'
import { CommentTracker } from './components/CommentTracker'
import { DescriptionPanel, type PanelTab } from './components/DescriptionPanel'
import { GuideView } from './components/GuideView'
import { GuideContents } from './components/GuideContents'
import { ViewControls } from './components/ViewControls'
import { ScrollTop } from './components/ScrollTop'
import { UpdateToast } from './components/UpdateToast'
import { RevisionToast } from './components/RevisionToast'
import { useNarrow } from './useNarrow'
import { useGuide } from './hooks/useGuide'
import { Tour, TourWelcome } from './tour/Tour'
import { useTour } from './tour/useTour'
import { crTourSteps } from './tour/crTour'
import { useDescription } from './hooks/useDescription'
import { useViews } from './hooks/useViews'
import { useReview } from './hooks/useReview'
import { SendThread, SentAt, ThreadSent, countForAgent, countUnsent } from './sent'
import { SidebarStorage } from './sidebarStorage'
import { lineText, placeComment, type Placement, type PlacedComment } from './commentPlacement'
import { useCommentPlaces } from './hooks/useCommentPlaces'

function useWindowSize({ factor }: { factor: number }) {
  const compute = () => Math.round(window.innerWidth * factor)

  const [size, setSize] = useState(compute)

  useEffect(() => {
    const handleResize = () => setSize(compute())
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [factor])

  return size
}

export function App() {
  const { settings, loaded, updateSettings } = useSettings()
  const { patch, repoName, branch, customMode, binaryFiles, tabSizeMap, untrackedFiles, revision: diffRevision, loading, error } = useDiff({
    staged: settings.staged,
    untracked: settings.untracked,
  })
  const { comments, addComment, removeComment, replyToComment, resolveComment, reopenComment, editComment } =
    useComments()
  const description = useDescription()
  const views = useViews()
  const { review, decide, setCancelled } = useReview(diffRevision)
  // Marks on comments not yet sent to the agent; none on a shipped CR or an older revision.
  const sentAt = review && !review.shipped && !review.cancelled && review.canDecide ? (review.sentAt ? Date.parse(review.sentAt) : null) : undefined
  const threadSent = useMemo(
    () => Object.fromEntries(Object.entries(review?.threadSentAt ?? {}).map(([id, at]) => [id, Date.parse(at)])),
    [review?.threadSentAt],
  )
  const unsent = sentAt === undefined ? 0 : countUnsent(comments, sentAt, threadSent)
  const sendThread = useCallback((id: string) => decide('thread', id), [decide])
  const forAgent = sentAt === undefined ? 0 : countForAgent(comments)

  useEffect(() => {
    document.title = review ? `CR-${review.cr} · ${review.title} · crdesk` : repoName ? `${repoName} · crdesk` : 'crdesk'
  }, [review, repoName])
  const readOnly = views?.find((v) => v.current)?.comments === false
  // The agent added a revision after the diff loaded: the page keeps showing the one it has.
  const newerRevision = !readOnly && review !== null && diffRevision !== null && review.latest > diffRevision
  // The revision list is refreshed from the hub, so it names the newer revision as the latest;
  // the entry for this page says which revision it shows until it's reloaded.
  const shownViews =
    newerRevision && views
      ? views.map((v) => (v.current && v.label.endsWith('(latest)') ? { ...v, label: `Revision ${diffRevision}` } : v))
      : views
  const guide = useGuide(diffRevision)
  const [mode, setMode] = useState<'guide' | 'diff'>(() => (localStorage.getItem('diffx-mode') === 'diff' ? 'diff' : 'guide'))
  const changeMode = useCallback((next: 'guide' | 'diff') => {
    localStorage.setItem('diffx-mode', next)
    setMode(next)
  }, [])
  const showGuide = guide !== null && mode === 'guide'
  // The Guide one page at a time (the Overview, then each step), and which page is shown
  const [oneStep, setOneStep] = useState(() => localStorage.getItem('crdesk-guide-one-step') === '1')
  const changeOneStep = useCallback((on: boolean) => {
    setOneStep(on)
    localStorage.setItem('crdesk-guide-one-step', on ? '1' : '0')
  }, [])
  const [currentPage, setCurrentPage] = useState(0)
  const tour = useTour('tourCrSeen', !loading && !error)
  // The tour shows the Diff view for its steps about it, without changing the saved choice.
  const tourSteps = useMemo(() => crTourSteps({ hasGuide: guide !== null, toDiff: () => setMode('diff') }), [guide])
  const narrow = useNarrow()
  // On a phone the description opens over everything, so it starts closed and isn't remembered.
  const [descriptionOpen, setDescriptionOpen] = useState(() =>
    !matchMedia('(max-width: 768px)').matches && localStorage.getItem('diffx-description-open') !== 'false')
  const toggleDescription = useCallback(() => {
    setDescriptionOpen((open) => {
      if (!narrow) localStorage.setItem('diffx-description-open', String(!open))
      return !open
    })
  }, [narrow])
  // The side panel's tab: Description, Chat or Preview
  const [panelTab, setPanelTab] = useState<PanelTab>(() => {
    const saved = localStorage.getItem('crdesk-description-tab')
    return saved === 'chat' || saved === 'preview' ? saved : 'description'
  })
  const pickPanelTab = useCallback((tab: PanelTab) => {
    setPanelTab(tab)
    localStorage.setItem('crdesk-description-tab', tab)
  }, [])
  // The view bar's Preview button opens the side panel on its Preview tab. Turning it off goes back
  // to how the panel was: the tab that was open before, or the panel closed if it was closed.
  const previewShown = descriptionOpen && panelTab === 'preview' && review?.preview != null
  const beforePreview = useRef<PanelTab | null>(null)
  const togglePreview = useCallback(() => {
    if (previewShown) {
      const before = beforePreview.current
      if (before && before !== 'preview') pickPanelTab(before)
      else toggleDescription()
      return
    }
    beforePreview.current = descriptionOpen ? panelTab : null
    pickPanelTab('preview')
    if (!descriptionOpen) toggleDescription()
  }, [previewShown, descriptionOpen, panelTab, toggleDescription, pickPanelTab])
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [sidebar, setSidebar] = useState(() => SidebarStorage.load())
  // On a phone the file list starts closed and opens over the page; that choice isn't saved.
  const [narrowSidebarOpen, setNarrowSidebarOpen] = useState(false)
  const sidebarCollapsed = narrow ? !narrowSidebarOpen : sidebar.collapsed
  const diffStyle = narrow ? 'unified' : settings.diffStyle
  const maxSidebarWidth = Math.max(SidebarStorage.minSize, useWindowSize({ factor: 0.5 }))

  const handleResize = useCallback((_e: React.SyntheticEvent, data: { size: { width: number } }) => {
    setSidebar((prev) => prev.withSize(data.size.width))
  }, [])

  const handleResizeStop = useCallback((_e: React.SyntheticEvent, data: { size: { width: number } }) => {
    setSidebar((prev) => prev.withSize(data.size.width).save())
  }, [])

  const handleToggleCollapse = useCallback(() => {
    if (narrow) setNarrowSidebarOpen((open) => !open)
    else setSidebar((prev) => prev.withCollapsed(!prev.collapsed).save())
  }, [narrow])

  const untrackedSet = useMemo(() => new Set(untrackedFiles), [untrackedFiles])

  const files = useMemo(() => {
    if (!patch) return []
    try {
      const parsed = parsePatchFiles(patch)
      const parsedFiles = parsed.flatMap((p) => p.files)

      const existingNames = new Set(parsedFiles.map((f) => f.name))
      for (const bf of binaryFiles) {
        if (!existingNames.has(bf.path)) {
          const syntheticFile: FileDiffMetadata = {
            name: bf.path,
            type: bf.type === 'added' || bf.type === 'untracked' ? 'new' : bf.type === 'deleted' ? 'deleted' : 'change',
            hunks: [],
            splitLineCount: 0,
            unifiedLineCount: 0,
            isPartial: true,
            deletionLines: [],
            additionLines: [],
          }
          parsedFiles.push(syntheticFile)
        }
      }

      return parsedFiles
    } catch {
      return []
    }
  }, [patch, binaryFiles])

  const fullFiles = useFullDiffs(patch, files, { staged: settings.staged, untracked: settings.untracked })
  const displayFiles = useMemo(() => {
    if (fullFiles.size === 0) return files
    return files.map((f) => fullFiles.get(fileKey(f)) ?? f)
  }, [files, fullFiles])

  const { viewedFiles, setViewed, isStepViewed, setStepViewed } = useViewed(files)
  // The walkthrough, in the Guide view only: for the sidebar's contents and the toolbar's "N / M steps"
  const built = useMemo(() => (showGuide ? buildGuide(patch ?? '', guide!) : null), [showGuide, patch, guide])
  const stepKeys = useMemo(() => built?.steps.map(stepViewedKey) ?? null, [built])
  const steps = stepKeys && { total: stepKeys.length, viewed: stepKeys.filter((s) => isStepViewed(s.key, s.hash)).length }

  const diffStats = useMemo(() => {
    if (!patch) return { additions: 0, deletions: 0 }
    let additions = 0
    let deletions = 0
    for (const line of patch.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) additions++
      else if (line.startsWith('-') && !line.startsWith('---')) deletions++
    }
    return { additions, deletions }
  }, [patch])

  const fileKinds = useMemo(() => new Map(files.map((f) => [f.name, { type: f.type, prevName: f.prevName }])), [files])

  const binaryFileMap = useMemo(() => {
    const map = new Map<string, (typeof binaryFiles)[number]>()
    for (const bf of binaryFiles) {
      map.set(bf.path, bf)
    }
    return map
  }, [binaryFiles])

  const commentCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const c of comments) {
      counts[c.filePath] = (counts[c.filePath] ?? 0) + 1
    }
    return counts
  }, [comments])

  // Where each comment is drawn now: a later revision can move its lines, or remove them (null).
  // The hub's places follow git's diff; a comment it can't place is matched by its text instead.
  const commentPlaces = useCommentPlaces(useMemo(() => comments.map((c) => c.id), [comments]), diffRevision)
  const placements = useMemo(() => {
    const byName = new Map(displayFiles.map((f) => [f.name, f]))
    const map = new Map<string, Placement | null>()
    for (const c of comments) {
      const file = byName.get(c.filePath)
      const place = commentPlaces[c.id]
      if (!file) map.set(c.id, null)
      else if (place) map.set(c.id, lineText(file, place.side, place.lineNumber) === null ? null : place)
      else map.set(c.id, placeComment(c, file))
    }
    return map
  }, [comments, displayFiles, commentPlaces])

  const fileAnnotationsMap = useMemo(() => {
    const map = new Map<string, { side: ReviewComment['side']; lineNumber: number; metadata: ReviewComment }[]>()
    for (const c of comments) {
      if (settings.hideResolved && c.status === 'resolved') continue
      const place = placements.get(c.id)
      if (!place) continue
      let list = map.get(c.filePath)
      if (!list) {
        list = []
        map.set(c.filePath, list)
      }
      const placed: PlacedComment = { ...c, lineNumber: place.lineNumber, startLineNumber: place.startLineNumber, changed: place.changed, outdated: place.outdated }
      list.push({
        side: place.side,
        lineNumber: place.lineNumber,
        metadata: placed,
      })
    }
    return map
  }, [comments, settings.hideResolved, placements])

  const handleFileClick = useCallback((filePath: string) => {
    setActiveFile(filePath)
    if (narrow) setNarrowSidebarOpen(false)
    const el = document.getElementById(`file-${filePath}`)
    if (el) {
      el.scrollIntoView({ block: 'start' })
    }
  }, [narrow])

  const handleViewedChange = useCallback((filePath: string, viewed: boolean) => {
    setViewed(filePath, viewed)
  }, [setViewed])

  // The diff is drawn lazily, so scroll down the comment's file until it's drawn, then centre it.
  // Whether the comment's lines are in the diff as drawn now: a later revision can remove them.
  const isInDiff = useCallback((comment: ReviewComment) => !!placements.get(comment.id), [placements])
  const isOutdated = useCallback((comment: ReviewComment) => !!placements.get(comment.id)?.outdated, [placements])

  const jumpToComment = useCallback((comment: ReviewComment) => {
    if (!isInDiff(comment)) {
      // nothing to find: show its file, if the diff still has it, and stop
      if (mode === 'guide') changeMode('diff')
      if (narrow) setNarrowSidebarOpen(false)
      requestAnimationFrame(() => document.getElementById(`file-${comment.filePath}`)?.scrollIntoView({ block: 'start' }))
      return
    }
    const id = `comment-${comment.id}`
    const drawn = () => {
      const el = document.getElementById(id)
      return el && el.getClientRects().length > 0 ? el : null
    }
    if (!drawn()) {
      if (mode === 'guide') changeMode('diff')
      if (narrow) setNarrowSidebarOpen(false)
    }
    const started = performance.now()
    let probe = 0
    let centred = 0
    let frame = 0
    const step = () => {
      if (performance.now() - started > 5000) return
      const el = drawn()
      if (el) {
        // Up and down only: scrollIntoView would also scroll the code sideways to reach the comment.
        const page = el.closest('.main-scroll')
        if (page) {
          const box = el.getBoundingClientRect()
          const view = page.getBoundingClientRect()
          page.scrollTop += box.top - view.top - (view.height - Math.min(box.height, view.height)) / 2
        }
        if (++centred < 10) requestAnimationFrame(step)
        return
      }
      const file = document.getElementById(`file-${comment.filePath}`)
      const scroller = file?.closest('.main-scroll')
      if (file && scroller && frame++ % 3 === 0) {
        const top = file.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
        if (probe > file.offsetHeight) probe = 0
        scroller.scrollTop = top + probe
        probe += scroller.clientHeight * 0.8
      }
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [mode, changeMode, narrow, isInDiff])

  const sidebarContent = (
    <div className="sidebar-content">
      {built && stepKeys ? (
        <GuideContents
          overview={built.intro !== ''}
          steps={built.steps.map((s, i) => ({ title: s.title, viewed: isStepViewed(stepKeys[i].key, stepKeys[i].hash) }))}
          other={built.other.length}
          uncovered={uncoveredLines(built)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleCollapse}
          onJump={() => narrow && setNarrowSidebarOpen(false)}
          current={oneStep ? Math.min(currentPage, Math.max(0, (built.intro ? 1 : 0) + built.steps.length - 1)) : null}
          onSelect={setCurrentPage}
        />
      ) : (
      <FileTree
        files={files}
        activeFile={activeFile}
        commentCounts={commentCounts}
        viewedFiles={viewedFiles}
        untrackedFiles={untrackedSet}
        onFileClick={handleFileClick}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
      />
      )}
      {!sidebarCollapsed && <CommentTracker comments={comments} hideResolved={!!settings.hideResolved} onSelect={jumpToComment} isInDiff={isInDiff} isOutdated={isOutdated} />}
    </div>
  )

  if (!loaded || loading) {
    return (
      <div className="loading">
        <p>Loading diff...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="error">
        <p>Error: {error}</p>
      </div>
    )
  }

  return (
    <SentAt.Provider value={sentAt}>
    <ThreadSent.Provider value={threadSent}>
    <SendThread.Provider value={sentAt === undefined ? null : sendThread}>
    <div className="app">
      <Toolbar
        repoName={repoName}
        branch={branch}
        fileCount={files.length}
        viewedCount={viewedFiles.size}
        steps={steps}
        additions={diffStats.additions}
        deletions={diffStats.deletions}
        views={shownViews}
        review={review}
        controls={{ unsent, forAgent, onDecide: decide, onCancel: setCancelled, behind: newerRevision }}
        onHelp={tour.replay}
      />
      <div className="app-body">
        {sidebarCollapsed ? (
          <aside className="sidebar sidebar-collapsed" style={{ width: SidebarStorage.collapsedSize }}>
            {sidebarContent}
          </aside>
        ) : (
          <Resizable
            width={sidebar.visibleSize(maxSidebarWidth)}
            height={0}
            axis="x"
            resizeHandles={['e']}
            minConstraints={[SidebarStorage.minSize, 0]}
            maxConstraints={[maxSidebarWidth, 0]}
            onResize={handleResize}
            onResizeStop={handleResizeStop}
            handle={<div className="sidebar-resize-handle" />}
          >
            <aside className="sidebar" style={{ width: sidebar.visibleSize(maxSidebarWidth) }}>
              {sidebarContent}
            </aside>
          </Resizable>
        )}
        {narrow && narrowSidebarOpen && <div className="sidebar-scrim" aria-hidden="true" onClick={() => setNarrowSidebarOpen(false)} />}
        <main className="main">
          <ViewControls
            mode={guide === null ? null : mode}
            onModeChange={changeMode}
            diffStyle={diffStyle}
            diffOptions={{ staged: settings.staged, untracked: settings.untracked }}
            defaultTabSize={settings.defaultTabSize}
            softWrap={settings.softWrap}
            hideResolved={!!settings.hideResolved}
            customMode={customMode}
            onDiffStyleChange={(style) => updateSettings({ diffStyle: style })}
            onDiffOptionsChange={(options) => updateSettings(options)}
            onDefaultTabSizeChange={(size) => updateSettings({ defaultTabSize: size })}
            onSoftWrapChange={(softWrap) => updateSettings({ softWrap })}
            onHideResolvedChange={(hideResolved) => updateSettings({ hideResolved })}
            canSplit={!narrow}
            descriptionOpen={description === null ? null : descriptionOpen}
            onToggleDescription={toggleDescription}
            preview={review?.preview != null && description !== null ? { on: previewShown, port: review.preview, onToggle: togglePreview } : null}
            oneStep={showGuide ? oneStep : null}
            onOneStepChange={changeOneStep}
          />
          {showGuide ? (
            <div className="main-scroll">
              <GuideView
                patch={patch ?? ''}
                markdown={guide!}
                isStepViewed={isStepViewed}
                onStepViewedChange={setStepViewed}
                page={oneStep ? currentPage : null}
                onPageChange={setCurrentPage}
                slices={{
                  annotations: fileAnnotationsMap,
                  kinds: fileKinds,
                  binaryFiles: binaryFileMap,
                  diffStyle,
                  tabSize: (file) => tabSizeMap[file] ?? settings.defaultTabSize,
                  softWrap: settings.softWrap,
                  readOnly,
                  onAddComment: addComment,
                  onDeleteComment: removeComment,
                  onReplyComment: replyToComment,
                  onResolveComment: resolveComment,
                  onReopenComment: reopenComment,
                  onEditComment: editComment,
                }}
              />
            </div>
          ) : (
          <Virtualizer className="main-scroll" contentClassName="main-content">
            {readOnly && (
              <div className="read-only-banner">Older revision, read-only: comments go on the latest revision.</div>
            )}
            <DiffViewer
              readOnly={readOnly}
              files={displayFiles}
              diffStyle={diffStyle}
              tabSizeMap={tabSizeMap}
              defaultTabSize={settings.defaultTabSize}
              softWrap={settings.softWrap}
              viewedFiles={viewedFiles}
              binaryFiles={binaryFileMap}
              onViewedChange={handleViewedChange}
              fileAnnotationsMap={fileAnnotationsMap}
              onAddComment={addComment}
              onDeleteComment={removeComment}
              onReplyComment={replyToComment}
              onResolveComment={resolveComment}
              onReopenComment={reopenComment}
              onEditComment={editComment}
            />
          </Virtualizer>
          )}
          <ScrollTop />
          {newerRevision && <RevisionToast latest={review!.latest} shown={diffRevision!} />}
          <UpdateToast />
        </main>
        {description !== null && descriptionOpen && (
          <DescriptionPanel
            description={description}
            title={review ? `CR-${review.cr} · ${review.title}` : undefined}
            onClose={toggleDescription}
            chat={review ? { canWrite: !review.shipped && !review.cancelled } : undefined}
            preview={review?.preview ?? null}
            tab={panelTab}
            onTabChange={pickPanelTab}
          />
        )}
      </div>
      {tour.welcome && (
        <TourWelcome title="Take a quick tour of the review page?" onStart={tour.start} onSkip={tour.close}>
          <p>It shows where to comment, how revisions work, and how to approve. It takes about a minute.</p>
        </TourWelcome>
      )}
      {tour.running && <Tour steps={tourSteps} onClose={tour.close} />}
    </div>
    </SendThread.Provider>
    </ThreadSent.Provider>
    </SentAt.Provider>
  )
}
