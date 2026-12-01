import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  globalSetup: undefined,
  globalTeardown: undefined,
  use: { ...base.use, actionTimeout: 15_000, trace: 'retain-on-failure' },
  testMatch: [
    '**/f5-resilience.spec.ts',
    '**/four-tab-live-runs.spec.ts',
    '**/four-tab-no-mixing.spec.ts',
    '**/worklist-per-session.spec.ts',
  ],
});
