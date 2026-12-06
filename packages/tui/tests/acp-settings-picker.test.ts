// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  type AcpPickerHost,
  adjacentAcpChoice,
  buildAcpPickerRows,
  filterAcpChoices,
} from '../src/acp-settings-picker-model.js';
import { EMPTY_KEY, type KeyEvent } from '../src/components/input.js';
import { useAcpPicker } from '../src/hooks/use-acp-picker.js';

const key = (over: Partial<KeyEvent> = {}): KeyEvent => ({ ...EMPTY_KEY, ...over });

describe('TUI AcpSettingsPicker model', () => {
  it('orders model -> effort -> extra options -> native modes with YOLO risk tagging', () => {
    const rows = buildAcpPickerRows(
      'codex-cli',
      [
        {
          id: 'reasoning_effort',
          name: 'Reasoning effort',
          category: 'thought_level',
          currentValue: 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
          ],
        },
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'gpt-6.2-sol',
          options: [
            { value: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
            { value: 'gpt-5.4', name: 'GPT-5.4' },
          ],
        },
      ],
      [
        {
          id: 'mode',
          name: 'Session mode',
          category: 'mode',
          currentValue: 'agent-full-access',
          options: [
            { value: 'agent', name: 'Agent' },
            { value: 'agent-full-access', name: 'Full Access' },
          ],
          selectableValues: ['agent', 'agent-full-access'],
        },
        {
          id: 'collaboration_mode',
          name: 'Collaboration mode',
          category: 'collaboration_mode',
          currentValue: 'plan',
          options: [
            { value: 'default', name: 'Default' },
            { value: 'plan', name: 'Plan' },
          ],
          selectableValues: ['default', 'plan'],
        },
      ],
    );

    expect(rows.map((r) => `${r.kind}:${r.id}`)).toEqual([
      'option:model',
      'option:reasoning_effort',
      'mode:mode',
      'mode:collaboration_mode',
    ]);
    expect(rows[2]?.currentRisk).toBe('danger');
    expect(adjacentAcpChoice(rows[1]!, 1)?.value).toBe('high');
    expect(adjacentAcpChoice(rows[1]!, -1)?.value).toBe('low');
  });

  it('filters large ACP model catalogs (e.g. OpenCode 429 models) cleanly and disables inline cycling', () => {
    const options = Array.from({ length: 100 }, (_, i) => ({
      value: i === 42 ? 'anthropic/claude-sonnet-4' : `provider/model-${i}`,
      name: i === 42 ? 'Claude Sonnet 4' : `Model ${i}`,
    }));
    const [row] = buildAcpPickerRows(
      'opencode',
      [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'provider/model-0',
          options,
        },
      ],
      [],
    );

    expect(adjacentAcpChoice(row!, 1)).toBeUndefined();
    const matches = filterAcpChoices(row!.choices, 'sonnet');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.value).toBe('anthropic/claude-sonnet-4');
  });

  it('drives full keyboard flow in useAcpPicker (open, inline cycle, search, apply, refresh, reset, esc)', async () => {
    const emptyKey: KeyEvent = key();
    const host: AcpPickerHost = {
      load: vi.fn(async () => ({
        options: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            currentValue: 'opus',
            options: [
              { value: 'opus', name: 'Claude Opus' },
              { value: 'sonnet', name: 'Claude Sonnet' },
            ],
          },
          {
            id: 'effort',
            name: 'Effort',
            category: 'thought_level',
            currentValue: 'medium',
            options: [
              { value: 'low', name: 'Low' },
              { value: 'medium', name: 'Medium' },
              { value: 'high', name: 'High' },
            ],
          },
        ],
        modes: [
          {
            id: 'mode',
            name: 'Session mode',
            category: 'mode',
            currentValue: 'default',
            options: [
              { value: 'default', name: 'Default' },
              { value: 'bypassPermissions', name: 'Bypass' },
            ],
            selectableValues: ['default', 'bypassPermissions'],
          },
        ],
      })),
      setOption: vi.fn(async (_agent, id, value) => [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: id === 'model' ? value : 'opus',
          options: [
            { value: 'opus', name: 'Claude Opus' },
            { value: 'sonnet', name: 'Claude Sonnet' },
          ],
        },
        {
          id: 'effort',
          name: 'Effort',
          category: 'thought_level',
          currentValue: id === 'effort' ? value : 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
          ],
        },
      ]),
      setMode: vi.fn(async (_agent, _id, value) => [
        {
          id: 'mode',
          name: 'Session mode',
          category: 'mode',
          currentValue: value,
          options: [
            { value: 'default', name: 'Default' },
            { value: 'bypassPermissions', name: 'Bypass' },
          ],
          selectableValues: ['default', 'bypassPermissions'],
        },
      ]),
      reset: vi.fn(async () => []),
    };

    const { result } = renderHook(() => useAcpPicker(host));
    act(() => {
      result.current.openAcpPicker('claude-code');
    });
    await waitFor(() => expect(result.current.acpPicker.loading).toBe(false));

    // Enter choices sub-view for Model (row 0), type 'sonnet', press Enter.
    act(() => {
      result.current.handleAcpPickerKey('', emptyKey, true);
    });
    expect(result.current.acpPicker.view).toBe('choices');
    act(() => {
      result.current.handleAcpPickerKey('sonnet', emptyKey, false);
    });
    expect(result.current.acpPicker.searchQuery).toBe('sonnet');
    act(() => {
      result.current.handleAcpPickerKey('', emptyKey, true);
    });
    await waitFor(() =>
      expect(host.setOption).toHaveBeenCalledWith('claude-code', 'model', 'sonnet'),
    );
    expect(result.current.acpPicker.view).toBe('rows');

    // Move down twice to Session mode and cycle right -> bypassPermissions (YOLO).
    act(() => {
      result.current.handleAcpPickerKey('', key({ downArrow: true }), false);
      result.current.handleAcpPickerKey('', key({ downArrow: true }), false);
    });
    act(() => {
      result.current.handleAcpPickerKey('', key({ rightArrow: true }), false);
    });
    await waitFor(() =>
      expect(host.setMode).toHaveBeenCalledWith('claude-code', 'mode', 'bypassPermissions'),
    );

    // Press 'r' to force refresh (bypassCache: true), 'R' to reset, 'Esc' to close.
    act(() => {
      result.current.handleAcpPickerKey('r', emptyKey, false);
    });
    await waitFor(() => expect(host.load).toHaveBeenCalledWith('claude-code', true));

    act(() => {
      result.current.handleAcpPickerKey('R', emptyKey, false);
    });
    await waitFor(() => expect(host.reset).toHaveBeenCalledWith('claude-code'));

    act(() => {
      result.current.handleAcpPickerKey('', key({ escape: true }), false);
    });
    expect(result.current.acpPicker.open).toBe(false);
  });
});
