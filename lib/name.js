import os from 'node:os';
import path from 'node:path';

/*
 * The project's name lives here and nowhere else. Renaming the project = change NAME, add the old
 * name to EARLIER_NAMES (so lib/migrate.js moves existing data), and update package.json
 * "name"/"bin" and .gitignore.
 */
export const NAME = 'crdesk';

/** Names the project had before; data saved under them is moved to NAME's places. */
const EARLIER_NAMES = ['review-hub'];

// Where state lives unless XDG_STATE_HOME says otherwise: %LOCALAPPDATA% on Windows.
const STATE_HOME = process.platform === 'win32'
  ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  : path.join(os.homedir(), '.local', 'state');

const places = (name) => ({
  name,
  // This user's hub state (pid, log, repo list), outside any repo.
  stateDir: path.join(process.env.XDG_STATE_HOME || STATE_HOME, name),
  // Per-repo review data (CRs, descriptions, patches, comments). Gitignored in the reviewed repo.
  dataDir: '.' + name,
  // Hidden git refs that keep every reviewed commit alive. Never pushed (only main is pushed).
  refPrefix: `refs/${name}/cr`,
});

export const { stateDir: STATE_DIR, dataDir: DATA_DIR, refPrefix: REF_PREFIX } = places(NAME);

/** Where each earlier name kept its data. */
export const EARLIER_PLACES = EARLIER_NAMES.map(places);
