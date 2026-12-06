import { describe, expect, it } from 'vitest';
import { classifyDestructiveCommand } from '../../src/security/yolo-risk.js';

function verdict(command: string): string | undefined {
  return classifyDestructiveCommand(command, undefined);
}

/**
 * GNU coreutils let `cp`, `mv` and `install` name their DESTINATION DIRECTORY
 * through an option (`-t DIR`, `--target-directory[=]DIR`). The planted file's
 * NAME is the caller-chosen source basename, so the positional scans in
 * `hasWriteToAgentStateRoot` read the destination as the bare last operand and
 * `cp -t ~/.wrongstack planted.json` wrote into the trust anchor ungated while
 * `cp planted.json ~/.wrongstack/trust.json` was classified `agent-state`.
 */
describe('YOLO gate: GNU --target-directory destination', () => {
  it('gates cp/mv/install -t DIR when DIR is the agent state root', () => {
    const cases = [
      'cp -t ~/.wrongstack planted.json',
      'mv -t ~/.wrongstack planted.json',
      'install -t ~/.wrongstack planted.json',
      'cp --target-directory=~/.wrongstack planted.json',
      'cp --target-directory ~/.wrongstack planted.json',
    ];
    for (const command of cases) {
      expect(verdict(command), `ungated: ${command}`).toBe('agent-state');
    }
  });

  it('leaves benign destinations alone', () => {
    expect(verdict('cp -t ./build planted.json')).toBeUndefined();
    // A benign subtree of the root stays silent — the same strictness the
    // archive-extraction rule documents for `tar -C ~/.wrongstack/cache`.
    expect(verdict('cp -t ~/.wrongstack/cache planted.json')).toBeUndefined();
  });

  it('still gates the positional spelling onto a sensitive basename', () => {
    expect(verdict('cp planted.json ~/.wrongstack/trust.json')).toBe('agent-state');
  });
});
