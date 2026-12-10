/**
 * The UI correlation token of one Loom request, echoed on every direct reply.
 *
 * Loom replies are matched to their request by this token (the `requestId`
 * proxy stays the generic chat-echo key, not a Loom choice). A request without
 * a usable token gets replies without one, exactly as before.
 */
const MAX_TOKEN_LENGTH = 200;

export function loomCorrelation(payload: Record<string, unknown>): { token?: string } {
  const token = payload['token'];
  return typeof token === 'string' && token.length > 0 && token.length <= MAX_TOKEN_LENGTH
    ? { token }
    : {};
}
