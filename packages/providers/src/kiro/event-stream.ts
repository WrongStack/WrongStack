// AWS event-stream binary framing for Kiro's runtime response.
//
// Frame layout (all integers big-endian):
//   total_length:u32, headers_length:u32, prelude_crc:u32,
//   headers, payload, message_crc:u32
// The prelude CRC covers the first 8 bytes. The message CRC covers every byte
// before the trailing CRC field. Both are standard CRC-32.

import { crc32 } from 'node:zlib';

const PRELUDE_LENGTH = 12;
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

export interface KiroEventFrame {
  headers: Record<string, string>;
  payload: Uint8Array;
}

function crc(bytes: Uint8Array): number {
  return crc32(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)) >>> 0;
}

function readHeaderValue(
  view: DataView,
  bytes: Uint8Array,
  offset: number,
  type: number,
): { value: string; next: number } | undefined {
  switch (type) {
    case 0:
      return { value: 'true', next: offset };
    case 1:
      return { value: 'false', next: offset };
    case 2:
      return { value: String(view.getInt8(offset)), next: offset + 1 };
    case 3:
      return { value: String(view.getInt16(offset)), next: offset + 2 };
    case 4:
      return { value: String(view.getInt32(offset)), next: offset + 4 };
    case 5:
      return { value: String(view.getBigInt64(offset)), next: offset + 8 };
    case 6:
    case 7: {
      if (offset + 2 > bytes.byteLength) {
        throw new Error('Truncated Kiro event-stream header length');
      }
      const length = view.getUint16(offset);
      const start = offset + 2;
      if (start + length > bytes.byteLength) {
        throw new Error('Truncated Kiro event-stream header value');
      }
      const raw = bytes.subarray(start, start + length);
      return {
        value: type === 7 ? new TextDecoder().decode(raw) : Buffer.from(raw).toString('base64'),
        next: start + length,
      };
    }
    case 8:
      return { value: String(view.getBigInt64(offset)), next: offset + 8 };
    case 9: {
      if (offset + 16 > bytes.byteLength) {
        throw new Error('Truncated Kiro event-stream UUID header');
      }
      const raw = bytes.subarray(offset, offset + 16);
      const hex = Buffer.from(raw).toString('hex');
      return {
        value: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
        next: offset + 16,
      };
    }
    default:
      return undefined;
  }
}

export function decodeKiroHeaders(bytes: Uint8Array): Record<string, string> {
  const headers: Record<string, string> = {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset < bytes.byteLength) {
    const nameLength = view.getUint8(offset);
    offset += 1;
    if (offset + nameLength > bytes.byteLength) {
      throw new Error('Truncated Kiro event-stream header name');
    }
    const name = new TextDecoder().decode(bytes.subarray(offset, offset + nameLength));
    offset += nameLength;
    if (offset >= bytes.byteLength) {
      throw new Error('Truncated Kiro event-stream header type');
    }
    const type = view.getUint8(offset);
    offset += 1;
    const decoded = readHeaderValue(view, bytes, offset, type);
    if (!decoded) throw new Error(`Unsupported Kiro event-stream header type: ${type}`);
    Object.defineProperty(headers, name, {
      value: decoded.value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    offset = decoded.next;
  }
  return headers;
}

/**
 * Incremental decoder. Chunks may split a frame at any byte, including inside
 * the prelude, headers, or payload. It never emits a frame whose CRC is wrong.
 */
export async function* decodeKiroEventStream(
  body: ReadableStream<Uint8Array> | NodeJS.ReadableStream | null,
  signal?: AbortSignal,
): AsyncIterable<KiroEventFrame> {
  if (!body) return;
  const abortError = (): unknown => signal?.reason ?? new DOMException('Aborted', 'AbortError');
  if (signal?.aborted) {
    throw abortError();
  }
  const reader =
    body instanceof ReadableStream
      ? body.getReader()
      : (async function* () {
          for await (const chunk of body as NodeJS.ReadableStream) {
            yield chunk as Uint8Array;
          }
        })();
  const abort = () => {
    if ('releaseLock' in reader) void reader.cancel(signal?.reason).catch(() => undefined);
    else {
      const destroyable = body as NodeJS.ReadableStream & { destroy?: (err?: Error) => void };
      destroyable.destroy?.(
        signal?.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'),
      );
    }
  };
  signal?.addEventListener('abort', abort, { once: true });

  let buffered = new Uint8Array(0);
  const append = (chunk: Uint8Array): void => {
    const next = new Uint8Array(buffered.length + chunk.length);
    next.set(buffered, 0);
    next.set(chunk, buffered.length);
    buffered = next;
  };

  const readChunk = async (): Promise<Uint8Array | undefined> => {
    if (signal?.aborted) throw abortError();
    const pending =
      Symbol.asyncIterator in reader
        ? (reader as AsyncIterator<Uint8Array>).next().then((r) => (r.done ? undefined : r.value))
        : (reader as ReadableStreamDefaultReader<Uint8Array>)
            .read()
            .then((r) => (r.done ? undefined : r.value));
    if (!signal) return pending;
    let onAbort: (() => void) | undefined;
    try {
      return await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(abortError());
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        }),
      ]);
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  };

  try {
    while (true) {
      if (signal?.aborted) throw abortError();
      while (buffered.length < PRELUDE_LENGTH) {
        const chunk = await readChunk();
        if (signal?.aborted) {
          throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        }
        if (!chunk) {
          if (buffered.length > 0)
            throw new Error('Kiro event stream ended inside a frame prelude');
          return;
        }
        append(chunk);
      }
      const prelude = new DataView(buffered.buffer, buffered.byteOffset, PRELUDE_LENGTH);
      const totalLength = prelude.getUint32(0);
      const headersLength = prelude.getUint32(4);
      if (
        totalLength < PRELUDE_LENGTH + 4 ||
        totalLength > MAX_FRAME_BYTES ||
        headersLength > totalLength - PRELUDE_LENGTH - 4
      ) {
        throw new Error(`Invalid Kiro event-stream frame length: ${totalLength}/${headersLength}`);
      }
      if (crc(buffered.subarray(0, 8)) !== prelude.getUint32(8)) {
        throw new Error('Kiro event-stream prelude CRC mismatch');
      }
      while (buffered.length < totalLength) {
        const chunk = await readChunk();
        if (signal?.aborted) {
          throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        }
        if (!chunk) throw new Error('Kiro event stream ended inside a frame');
        append(chunk);
      }
      const frame = buffered.subarray(0, totalLength);
      const expectedCrc = new DataView(frame.buffer, frame.byteOffset, totalLength).getUint32(
        totalLength - 4,
      );
      if (crc(frame.subarray(0, totalLength - 4)) !== expectedCrc) {
        throw new Error('Kiro event-stream message CRC mismatch');
      }
      const headersStart = PRELUDE_LENGTH;
      const payloadStart = PRELUDE_LENGTH + headersLength;
      yield {
        headers: decodeKiroHeaders(frame.subarray(headersStart, payloadStart)),
        payload: frame.subarray(payloadStart, totalLength - 4),
      };
      buffered = buffered.slice(totalLength);
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    if ('releaseLock' in reader) {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    } else {
      await reader.return?.();
    }
  }
}
