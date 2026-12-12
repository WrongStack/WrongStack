import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  agentPrompt,
  clearProjectSkillAugmentation,
  saveProjectSkillAugmentation,
  updateProjectAgentKnowledge,
  updateProjectAgentLearned,
  updateProjectAgentLearningPolicy,
} from '../src/index.js';

describe('agentPrompt overlay cache invalidation (F3156)', () => {
  it('invalidates cached prompts when learning.json, knowledge.json, or skills/*.md change mid-process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-prompt-overlay-'));
    const prevRoot = process.env.WRONGSTACK_PROJECT_ROOT;
    const prevInstr = process.env.WRONGSTACK_AGENT_INSTRUCTIONS_DIR;
    try {
      process.env.WRONGSTACK_PROJECT_ROOT = dir;
      delete process.env.WRONGSTACK_AGENT_INSTRUCTIONS_DIR;

      updateProjectAgentLearned('executor', 'Always run targeted vitest before full suite.', dir);
      const initial = agentPrompt('executor');
      expect(initial).toContain('Always run targeted vitest');

      updateProjectAgentLearningPolicy('executor', { enabled: false }, dir);
      const paused = agentPrompt('executor');
      expect(paused).not.toContain('Always run targeted vitest');

      updateProjectAgentKnowledge(
        'executor',
        {
          role: 'executor',
          checklist: ['Verify Bun version'],
          liveQueries: {},
          verifyThreshold: 0.5,
        },
        dir,
      );
      const withKnowledge = agentPrompt('executor');
      expect(withKnowledge).toContain('Verify Bun version');

      saveProjectSkillAugmentation('executor', 'custom-deploy', '# Deploy\n- Check health', dir);
      const withSkill = agentPrompt('executor');
      expect(withSkill).toContain('custom-deploy');

      clearProjectSkillAugmentation('executor', 'custom-deploy', dir);
      const withoutSkill = agentPrompt('executor');
      expect(withoutSkill).not.toContain('custom-deploy');
    } finally {
      if (prevRoot === undefined) delete process.env.WRONGSTACK_PROJECT_ROOT;
      else process.env.WRONGSTACK_PROJECT_ROOT = prevRoot;
      if (prevInstr === undefined) delete process.env.WRONGSTACK_AGENT_INSTRUCTIONS_DIR;
      else process.env.WRONGSTACK_AGENT_INSTRUCTIONS_DIR = prevInstr;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
