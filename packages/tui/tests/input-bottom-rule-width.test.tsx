import { describe, expect, it } from 'vitest';
import { Input } from '../src/components/input.js';
import { displayWidth } from '../src/terminal-width.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

/** The composer's bottom rule closes the frame in the last column at every width. */
describe('Input bottom rule', () => {
  it.each([
    [80, '? shortcuts · / commands · /panels to open a panel'],
    [24, '? help · / cmds'],
  ])(
    'shows a fitting discovery hint at %i columns only on an empty draft',
    async (columns, hint) => {
      const onKey = () => {};
      const view = renderRealTty(<Input value="" cursor={0} onKey={onKey} />, { columns, rows: 8 });
      try {
        await settle();
        expect(view.lines().join('\n')).toContain(hint);
        view.rerender(<Input value="draft" cursor={5} onKey={onKey} />);
        await settle();
        expect(view.lines().join('\n')).not.toContain(hint);
      } finally {
        view.unmount();
      }
    },
  );
  it('keeps the scroll counter and corner without drawing a full-width rule', async () => {
    const columns = 80;
    const value = 'draft\n'.repeat(30);
    const view = renderRealTty(<Input value={value} cursor={value.length} onKey={() => {}} />, {
      columns,
      rows: 18,
    });
    try {
      await settle();
      const footer =
        view
          .lines()
          .find((line) => line.startsWith('╰─'))
          ?.trimEnd() ?? '';
      expect(footer).toMatch(/\d+\/31 +╯$/);
      expect(footer).not.toContain('──');
      expect(displayWidth(footer)).toBe(columns);
    } finally {
      view.unmount();
    }
  });
  it.each([24, 30, 36, 40, 44, 45, 46, 60, 80])('fills exactly %i columns', async (columns) => {
    const view = renderRealTty(<Input value="" cursor={0} onKey={() => {}} />, {
      columns,
      rows: 8,
    });
    try {
      await settle();
      const rule = view.lines().find((line) => line.startsWith('╰─'));
      expect(rule).toBeDefined();
      expect(rule?.trimEnd().endsWith('╯')).toBe(true);
      expect(displayWidth(rule!.trimEnd())).toBe(columns);
    } finally {
      view.unmount();
    }
  });
});
