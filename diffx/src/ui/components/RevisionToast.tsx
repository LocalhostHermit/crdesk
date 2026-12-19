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
      <span>Revision {latest} is up. This page shows revision {shown} until you reload.</span>
      <button className="update-toast-update" onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  )
}
