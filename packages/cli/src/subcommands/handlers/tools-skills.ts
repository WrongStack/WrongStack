import * as path from 'node:path';
import { launchSkillDirsFromEnv } from '@wrongstack/core/skills';
import { color } from '@wrongstack/core/utils';
import type { SubcommandHandler } from '../contracts.js';

export const toolsCmd: SubcommandHandler = async (args, deps) => {
  const verb = args[0] ?? '';
  if (['list', 'describe', 'run', 'batch', 'agent-guide', 'serve', 'catalog'].includes(verb)) {
    const { runToolsCli } = await import('./tools-cli.js');
    return runToolsCli(verb, args.slice(1), deps);
  }
  const reg = deps.toolRegistry;
  if (!reg) return 0;
  for (const { tool, owner } of reg.listWithOwner())
    deps.renderer.write(
      `  ${(tool.name === 'tool_script' ? 'tool_script / ToolFlow' : tool.name).padEnd(28)} ${color.dim(`[${owner}]`)} ${tool.permission}\n`,
    );
  return 0;
};

/**
 * `wstack skills [list] [--json]`. `--json` prints one document on stdout:
 * every loaded skill with its source layer and the folder it came from, the
 * per-run folders (`--skills-dir` / `WRONGSTACK_SKILLS_DIRS`), and the
 * shadowed/skipped diagnostics, so a launcher can confirm what loaded without
 * starting a session.
 */
export const skillsCmd: SubcommandHandler = async (args, deps) => {
  const json = deps.flags?.['json'] === true || args.includes('--json');
  if (json) {
    const skills = deps.skillLoader ? await deps.skillLoader.list() : [];
    const diag = deps.skillLoader?.diagnostics?.() ?? { skipped: [], shadowed: [] };
    const doc = {
      enabled: deps.skillLoader !== undefined && deps.config.features.skills !== false,
      launchDirs: launchSkillDirsFromEnv(),
      skills: skills.map((s) => ({
        name: s.name,
        description: s.description,
        source: s.source,
        ...(s.originTool ? { originTool: s.originTool } : {}),
        dir: path.dirname(path.dirname(s.path)),
        path: s.path,
      })),
      shadowed: diag.shadowed,
      skipped: diag.skipped,
    };
    // writeLine, not write: write renders markdown and would mangle `*`/`_`.
    deps.renderer.writeLine(JSON.stringify(doc, null, 2));
    return 0;
  }
  if (!deps.skillLoader) return 0;
  const list = await deps.skillLoader.list();
  for (const s of list)
    deps.renderer.write(
      `  ${s.name.padEnd(24)} ${color.dim(`[${s.source}]`)} ${s.description.split('\n')[0]}\n`,
    );
  return 0;
};
