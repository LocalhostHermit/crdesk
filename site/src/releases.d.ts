// The release history, read from GitHub when the site is built (see vite.config.ts).
declare module 'virtual:releases' {
  export interface Release {
    tag: string;
    name: string;
    date: string; // ISO time it was published
    url: string; // its page on GitHub
    html: string; // its notes, as HTML that GitHub rendered and sanitized
  }
  const releases: Release[];
  export default releases;
}
