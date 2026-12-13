// The stage plays one recording of a review. Each feature is a stretch of it, with the area of
// the page it happens in.

export type Feature = {
  title: string;
  text: string;            // the line under it in the list
  then?: { code: string; text: string }; // a command and the rest of the line, after `text`
  start: number;           // seconds into the recording
  end: number;
  area: [number, number, number, number]; // x, y, width, height, in percent of the recording
  caption: string;         // shown on the stage while it plays
  pin: [number, number];   // where its numbered pin sits on the zoomed-out still, in percent
  pinLabel: string;
};

export const FEATURES: Feature[] = [
  { title: 'The walkthrough', text: 'The agent explains the change step by step, as a story.', start: 0.5, end: 5.13, area: [25, 8, 70, 62], caption: 'The agent\'s walkthrough, read step by step.', pin: [52, 19.2], pinLabel: 'Show the walkthrough' },
  { title: 'Threads', text: 'Comment on a line or a range. You decide when it\'s resolved.', start: 5.23, end: 10.8, area: [26, 28, 52, 52], caption: 'You select lines 2 to 4 and comment.', pin: [60, 52.6], pinLabel: 'Show threads' },
  { title: 'The agent answers', text: 'Request changes and the agent picks it up: it replies in your threads and sends a new revision.', start: 10.85, end: 12.85, area: [30, 0, 70, 80], caption: 'You request changes. The agent replies in the thread and starts on revision 2.', pin: [32.5, 66.3], pinLabel: 'Show the agent answering' },
  { title: 'Revisions', text: 'Each round of fixes is a revision. Compare it with the one you last reviewed.', start: 13.88, end: 17.24, area: [18, 0, 52, 62], caption: 'Revision 2 arrives. You look at what changed since revision 1.', pin: [40, 8.7], pinLabel: 'Show revisions' },
  { title: 'The description', text: 'What changed and how it was tested, written by the agent and kept with each revision.', start: 17.32, end: 19.61, area: [66.5, 5, 33.5, 60], caption: 'What changed, how it was tested, and each revision.', pin: [97.8, 14.5], pinLabel: 'Show the description' },
  { title: 'Your decision', text: 'Approve when it\'s right.', then: { code: 'crdesk wait', text: 'tells the agent the moment you do.' }, start: 19.74, end: 22.25, area: [62, 0, 38, 24], caption: 'You approve revision 2.', pin: [73.5, 8.7], pinLabel: 'Show your decision' },
];

/** The whole recording, which the tour plays. */
export const ALL: [number, number] = [0, 22.25];
/** The still shown when zoomed out: the poster image's frame. */
export const STILL = 13.74;
/** Shown during the tour between features. */
export const BETWEEN = 'The agent sends revision 2.';
