import { lstat, open } from 'node:fs/promises';
import path from 'node:path';

const limit = 10 * 1024 * 1024;

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6))) return 'image/gif';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  return undefined;
}

async function load(file: string, remaining: number) {
  if (!(await lstat(file)).isFile()) return;
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size || stat.size > remaining) return;
    const bytes = Buffer.alloc(stat.size);
    if ((await handle.read(bytes)).bytesRead !== stat.size) return;
    const type = imageType(bytes);
    return type ? { bytes, type } : undefined;
  } finally {
    await handle.close();
  }
}

// Only the original terminal input, never a refinement, expanded paste or mesh notice.
export async function attachPromptImages(
  text: string,
  register: (data: string, type: string) => Promise<string>,
) {
  let remaining = limit;
  let output = '';
  let offset = 0;
  let attempts = 0;
  for (const match of text.matchAll(/(?<!\S)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|(\S+))(?=\s|$)/g)) {
    const file = match[1] ?? match[2] ?? match[3];
    if (
      !file ||
      !path.isAbsolute(file) ||
      /^[\\/]{2}/.test(file) ||
      !/\.(?:png|jpe?g|gif|webp)$/i.test(file)
    )
      continue;
    if (++attempts > 8) break;
    const image = await load(file, remaining).catch(() => undefined);
    if (!image) continue;
    remaining -= image.bytes.length;
    output +=
      text.slice(offset, match.index) +
      (await register(image.bytes.toString('base64'), image.type));
    offset = match.index + match[0].length;
  }
  return output + text.slice(offset);
}
