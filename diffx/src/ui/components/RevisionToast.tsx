import '../styles/update-toast.css'

interface RevisionToastProps {
  /** The CR's latest revision, from the hub */
  latest: number
  /** The revision this page shows */
  shown: number
}

/**
 * Shown when the agent adds a revision after this page loaded: the diff, walkthrough and comment
 * places stay on the revision the page shows until it's reloaded.
 */
export function RevisionToast({ latest, shown }: RevisionToastProps) {
  return (
    <div className="update-toast revision-toast" role="status">
      <span className="update-toast-text">
        <strong>Revision {latest} is up</strong>
        <span className="update-toast-sub">This page shows revision {shown} until you reload.</span>
      </span>
      <button className="btn btn-sm btn-primary" onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  )
}
