/**
 * Sent on the CR page's reads of comments, so the hub can tell them from the agent's reads (an
 * agent reading the comments is recorded; a page showing them isn't).
 */
export const PAGE_HEADER = { 'X-Review-Page': '1' }
