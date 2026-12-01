import type { Config } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import {
  desktopPinnedPromptVariant,
  pinDesktopPromptConfig,
} from '../src/server/desktop-prompt-pin.js';

const config = { systemPrompt: { variant: 'pro' } } as Config;

describe('desktop prompt pin', () => {
  it('keeps one process on the variant that tab was opened with', () => {
    expect(desktopPinnedPromptVariant({ WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT: 'quick' })).toBe(
      'quick',
    );
    expect(desktopPinnedPromptVariant({ WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT: 'huge' })).toBe(
      undefined,
    );
    expect(
      pinDesktopPromptConfig(config, { WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT: 'lite' })
        .systemPrompt?.variant,
    ).toBe('lite');
    expect(config.systemPrompt?.variant).toBe('pro');
  });
});
