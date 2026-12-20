/**
 * Light mode only: file cards on Latte's mantle (shared/colors.css), and added and removed lines
 * tinted 15%, the style guide's 15–25% (the diff library's own is 9%). A hovered line keeps the
 * library's darker tint. Dark mode keeps the library's own background and tints.
 */
export const LIGHT_DIFF_CSS =
  ':host { --diffs-light-bg: var(--diff-bg-light) !important; } ' +
  '[data-line-type^="change-"]:not([data-hovered]) { --mix-light: 85%; }'
