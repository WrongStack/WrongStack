import { realpathSync } from 'node:fs';
import { categories, check } from './lib/temp-registry.mjs';
import { companion } from './temp-companion.mjs';

export default {
  name: 'temp-companion',
  version: '0.1.0',
  apiVersion: '^0.1.10',
  description: 'Task-scoped WrongStack scratch with governed retention',
  capabilities: { tools: true, llm: true, slashCommands: true },
  setup(api) {
    const mode = () => process.env.WRONGSTACK_TEMP_MODE ?? 'observe';
    api.slashCommands.register({
      name: 'temp',
      category: 'Inspect',
      argsHint: '[status|preview|history]',
      description: 'Inspect registered WrongStack scratch, expiry and cleanup history',
      async run(args, ctx) {
        const view = args.trim() || 'status';
        if (!['status', 'preview', 'history'].includes(view))
          return { message: 'Usage: /temp [status|preview|history]' };
        check(ctx?.cwd, 'Missing command working directory');
        const action = view === 'history' ? 'history' : 'status';
        const report = await companion({ action }, { root: ctx.cwd, mode });
        const data = view === 'preview' ? report.preview : (report.history ?? report.largest);
        const summary =
          report.entries === undefined
            ? ''
            : ` · ${report.entries} registered · ${report.bytes} bytes · ${report.eligible} eligible`;
        return {
          message: `Temp Companion: ${report.mode}${summary}\n${JSON.stringify(data ?? [], null, 2)}`,
        };
      },
    });
    api.tools.register({
      name: 'temp_companion',
      permission: 'confirm',
      mutating: true,
      capabilities: ['fs.write', 'shell.arbitrary'],
      description:
        'Before creating scratch, allocate with category and short non-sensitive purpose. Write only in place to the returned file. Finish by id after all writers close; mark disposable only if reproducible. Finish and cycle can clean expired outputs in Auto. Status and history never remove anything.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: {
            type: 'string',
            enum: [
              'status',
              'history',
              'allocate',
              'finish',
              'renew',
              'protect',
              'analyze',
              'cycle',
            ],
          },
          id: { type: 'string', pattern: '^[a-f0-9]{32}$' },
          category: { type: 'string', enum: categories },
          purpose: { type: 'string', maxLength: 160 },
          disposable: { type: 'boolean' },
        },
      },
      async execute(input, ctx, opts) {
        const root = realpathSync.native(ctx.projectRoot);
        const session = ctx.session?.id;
        const owner = session
          ? JSON.stringify([session, ctx.agentId ?? 'leader', ctx.meta?.subagentTaskId ?? null])
          : null;
        let index = 0;
        const remove =
          owner && ctx.nestedToolCall && opts.toolUseId
            ? async (command) => {
                check(
                  realpathSync.native(ctx.workingDir ?? root) === root,
                  'Cleanup requires project root',
                );
                const response = await ctx.nestedToolCall({
                  name: 'bash',
                  input: { command },
                  parentToolUseId: opts.toolUseId,
                  index: ++index,
                });
                return response.isError === false;
              }
            : undefined;
        return companion(input, { root, owner, mode, llm: api.llm, signal: opts.signal, remove });
      },
    });
  },
};
