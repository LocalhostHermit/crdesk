'use strict';
/*
 * The project's name lives here and nowhere else (the name is still undecided).
 * Renaming the project = change these values, package.json "name"/"bin", and .gitignore.
 */
const NAME = 'review-hub';

module.exports = {
  NAME,
  /** Per-repo review data (CR descriptions, guides, approvals, comments). Gitignored in the reviewed repo. */
  DATA_DIR: '.' + NAME,
};
