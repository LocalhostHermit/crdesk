// The stage plays one recording of a review. Each feature is a stretch of it, with the area of
// the page it happens in.

export type Area = [number, number, number, number];

export type Feature = {
  title: string;
  text: string;            // the line under it in the list
  then?: { code: string; text: string }; // a command and the rest of the line, after `text`
  start: number;           // seconds into the recording
  end: number;
  area: Area;              // x, y, width, height, in percent of the recording
  moves?: [number, Area][]; // later areas: from that many seconds in, the camera moves there
  caption: string;         // shown on the stage while it plays
  pin: [number, number];   // where its numbered pin sits on the zoomed-out still, in percent
  pinLabel: string;
};

export const FEATURES: Feature[] = [
  { title: 'One hub for every repo', text: 'Every repo\'s CRs on one page, with their state and size.', start: 0, end: 2.9, area: [11, 5, 78, 44], caption: 'Every CR waiting on you, across your repos.', pin: [5.2, 3], pinLabel: 'Show the hub' },
  { title: 'The walkthrough', text: 'The agent explains the change step by step, as a story.', start: 2.95, end: 18.8, area: [18, 8, 75, 62], caption: 'The agent\'s walkthrough, with what to check and what to decide.', pin: [36, 20], pinLabel: 'Show the walkthrough' },
  { title: 'Threads', text: 'Comment on a line or a range. Request changes and the agent replies and sends a new revision.', start: 18.85, end: 28.75, area: [26, 0, 74, 80], caption: 'You comment on lines 2 to 4 and request changes. The agent replies and starts on revision 2.', pin: [45, 60], pinLabel: 'Show threads' },
  { title: 'Description and chat', text: 'What changed and how it was tested, and a chat to ask the agent about the CR as a whole.', start: 30.5, end: 40.9, area: [50, 0, 50, 60], moves: [[33.9, [50, 50, 50, 60]], [37.9, [50, 0, 50, 60]]], caption: 'You read the description, then ask the agent why the first wait is 250 ms. It answers in the chat.', pin: [98.2, 8.7], pinLabel: 'Show the description and chat' },
  { title: 'Preview', text: 'The app the CR changes, next to its code, served through the hub.', start: 40.95, end: 47.1, area: [36, 0, 64, 82], caption: 'Preview opens the weather app this CR changes, then at widescreen size.', pin: [41.1, 8.7], pinLabel: 'Show the preview' },
  { title: 'Your decision', text: 'Compare revisions and approve; your agent hears at once. Next CR opens the next one.', start: 47.15, end: 57.2, area: [25, 0, 75, 75], caption: 'You check what changed since revision 1 and approve. Next CR opens CR-002, built on top of it.', pin: [89.4, 3], pinLabel: 'Show your decision' },
];

/** The whole recording, which the tour plays. */
export const ALL: [number, number] = [0, 61.5];
/** The still shown when zoomed out: the poster image's frame. */
export const STILL = 30.5;
/** Shown during the tour between features, from the first time to the second. */
export const BETWEEN = 'The agent sends revision 2.';
export const BETWEEN_AT: [number, number] = [28.75, 30.09];
