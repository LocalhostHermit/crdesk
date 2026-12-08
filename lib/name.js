/*
 * The project's name lives here and nowhere else (the name is still undecided).
 * Renaming the project = change these values, package.json "name"/"bin", and .gitignore.
 */
export const NAME = 'review-hub';

/** Per-repo review data (CRs, descriptions, patches, comments). Gitignored in the reviewed repo. */
export const DATA_DIR = '.' + NAME;

/** Hidden git refs that keep every reviewed commit alive. Never pushed (only main is pushed). */
export const REF_PREFIX = `refs/${NAME}/cr`;
