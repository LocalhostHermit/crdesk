/**
 * Light mode only: file cards on Latte's mantle (shared/colors.css), and added and removed lines
 * tinted 15%, the style guide's 15–25% (the diff library's own is 9%). A hovered line keeps the
 * library's darker tint. Dark mode keeps the library's own background and tints.
 */
export const LIGHT_DIFF_CSS =
  ':host { --diffs-light-bg: var(--diff-bg-light) !important; } ' +
  '[data-line-type^="change-"]:not([data-hovered]) { --mix-light: 85%; }'

/**
 * Code comments in greys that stay readable on added and removed lines: the GitHub themes' #6A737D
 * is about 3.3:1 there. Dark: #B1BAC4, from GitHub's dark palette (5.2:1 on an added line). Light:
 * Latte's subtext 1, #5C5F77 (4.5:1 on an added line).
 */
export const COMMENT_CSS =
  '[style*="--diffs-token-dark:#6A737D"] { --diffs-token-dark: #B1BAC4 !important; } ' +
  '[style*="--diffs-token-light:#6A737D"] { --diffs-token-light: #5C5F77 !important; }'
