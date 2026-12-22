import { validateAgainstSchema } from '@wrongstack/core/utils';
import { describe, expect, it } from 'vitest';
import costTracker from '../src/cost-tracker/index.js';
import fileWatcher from '../src/file-watcher/index.js';
import semverBump from '../src/semver-bump/index.js';
import shellCheck from '../src/shell-check/index.js';
import templateEngine from '../src/template-engine/index.js';

/** Nothing read these options, but saved configs still hold them. The plugin loader and `/doctor` both validate this way. */
describe('options earlier versions offered', () => {
  it.each([
    [costTracker, { trackPerModel: true, trackPerUser: false }],
    [fileWatcher, { watchOnStartup: ['src'], autoUnwatchOnExit: true }],
    [semverBump, { changelogFile: 'CHANGELOG.md' }],
    [shellCheck, { autoScanOnBash: false }],
    [templateEngine, { templateDir: './templates', strictVariables: false }],
  ])('$name still accepts them', (plugin, options) => {
    if (!plugin.configSchema) throw new Error('no schema');
    expect(validateAgainstSchema(options, plugin.configSchema).errors).toEqual([]);
  });
});
