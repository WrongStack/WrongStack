import { randomUUID } from 'node:crypto';

const VARIANTS = new Set(['lite', 'default', 'pro', 'scout', 'quick']);

/** A system-prompt id the desktop host is allowed to pin on one engine. */
export function isDesktopPromptVariant(value: unknown): value is string {
  return typeof value === 'string' && VARIANTS.has(value);
}

/**
 * Rebuilds this engine's live system prompt as `variant` before the desktop
 * connects. The host waits on the readiness file, so a message cannot land on
 * the prompt this process booted with.
 */
export async function applyDesktopPromptVariant(
  port: number,
  token: string,
  variant: string,
): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token.trim()) {
    throw Error('System prompt selection requires a running desktop engine.');
  }
  if (!isDesktopPromptVariant(variant)) throw Error('Unknown system prompt.');
  const requestId = randomUUID();
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`);
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => finish(Error('System prompt selection timed out.')), 30000);
    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          type: 'prefs.update',
          payload: { requestId, systemPromptVariant: variant },
        }),
      );
    };
    socket.onerror = () => finish(Error('System prompt selection could not reach the engine.'));
    socket.onclose = () => finish(Error('System prompt selection connection closed.'));
    socket.onmessage = (event) => {
      try {
        const frame = JSON.parse(String(event.data)) as {
          type?: string;
          payload?: { requestId?: string; success?: boolean; message?: string };
        };
        if (frame.type !== 'key.operation_result') return;
        if (frame.payload?.requestId !== requestId) return;
        if (frame.payload.success === true) finish();
        else finish(Error(frame.payload.message || 'System prompt selection was not applied.'));
      } catch (error) {
        finish(error instanceof Error ? error : Error(String(error)));
      }
    };
  });
}
