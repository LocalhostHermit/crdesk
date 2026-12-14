import { Contact } from './Contact';
import { Home } from './Home';
import { NotFound } from './NotFound';
import { Privacy } from './Privacy';
import { Releases } from './Releases';
import { Terms } from './Terms';

// Each HTML page names its page in <div id="root" data-page="...">.
export const PAGES = { home: Home, releases: Releases, terms: Terms, privacy: Privacy, contact: Contact, notfound: NotFound };
export type PageName = keyof typeof PAGES;
