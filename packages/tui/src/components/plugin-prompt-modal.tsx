import { theme } from '../theme.js';
import { panelChrome, PanelTitle, panelFocus } from './panel-chrome.js';
import type { PluginPromptOptions } from '@wrongstack/contracts/types/plugin';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Box, Text, useInput } from '../ink.js';
import { isLeakedMouseInput } from '../mouse.js';
import { pickerBackspace } from '../picker-text-input.js';
import { encodeOsc7501Status, type ProgramBlockedKind } from '../terminal-protocols.js';
import { sanitizeTerminalText } from '../terminal-width.js';
import { panelWindow } from './monitor-shell.js';

export interface PluginPromptModalProps {
  owner: string;
  opts: PluginPromptOptions<string>;
  onResolve: (value: string | boolean | null) => void;
}

export function PluginPromptModal({
  owner,
  opts,
  onResolve,
}: PluginPromptModalProps): React.ReactElement {
  const options = opts.options ?? [];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [confirmChoice, setConfirmChoice] = useState(true);
  const [textValue, setTextValue] = useState('');

  useEffect(() => {
    if (!process.stdout.isTTY || process.env['WRONGSTACK_NO_OSC_STATUS'] === '1') return;
    const blockedKind: ProgramBlockedKind =
      opts.blockedKind ?? (opts.kind === 'confirm' ? 'permission' : 'question');
    try {
      process.stdout.write(
        encodeOsc7501Status({
          state: 'blocked',
          kind: blockedKind,
          app: 'wrongstack',
          msg: opts.title,
        }),
      );
    } catch {
      // stdout closed — ignore.
    }
    return () => {
      try {
        process.stdout.write(encodeOsc7501Status({ state: 'idle', app: 'wrongstack' }));
      } catch {
        // stdout closed — ignore.
      }
    };
  }, [opts.blockedKind, opts.kind, opts.title]);

  useInput(
    (input, key) => {
      // A pasted "y" must not answer a confirm prompt.
      if (key.paste && opts.kind !== 'input') return;
      // Ink hands an SGR mouse report to every handler as plain text; a click
      // must not type it into the input field.
      if (!key.paste && input && isLeakedMouseInput(input)) return;
      if (key.escape) {
        onResolve(null);
        return;
      }

      if (opts.kind === 'confirm') {
        if (key.leftArrow || key.rightArrow || key.tab) {
          setConfirmChoice((prev) => !prev);
          return;
        }
        if (input === 'y' || input === 'Y') {
          onResolve(true);
          return;
        }
        if (input === 'n' || input === 'N') {
          onResolve(false);
          return;
        }
        if (key.return) {
          onResolve(confirmChoice);
        }
        return;
      }

      if (opts.kind === 'select') {
        if (options.length === 0) {
          if (key.return) onResolve(null);
          return;
        }
        if (key.upArrow) {
          setSelectedIndex((prev) => (prev - 1 + options.length) % options.length);
          return;
        }
        if (key.downArrow) {
          setSelectedIndex((prev) => (prev + 1) % options.length);
          return;
        }
        if (key.return) {
          const picked = options[selectedIndex];
          onResolve(picked ? picked.value : null);
        }
        return;
      }

      // kind === 'input'
      if (key.return) {
        onResolve(textValue);
        return;
      }
      if (key.backspace || key.delete) {
        setTextValue(pickerBackspace);
        return;
      }
      if (input && !key.ctrl && !key.meta) {
        const clean = sanitizeTerminalText(input).replace(/[\r\n]/gu, '');
        if (clean) {
          setTextValue((prev) => (prev + clean).slice(0, 512));
        }
      }
    },
    { paste: true },
  );

  const safeOwner = sanitizeTerminalText(owner);
  const safeTitle = sanitizeTerminalText(opts.title);
  const safeMessage = opts.message ? sanitizeTerminalText(opts.message) : undefined;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <Box justifyContent="space-between">
        <PanelTitle>{`[${safeOwner}] ${safeTitle}`}</PanelTitle>
        <Text dimColor>{'Esc cancel'}</Text>
      </Box>
      {safeMessage ? <Text>{safeMessage}</Text> : null}

      {opts.kind === 'confirm' ? (
        <Box marginTop={1} gap={2}>
          <Text bold={confirmChoice} color={confirmChoice ? 'green' : undefined}>
            {confirmChoice ? '● [Yes] (y)' : '○  Yes  (y)'}
          </Text>
          <Text bold={!confirmChoice} color={!confirmChoice ? 'yellow' : undefined}>
            {!confirmChoice ? '● [No] (n)' : '○  No  (n)'}
          </Text>
        </Box>
      ) : opts.kind === 'select' ? (
        <Box flexDirection="column" marginTop={1}>
          {options.length === 0 ? (
            <Text dimColor>{'No options provided (Enter/Esc to close)'}</Text>
          ) : (
            (() => {
              // Keep the keyboard cursor inside the rendered window. A fixed
              // first-12 slice silently hid every selection past the fold.
              const window = panelWindow(options.length, selectedIndex, 12);
              const visible = options.slice(window.start, window.end);
              return (
                <>
                  {window.above > 0 ? <Text dimColor>{`  ↑ ${window.above} more`}</Text> : null}
                  {visible.map((opt, idx) => {
                    const index = window.start + idx;
                    const active = index === selectedIndex;
                    return (
                      <Text
                        key={`${opt.value}-${index}`}
                        {...panelFocus(active)}
                        color={active ? panelChrome.focus : undefined}
                        bold={active}
                      >
                        {`${active ? '❯ ' : '  '}${sanitizeTerminalText(opt.label)}`}
                        {opt.hint ? (
                          <Text dimColor>{` — ${sanitizeTerminalText(opt.hint)}`}</Text>
                        ) : null}
                      </Text>
                    );
                  })}
                  {window.below > 0 ? <Text dimColor>{`  ↓ ${window.below} more`}</Text> : null}
                </>
              );
            })()
          )}
        </Box>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          <Text>
            <Text color={theme.accent}>{'> '}</Text>
            <Text>{textValue}</Text>
            <Text inverse> </Text>
          </Text>
        </Box>
      )}
    </Box>
  );
}
