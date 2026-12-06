import { beforeEach, describe, expect, it } from 'vitest';
import { WS_HANDLERS } from '@/hooks/ws-handlers';
import { handleToolExecuted, handleToolStarted } from '@/hooks/ws-handlers/chat-handlers';
import { useChatStore } from '@/stores';
import { useAcpCommandsStore } from '@/stores/acp-commands-store';
import { acpModeKey, useAcpModeStore } from '@/stores/acp-mode-store';
import type { WSServerMessage } from '@/types';

function envelope(type: string, payload: Record<string, unknown>): WSServerMessage {
  return { type, payload } as WSServerMessage;
}

describe('ACP tool view projection in WebUI chat handlers', () => {
  beforeEach(() => {
    useChatStore.getState().clearMessages();
  });

  it('re-prefixes MCP server from view so ToolLedgerCard renders the server badge', () => {
    handleToolStarted(
      envelope('tool.started', {
        id: 'mcp-1',
        name: 'mcp__github__search_code',
        input: { q: 'acp' },
        view: { name: 'search_code', server: 'github', input: { q: 'acp' } },
      }),
    );

    const msg = useChatStore.getState().messages.find((m) => m.toolUseId === 'mcp-1');
    expect(msg?.toolName).toBe('mcp__github__search_code');
    expect(msg?.toolInput).toEqual({ q: 'acp' });
  });

  it('upgrades toolName and toolInput when ACP view arrives at tool.executed (e.g. Codex diffs)', () => {
    handleToolStarted(
      envelope('tool.started', {
        id: 'codex-edit-1',
        name: 'Editing files',
        input: undefined,
      }),
    );

    const before = useChatStore.getState().messages.find((m) => m.toolUseId === 'codex-edit-1');
    expect(before?.toolName).toBe('Editing files');
    expect(before?.toolInput).toBeUndefined();

    handleToolExecuted(
      envelope('tool.executed', {
        id: 'codex-edit-1',
        name: 'Editing files',
        ok: true,
        durationMs: 42,
        output: 'updated',
        view: {
          name: 'edit',
          input: { path: 'src/App.tsx', old_string: 'const a = 1;', new_string: 'const a = 2;' },
        },
      }),
    );

    const after = useChatStore.getState().messages.find((m) => m.toolUseId === 'codex-edit-1');
    expect(after?.toolName).toBe('edit');
    expect(after?.toolInput).toEqual({
      path: 'src/App.tsx',
      old_string: 'const a = 1;',
      new_string: 'const a = 2;',
    });
    expect(after?.toolResult).toBe('updated');
    expect(after?.isError).toBe(false);
  });

  it('syncs useAcpModeStore live when an unsolicited acp.mode broadcast arrives', () => {
    useAcpModeStore.setState({ byKey: {} });
    WS_HANDLERS['acp.mode']?.(
      envelope('acp.mode', {
        ok: true,
        agentId: 'claude-code',
        sessionId: 'sess-live',
        modes: [
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            currentValue: 'acceptEdits',
            options: [
              { value: 'default', name: 'Default' },
              { value: 'acceptEdits', name: 'Accept Edits' },
            ],
            selectableValues: ['default', 'acceptEdits'],
          },
        ],
      }),
    );

    const recorded = useAcpModeStore.getState().byKey[acpModeKey('sess-live', 'claude-code')];
    expect(recorded).toHaveLength(1);
    expect(recorded?.[0]?.currentValue).toBe('acceptEdits');
  });

  it('syncs useAcpCommandsStore live when an unsolicited acp.commands broadcast arrives', () => {
    useAcpCommandsStore.setState({ bySession: {} });
    WS_HANDLERS['acp.commands']?.(
      envelope('acp.commands', {
        ok: true,
        agentId: 'codex-cli',
        sessionId: 'sess-live',
        commands: [
          { name: 'review', description: 'Review diff', inputHint: '[branch]' },
          { name: 'bad name!', description: 'filtered out' },
        ],
      }),
    );

    const entry = useAcpCommandsStore.getState().bySession['sess-live'];
    expect(entry?.agentId).toBe('codex-cli');
    expect(entry?.commands).toEqual([
      { name: 'review', description: 'Review diff', inputHint: '[branch]' },
    ]);
  });
});
