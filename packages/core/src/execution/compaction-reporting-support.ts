/** Max chars of collapse digest persisted to the session log line. */
export const MAX_DIGEST_LOG_CHARS = 4_000;

export function truncateDigest(digest: string): string {
  if (digest.length <= MAX_DIGEST_LOG_CHARS) return digest;
  // The digest is persisted as one JSONL `compaction` line: a cut through an emoji would be
  // written as a lone `\udXXX` escape that strict readers reject. Walk back off a high half.
  let end = MAX_DIGEST_LOG_CHARS;
  const last = digest.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${digest.slice(0, end)}… [+${digest.length - end} chars; full turns in session log]`;
}
