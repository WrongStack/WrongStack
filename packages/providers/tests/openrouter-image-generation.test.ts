import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isOpenRouterBaseUrl,
  isOpenRouterChatImageModel,
  openRouterChatImagesBody,
  openRouterChatImagesUrl,
  openRouterImagesUrl,
  parseOpenAIImages,
  parseOpenRouterChatImages,
} from '../src/image-generation.js';
import { OpenAIProvider } from '../src/openai.js';

describe('OpenRouter image generation wire helpers', () => {
  it('detects OpenRouter base URLs and builds /images and /chat/completions endpoints', () => {
    expect(isOpenRouterBaseUrl('https://openrouter.ai/api/v1')).toBe(true);
    expect(isOpenRouterBaseUrl('https://api.openai.com/v1')).toBe(false);

    expect(openRouterImagesUrl('https://openrouter.ai/api/v1')).toBe(
      'https://openrouter.ai/api/v1/images',
    );
    expect(openRouterImagesUrl('https://openrouter.ai/api/v1/chat/completions')).toBe(
      'https://openrouter.ai/api/v1/images',
    );
    expect(openRouterChatImagesUrl('https://openrouter.ai/api/v1')).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
  });

  it('classifies chat-based vs dedicated OpenRouter image models', () => {
    expect(isOpenRouterChatImageModel('google/gemini-2.5-flash-image-preview')).toBe(true);
    expect(isOpenRouterChatImageModel('openai/gpt-5-image')).toBe(true);
    expect(isOpenRouterChatImageModel('black-forest-labs/flux.2-pro')).toBe(false);
  });

  it('parses data-URI images from both POST /images and POST /chat/completions', () => {
    const dedicated = parseOpenAIImages({
      data: [{ url: 'data:image/webp;base64,UklGRg==', revised_prompt: 'clean' }],
    });
    expect(dedicated.images).toEqual([{ data: 'UklGRg==', mediaType: 'image/webp' }]);
    expect(dedicated.text).toBe('clean');

    const chat = parseOpenRouterChatImages({
      choices: [
        {
          message: {
            content: 'Generated artwork',
            images: [{ image_url: { url: 'data:image/png;base64,iVBORw0=' } }],
          },
        },
      ],
    });
    expect(chat.images).toEqual([{ data: 'iVBORw0=', mediaType: 'image/png' }]);
    expect(chat.text).toBe('Generated artwork');

    const body = openRouterChatImagesBody({
      model: 'google/gemini-2.5-flash-image-preview',
      prompt: 'A neon fox',
      size: '1024x1536',
    });
    expect(body).toMatchObject({
      model: 'google/gemini-2.5-flash-image-preview',
      modalities: ['image', 'text'],
      image_config: { aspect_ratio: '2:3' },
    });
  });
});

describe('OpenAIProvider.generateImage on OpenRouter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('routes dedicated OpenRouter image models to POST /api/v1/images', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      calls.push(String(url));
      return Response.json({
        data: [{ b64_json: 'AAAA' }],
        output_format: 'png',
      });
    });

    const provider = new OpenAIProvider({
      id: 'openrouter',
      apiKey: 'or-test-key',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    const res = await provider.generateImage(
      { model: 'black-forest-labs/flux.2-pro', prompt: 'sunset' },
      { signal: new AbortController().signal },
    );
    expect(calls).toEqual(['https://openrouter.ai/api/v1/images']);
    expect(res.images).toEqual([{ data: 'AAAA', mediaType: 'image/png' }]);
  });

  it('routes Gemini/GPT-5 image models to POST /api/v1/chat/completions with modalities', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return Response.json({
        choices: [
          {
            message: {
              content: 'Here it is',
              images: [{ image_url: { url: 'data:image/png;base64,BBBB' } }],
            },
          },
        ],
      });
    });

    const provider = new OpenAIProvider({
      id: 'openrouter',
      apiKey: 'or-test-key',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    const res = await provider.generateImage(
      { model: 'google/gemini-2.5-flash-image-preview', prompt: 'mountain' },
      { signal: new AbortController().signal },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(calls[0]?.body['modalities']).toEqual(['image', 'text']);
    expect(res.images).toEqual([{ data: 'BBBB', mediaType: 'image/png' }]);
    expect(res.text).toBe('Here it is');
  });

  it('falls back to /chat/completions when POST /images returns 404 for a model', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const s = String(url);
      urls.push(s);
      if (s.endsWith('/images')) {
        return new Response(JSON.stringify({ error: { message: 'Not supported on /images' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return Response.json({
        choices: [
          {
            message: {
              images: [{ image_url: { url: 'data:image/jpeg;base64,CCCC' } }],
            },
          },
        ],
      });
    });

    const provider = new OpenAIProvider({
      id: 'openrouter',
      apiKey: 'or-test-key',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    const res = await provider.generateImage(
      { model: 'vendor/custom-image-model', prompt: 'ocean' },
      { signal: new AbortController().signal },
    );
    expect(urls).toEqual([
      'https://openrouter.ai/api/v1/images',
      'https://openrouter.ai/api/v1/chat/completions',
    ]);
    expect(res.images).toEqual([{ data: 'CCCC', mediaType: 'image/jpeg' }]);
  });
});
