import type { InputReader, Mode, ModeStore, SlashCommand } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import { color, writeOut } from '@wrongstack/core/utils';
import type { SlashCommandContext } from './command-context.js';

/**
 * Persist a `mode_changed` event onto the active session writer so a resumed
 * session can replay the mode-switch marker (the event type is defined and
 * consumed by the TUI/analyzer but had no producer). Best-effort — session
 * recording must never break the mode switch. Mirrors the direct-append
 * pattern used by the skill tool for `skill_activated`.
 */
function emitModeChanged(context: Context | undefined, from: string, to: string): void {
  if (!context?.session || from === to) return;
  void context.session
    .append({ type: 'mode_changed', ts: new Date().toISOString(), from, to })
    .catch(() => {
      /* best-effort */
    });
}

/**
 * Interactive mode picker — arrow-key navigation, Enter to select, q to quit.
 * Shows all available modes with the active one marked.
 */
async function runModePicker(modeStore: ModeStore, reader: InputReader): Promise<Mode | undefined> {
  const modes = await modeStore.listModes();
  if (modes.length === 0) return undefined;
  const active = await modeStore.getActiveMode();
  const activeIdx = modes.findIndex((m) => m.id === active?.id);

  let cursor = Math.max(activeIdx, 0);

  const render = (currentCursor: number) => {
    const lines: string[] = [];
    lines.push(`\n${color.bold(color.amber('WrongStack') + color.dim(' — Mode Selection'))}\n`);
    lines.push(color.dim('  ↑↓ navigate   Enter select   q quit\n'));
    lines.push('');
    for (const [i, m] of modes.entries()) {
      const mark = m.id === active?.id ? color.green(' [active]') : '';
      const prefix = i === currentCursor ? color.bold('❯ ') : '  ';
      const name = i === currentCursor ? color.bold(m.name) : m.name;
      lines.push(`  ${prefix}${name}  ${color.dim(m.description)}${mark}`);
    }
    lines.push('');
    return lines.join('\n');
  };

  writeOut(render(cursor));

  // Arrow keys and Enter for selection; q to quit
  const options = [
    { key: '\x1b[A', label: '↑', value: 'up' },
    { key: '\x1b[B', label: '↓', value: 'down' },
    { key: '\r', label: 'Enter', value: 'enter' },
    { key: 'q', label: 'q', value: 'quit' },
  ];

  while (true) {
    const answer = await reader.readKey('', options);
    if (answer === 'quit') return undefined;
    if (answer === 'enter') return modes[cursor];
    if (answer === 'up') {
      cursor = cursor > 0 ? cursor - 1 : modes.length - 1;
    } else if (answer === 'down') {
      cursor = cursor < modes.length - 1 ? cursor + 1 : 0;
    }
    // Re-render at current cursor position
    writeOut('\x1b[J'); // Clear from cursor to end of screen
    writeOut(render(cursor));
  }
}

export function buildModeCommand(
  opts: SlashCommandContext & { modeStore?: ModeStore | undefined },
): SlashCommand {
  return {
    name: 'mode',
    category: 'Config',
    description: 'Switch or view the current mode',
    help: [
      'Usage:',
      '  /mode              Show current mode and available modes',
      '  /mode <id>         Switch to a different mode',
      '',
      'Available mode families:',
      '  Token-saving: brief, review-lite, audit-lite, plan-lite, debug-lite, test-lite, refactor-lite, research-lite',
      '  Deep/full:     code-reviewer, code-auditor, architect, debugger, tester, devops, refactorer, ui-design, teach, learn, research-web',
      '',
      'Examples:',
      '  /mode brief          Ultra-compact responses',
      '  /mode review-lite    Narrow changed-file review',
      '  /mode code-reviewer  Full correctness/security review',
      '  /mode teach          Mentor-style explanations',
      '  /mode learn          Guided practice with hints and feedback',
    ].join('\n'),
    async run(args, ctx) {
      const modeStore = opts.modeStore;
      if (!modeStore) {
        return { message: 'Mode store not available in this context.' };
      }

      const modes = await modeStore.listModes();
      const active = await modeStore.getActiveMode();

      if (!args.trim()) {
        // TUI mode: open the inline mode picker through the panel bridge.
        if (opts.onPanelOpen?.current) {
          const opened = opts.onPanelOpen.current('modePickerOpen');
          if (opened) return { message: '' };
        }

        // Interactive picker when no args
        if (opts.inputReader) {
          const selected = await runModePicker(modeStore, opts.inputReader);
          if (!selected) {
            return { message: 'Mode selection cancelled.' };
          }
          await modeStore.setActiveMode(selected.id);
          ctx?.state?.setMeta?.('mode', selected.id);
          emitModeChanged(opts.context, active?.id ?? 'default', selected.id);
          return {
            message: `Switched to "${selected.name}" mode.\n${selected.description}`,
          };
        }

        // Fallback: text list
        const lines = [`Current mode: ${active?.name ?? 'none'}`, '', 'Available modes:'];
        for (const m of modes) {
          const mark = m.id === active?.id ? ' [active]' : '';
          lines.push(`  ${m.id} — ${m.description}${mark}`);
        }
        return { message: lines.join('\n') };
      }

      const target = args.trim().toLowerCase();
      const targetMode = modes.find((m) => m.id === target);

      if (!targetMode) {
        const available = modes.map((m) => m.id).join(', ');
        return { message: `Unknown mode "${target}". Available: ${available}` };
      }

      await modeStore.setActiveMode(targetMode.id);
      ctx?.state?.setMeta?.('mode', targetMode.id);
      emitModeChanged(opts.context, active?.id ?? 'default', targetMode.id);
      return {
        message: `Switched to "${targetMode.name}" mode.\n${targetMode.description}`,
      };
    },
  };
}
