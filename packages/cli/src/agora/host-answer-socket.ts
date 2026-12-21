import { createConnection } from 'node:net';
import { AGORA_METHODS } from './host-protocol.js';

export type AnswerResult = { status: 'accepted' | 'stale' } | { status: 'refused'; reason: string };
export interface AnswerPort {
  signal: AbortSignal;
  answer(params: unknown): AnswerResult;
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Only the socket that actually carried this card may answer it. The ACK,
 * not the human decision, releases the serial state-report queue. */
export function promptSocket(
  path: string,
  line: string,
  port: AnswerPort,
  timeout: number,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (port.signal.aborted) return resolve(undefined);
    const socket = createConnection({ path });
    let acknowledged = false;
    let buffer = '';
    let frames = 0;
    let timer = setTimeout(() => socket.destroy(), timeout);
    timer.unref?.();
    const retired = () => {
      // A crossed terminal answer must still get a stale reply. Bound that grace
      // period and never wait for it on exit.
      clearTimeout(timer);
      timer = setTimeout(() => socket.destroy(), timeout);
      timer.unref?.();
      socket.unref();
    };
    port.signal.addEventListener('abort', retired, { once: true });
    socket.on('close', () => {
      clearTimeout(timer);
      port.signal.removeEventListener('abort', retired);
      resolve(undefined);
    });
    socket.on('error', () => socket.destroy());
    socket.on('connect', () => {
      if (port.signal.aborted) socket.destroy();
      else socket.write(`${line}\n`);
    });
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      try {
        while (!socket.destroyed) {
          const end = buffer.indexOf('\n');
          const frame = end < 0 ? buffer : buffer.slice(0, end);
          if (Buffer.byteLength(frame) + 1 > (acknowledged ? 65536 : 4096))
            return void socket.destroy();
          if (end < 0) break;
          buffer = buffer.slice(end + 1);
          const rpc: unknown = JSON.parse(frame);
          if (!record(rpc) || rpc.jsonrpc !== '2.0' || ++frames > 32) return void socket.destroy();
          if (!acknowledged) {
            if (
              rpc.id !== 1 ||
              'method' in rpc ||
              'error' in rpc ||
              !record(rpc.result) ||
              rpc.result.accepted !== true
            )
              return void socket.destroy();
            acknowledged = true;
            if (!port.signal.aborted) clearTimeout(timer);
            resolve(frame);
            continue;
          }
          const id = rpc.id;
          if (
            rpc.method !== AGORA_METHODS.answer ||
            'result' in rpc ||
            'error' in rpc ||
            !(
              Number.isSafeInteger(id) ||
              (typeof id === 'string' && id.length > 0 && id.length <= 128)
            )
          )
            return void socket.destroy();
          const result = port.signal.aborted ? { status: 'stale' } : port.answer(rpc.params);
          socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
        }
      } catch {
        // Bad frames end only the mirror, never the terminal prompt.
        socket.destroy();
      }
    });
  });
}
