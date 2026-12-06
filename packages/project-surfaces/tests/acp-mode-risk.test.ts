import { describe, expect, it } from 'vitest';
import { acpModeRisk } from '../src/ui/acp-mode-risk.js';

describe('acpModeRisk', () => {
  it('classifies Gemini CLI and Copilot autopilot modes', () => {
    expect(acpModeRisk('gemini-cli', 'yolo')).toBe('danger');
    expect(acpModeRisk('gemini-cli', 'autoEdit')).toBe('caution');
    expect(acpModeRisk('gemini', 'auto-edit')).toBe('caution');
    expect(
      acpModeRisk('copilot', 'https://agentclientprotocol.com/protocol/session-modes#autopilot'),
    ).toBe('danger');
    expect(acpModeRisk('copilot', 'agent')).toBeUndefined();
  });

  it('classifies unambiguous YOLO / bypass / auto-edit modes for unprofiled ACP clients', () => {
    expect(acpModeRisk('custom-acp-agent', 'yolo')).toBe('danger');
    expect(acpModeRisk('custom-acp-agent', 'bypassPermissions')).toBe('danger');
    expect(acpModeRisk('custom-acp-agent', 'full-access')).toBe('danger');
    expect(acpModeRisk('custom-acp-agent', 'auto-edit')).toBe('caution');
    expect(acpModeRisk('custom-acp-agent', 'acceptEdits')).toBe('caution');
    expect(acpModeRisk('custom-acp-agent', 'plan')).toBeUndefined();
    expect(acpModeRisk('custom-acp-agent', 'default')).toBeUndefined();
  });

  it('preserves explicit per-agent risk tables over generic heuristics', () => {
    expect(acpModeRisk('claude-code', 'bypassPermissions')).toBe('danger');
    expect(acpModeRisk('claude-code', 'auto')).toBe('caution');
    expect(acpModeRisk('claude-code', 'default')).toBeUndefined();
  });
});
