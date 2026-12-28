interface TranscriptEvent {
  type?: string;
  ts?: string;
  role?: string;
  content?: string | unknown;
  [k: string]: unknown;
}

const TRANSCRIPT_TAIL_READ_BYTES = 1024 * 1024;
const TRANSCRIPT_TAIL_CHUNK_BYTES = 64 * 1024;

export async function readTranscriptTail(
  transcriptPath: string | undefined,
  n: number,
): Promise<TranscriptEvent[]> {
  if (!transcriptPath || !Number.isFinite(n) || n <= 0) return [];
  const limit = Math.floor(n);
  if (limit <= 0) return [];
  let handle: import('node:fs/promises').FileHandle | undefined;
  try {
    const { open } = await import('node:fs/promises');
    handle = await open(transcriptPath, 'r');
    const size = (await handle.stat()).size;
    if (size === 0) return [];
    // Scan newest first. Only valid events count toward the requested tail.
    let position = size;
    let retainedBytes = 0;
    const out: TranscriptEvent[] = [];
    const fragments: Buffer[] = [];
    while (position > 0 && retainedBytes < TRANSCRIPT_TAIL_READ_BYTES) {
      const length = Math.min(
        TRANSCRIPT_TAIL_CHUNK_BYTES,
        position,
        TRANSCRIPT_TAIL_READ_BYTES - retainedBytes,
      );
      position -= length;
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      if (bytesRead === 0) break;
      const chunk = bytesRead === length ? buffer : buffer.subarray(0, bytesRead);
      retainedBytes += bytesRead;
      // Keep a split line in bytes until its start is known (UTF-8 may span chunks).
      const start = position === 0 ? 0 : chunk.indexOf(0x0a) + 1;
      if (position > 0 && start === 0) {
        fragments.unshift(chunk);
        continue;
      }
      fragments.unshift(chunk.subarray(start));
      const lines = Buffer.concat(fragments).toString('utf8').split('\n');
      fragments.length = 0;
      if (position > 0) fragments.push(chunk.subarray(0, start - 1));
      for (const line of lines.reverse()) {
        if (!line) continue;
        try {
          const event: unknown = JSON.parse(line);
          if (event !== null && typeof event === 'object' && !Array.isArray(event)) {
            out.push(event as TranscriptEvent);
            if (out.length === limit) return out.reverse();
          }
        } catch {
          // Skip malformed lines (e.g. mid-write corruption).
        }
      }
    }
    return out.reverse();
  } catch {
    return [];
  } finally {
    await handle?.close().catch(() => undefined);
  }
}
