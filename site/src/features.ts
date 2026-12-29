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
  { title: 'One hub for every repo', text: 'Every repo\'s CRs on one page, with their state and size.', start: 0, end: 2.9, area: [11, 5, 78, 44], caption: 'Every CR waiting on you, across your repos.', pin: [5.1, 3], pinLabel: 'Show the hub' },
  { title: 'The walkthrough', text: 'The agent explains the change step by step, as a story.', start: 2.95, end: 18.8, area: [25, 8, 70, 62], caption: 'The agent\'s walkthrough, with what to check and what to decide.', pin: [41.4, 19.2], pinLabel: 'Show the walkthrough' },
  { title: 'Threads', text: 'Comment on a line or a range. Request changes and the agent replies and sends a new revision.', start: 18.85, end: 28.75, area: [26, 0, 74, 80], caption: 'You comment on lines 2 to 4 and request changes. The agent replies and starts on revision 2.', pin: [46.9, 56.5], pinLabel: 'Show threads' },
  { title: 'Revisions', text: 'Each round of fixes is a revision. Compare it with the one you last reviewed.', start: 30.09, end: 34.46, area: [18, 0, 52, 62], caption: 'Revision 2 arrives. You look at what changed since revision 1.', pin: [34.4, 3], pinLabel: 'Show revisions' },
  { title: 'The description', text: 'What changed and how it was tested, written by the agent and kept with each revision.', start: 34.57, end: 37.45, area: [66.5, 5, 33.5, 60], caption: 'What changed, how it was tested, and each revision.', pin: [98.2, 8.8], pinLabel: 'Show the description' },
  { title: 'Your decision', text: 'Approve, and your agent hears about it at once. Next CR opens the next one in the stack.', start: 37.71, end: 46.0, area: [30, 0, 70, 70], caption: 'You approve revision 2. Next CR opens CR-002, built on top of it.', pin: [90, 3], pinLabel: 'Show your decision' },
];

/** The whole recording, which the tour plays. */
export const ALL: [number, number] = [0, 50.48];
/** The still shown when zoomed out: the poster image's frame. */
export const STILL = 30.5;
/** Shown during the tour between features, from the first time to the second. */
export const BETWEEN = 'The agent sends revision 2.';
export const BETWEEN_AT: [number, number] = [28.75, 30.09];
