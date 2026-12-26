/**
 * Per-session sequence numbers for broadcast frames, with a bounded log of
 * the recent ones so a reconnecting page can catch up instead of rebuilding.
 *
 * A socket that drops mid-turn used to lose every frame broadcast while it was
 * down. The page then asked for a transcript replay, which is rebuilt from the
 * journal and so holds only COMMITTED messages: the half-streamed answer, the
 * running tool cards and the run state were gone, and the deltas that kept
 * arriving were appended to whatever the replay left. With a sequence number
 * on every session frame, the page sends the last one it applied, and the
 * server sends exactly the frames after it.
 *
 * The log is bounded per session and across sessions. A gap it can no longer
 * cover answers `null`, and the caller falls back to the transcript replay,
 * which is what every reconnect did before. The images of a message are kept
 * beside its frame under a limit of their own: one large picture used to push
 * out every frame around it, so a page that dropped after it lost the running
 * answer. The epoch is fixed per process: a
 * cursor from another server process can never be resumed.
 */
import { randomBytes } from 'node:crypto';

export interface SessionFrameLog {
  /** Identifies this process's numbering; cursors from another epoch never resume. */
  readonly epoch: string;
  /**
   * Stamp the next sequence number of `sessionId` onto `msg`, record the
   * frame, and return it serialized. `stream` is written onto the frame only
   * when the payload names a different session (a subagent's frame delivered
   * to its owning tab), so the page can tell which counter it advances.
   */
  sequence(sessionId: string, msg: object): string;
  /**
   * Frames recorded after `afterSeq`, oldest first. `null` when they can no
   * longer all be supplied: evicted, or a cursor this log never issued.
   */
  since(sessionId: string, afterSeq: number): string[] | null;
}

interface LoggedFrame {
  seq: number;
  /** The serialized frame, each image without its `data`. */
  data: string;
  bytes: number;
  /** The `data` of its images in order; `null` once they were dropped. */
  images?: string[] | null | undefined;
}

interface SessionLog {
  frames: LoggedFrame[];
  bytes: number;
}

/** Frames kept per session. */
const MAX_FRAMES = 4_000;
/** Serialized bytes kept per session. */
const MAX_BYTES = 4 * 1024 * 1024;
/** Sessions kept; the least recently written one is dropped first. */
const MAX_SESSIONS = 16;
/** Image data kept for all sessions together; the oldest is dropped first. */
const MAX_IMAGE_CHARS = 32 * 1024 * 1024;

type FrameImage = { data: string };

/** The images of a user message or of a queued prompt that starts. */
function imagesOf(frame: unknown): FrameImage[] {
  const payload = (frame as { payload?: { images?: unknown; item?: { images?: unknown } } })
    .payload;
  return [payload?.images, payload?.item?.images].flatMap((list) =>
    Array.isArray(list)
      ? list.filter((image): image is FrameImage => typeof image?.data === 'string')
      : [],
  );
}

/** A serialized frame as the log keeps it: without image data, and that data. */
function splitImages(data: string): { data: string; images?: string[] } {
  const light: unknown = JSON.parse(data);
  const images = imagesOf(light).map((image) => {
    const content = image.data;
    image.data = '';
    return content;
  });
  return images.length > 0 ? { data: JSON.stringify(light), images } : { data };
}

function joinImages(frame: LoggedFrame): string {
  if (!frame.images) return frame.data;
  const full: unknown = JSON.parse(frame.data);
  const { images } = frame;
  imagesOf(full).forEach((image, index) => {
    image.data = images[index] ?? '';
  });
  return JSON.stringify(full);
}

function createSessionFrameLog(): SessionFrameLog {
  // Map iteration order is insertion order: re-inserting on every write keeps
  // the least recently written session first.
  const logs = new Map<string, SessionLog>();
  // The last number issued per session, kept when the session's frames are
  // dropped. Restarting a dropped session at 1 made every page that had
  // applied more of it discard its new frames as already seen, until the
  // count caught up. One number per session this process has broadcast for.
  const issued = new Map<string, number>();
  // Frames that hold image data, oldest first.
  const withImages = new Set<LoggedFrame>();
  let imageChars = 0;

  function forgetImages(frame: LoggedFrame): void {
    if (!withImages.delete(frame)) return;
    for (const image of frame.images ?? []) imageChars -= image.length;
    frame.images = null;
  }
  function dropSession(sessionId: string): void {
    logs.get(sessionId)?.frames.forEach(forgetImages);
    logs.delete(sessionId);
  }

  return {
    epoch: randomBytes(8).toString('hex'),

    sequence(sessionId, msg) {
      if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
        throw new Error('Session frame log requires a non-empty session id');
      }
      if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) {
        throw new Error('Session frame log requires an object message');
      }
      const seq = (issued.get(sessionId) ?? 0) + 1;
      const { seq: _callerSeq, stream: _callerStream, ...frame } = msg as Record<string, unknown>;
      const payload = (frame as { payload?: { sessionId?: unknown } }).payload;
      const named = payload && typeof payload === 'object' ? payload.sessionId : undefined;
      const data = JSON.stringify(
        named === sessionId ? { ...frame, seq } : { ...frame, seq, stream: sessionId },
      );
      const entry: LoggedFrame = {
        seq,
        bytes: 0,
        ...(imagesOf(frame).length > 0 ? splitImages(data) : { data }),
      };
      entry.bytes = Buffer.byteLength(entry.data, 'utf8');
      issued.set(sessionId, seq);
      if (entry.bytes > MAX_BYTES) {
        dropSession(sessionId);
        return data;
      }

      let log = logs.get(sessionId);
      if (log) logs.delete(sessionId);
      else log = { frames: [], bytes: 0 };
      logs.set(sessionId, log);
      if (logs.size > MAX_SESSIONS) {
        const oldest = logs.keys().next().value;
        if (oldest !== undefined) dropSession(oldest);
      }
      log.frames.push(entry);
      log.bytes += entry.bytes;
      if (entry.images) {
        withImages.add(entry);
        for (const image of entry.images) imageChars += image.length;
        for (const old of withImages) {
          if (imageChars <= MAX_IMAGE_CHARS) break;
          forgetImages(old);
        }
      }
      while (log.frames.length > MAX_FRAMES || (log.bytes > MAX_BYTES && log.frames.length > 1)) {
        const dropped = log.frames.shift();
        if (!dropped) break;
        log.bytes -= dropped.bytes;
        forgetImages(dropped);
      }
      return data;
    },

    since(sessionId, afterSeq) {
      if (!Number.isInteger(afterSeq) || afterSeq < 0) return null;
      const last = issued.get(sessionId) ?? 0;
      if (afterSeq > last) return null;
      if (afterSeq === last) return [];
      const log = logs.get(sessionId);
      if (!log) return null;
      const oldest = log.frames[0]?.seq;
      const newest = log.frames[log.frames.length - 1]?.seq;
      if (oldest === undefined || oldest > afterSeq + 1 || newest !== last) return null;
      const missed = log.frames.filter((f) => f.seq > afterSeq);
      // A message without its pictures would be wrong for good; the replay has them.
      if (missed.some((f) => f.images === null)) return null;
      return missed.map(joinImages);
    },
  };
}

let processLog: SessionFrameLog | null = null;

/**
 * The frame log of this process. Both WebUI hosts (the standalone server and
 * the CLI's `--webui`) broadcast through it, and a process runs one of them,
 * so one epoch per process is one epoch per server.
 */
export function webuiSessionFrameLog(): SessionFrameLog {
  processLog ??= createSessionFrameLog();
  return processLog;
}
