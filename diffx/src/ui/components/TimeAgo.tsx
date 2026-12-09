import { useState } from 'react'
import { fullTime, timeAgo } from '../utils'

/** A relative time ("just now", "4m ago") that reads as the full date and time while hovered. */
export function TimeAgo({ timestamp, className }: { timestamp: number; className: string }) {
  const [hovered, setHovered] = useState(false)
  return (
    <span className={className} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      {hovered ? fullTime(timestamp) : timeAgo(timestamp)}
    </span>
  )
}
