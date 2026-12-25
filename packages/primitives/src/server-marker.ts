/**
 * Response header of the servers in which a person approves the work of an
 * agent (WebUI, VibeUI, HQ). The tools of an agent refuse an answer that
 * carries it: with a local address allowed, the agent could otherwise open
 * the interface and press the buttons itself.
 */
export const WRONGSTACK_SERVER_HEADER = 'x-wrongstack-server';
