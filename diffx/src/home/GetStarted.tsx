import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useSetup } from './api'
import { copyText } from '../ui/utils'

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="gs-cmd">
      <code>{text}</code>
      <button
        className="btn btn-sm btn-ghost btn-icon"
        title={copied ? 'Copied' : 'Copy'}
        onClick={async () => {
          await copyText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  )
}

/** The home page when the hub has no CRs yet: how to get the first one. */
export function GetStarted() {
  const { data } = useSetup()
  return (
    <section className="gs">
      <h2>Start reviewing with crdesk</h2>
      <p className="gs-lead">No CRs yet. Three steps to your first one:</p>
      <ol>
        <li>
          <b>Add a repo</b>
          Run this in the repo you want reviewed. The hub is already running, so this adds the repo to it.
          <Command text="crdesk up" />
        </li>
        <li>
          <b>Tell your coding agent to use crdesk</b>
          Claude Code: link the skill once, then ask it to work with <code>/crdesk</code>.
          {data && <Command text={`ln -s ${data.skill} ~/.claude/skills/crdesk`} />}
          <span className="gs-sub">
            Other agents: add this line to the repo's <code>AGENTS.md</code>.
          </span>
          {data && <Command text={`For code review, follow ${data.guide}`} />}
        </li>
        <li>
          <b>Review it here</b>
          When the agent creates a CR, it appears on this page.
        </li>
      </ol>
    </section>
  )
}
