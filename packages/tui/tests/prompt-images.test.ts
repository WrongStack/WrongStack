import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { InputBuilder } from '@wrongstack/core/agent';
import { DefaultAttachmentStore } from '@wrongstack/core/storage';
import { expect, it } from 'vitest';
import { attachPromptImages } from '../src/prompt-images.js';

it('submits local paths outside the project as images and leaves invalid files alone', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'prompt-'));
  try {
    const builder = new InputBuilder({
      store: new DefaultAttachmentStore(),
      pasteLineThreshold: 3,
      pasteCharThreshold: 500,
    });
    const file = path.join(dir, 'sample image.png');
    const plain = path.join(dir, 'sample.png');
    const invalid = path.join(dir, 'invalid.png');
    const data =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await writeFile(file, Buffer.from(data, 'base64'));
    await writeFile(plain, Buffer.from(data, 'base64'));
    await writeFile(invalid, 'not an image');
    const register = builder.registerImage.bind(builder);
    expect(await attachPromptImages(`"${invalid}"`, register)).toBe(`"${invalid}"`);
    for (const prompt of [`look "${file}"`, `'${file}'`, plain]) {
      builder.appendText(await attachPromptImages(prompt, register));
      expect(await builder.submit()).toContainEqual(
        expect.objectContaining({ type: 'image', source: expect.objectContaining({ data }) }),
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
