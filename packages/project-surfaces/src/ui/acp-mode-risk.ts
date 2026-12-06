/**
 * How far an ACP agent's own operating mode lets it act without asking. Kept as an explicit list
 * per agent family: a mode name means different things to different agents ("auto" is Claude
 * Code's classifier approvals but Codex's default), and a safety tint that guesses is worse than
 * none. Modes not listed get no tint.
 */
export type AcpModeRisk = 'danger' | 'caution';

const RISKS: ReadonlyArray<{
  agents: ReadonlySet<string>;
  modes: Readonly<Record<string, AcpModeRisk>>;
}> = [
  {
    // Claude Code: bypassPermissions runs every tool without a prompt.
    agents: new Set(['claude-code', 'claude-acp']),
    modes: { bypassPermissions: 'danger', acceptEdits: 'caution', auto: 'caution' },
  },
  {
    // Codex ACP: full access drops the sandbox and the approval prompts. Newer adapters name it
    // `agent-full-access` (their `agent` is workspace-write with approval on request), older
    // ones `full-access`.
    agents: new Set(['codex-acp', 'codex-cli']),
    modes: { 'agent-full-access': 'danger', 'full-access': 'danger' },
  },
  {
    agents: new Set(['command-code']),
    modes: { bypass: 'danger', 'auto-accept': 'caution' },
  },
  {
    agents: new Set(['kimi', 'kimi-code']),
    modes: { yolo: 'caution', auto: 'danger' },
  },
  {
    agents: new Set(['qwen-code']),
    modes: { yolo: 'danger', 'auto-edit': 'caution', auto: 'caution' },
  },
  {
    agents: new Set(['goose']),
    modes: { auto: 'danger', smart_approve: 'caution' },
  },
  {
    agents: new Set(['antigravity-acp']),
    modes: { 'accept-edits': 'caution', auto: 'caution' },
  },
  {
    agents: new Set(['factory-droid']),
    modes: { 'auto-low': 'caution', 'auto-medium': 'caution', 'auto-high': 'danger' },
  },
  {
    agents: new Set(['gemini-cli', 'gemini']),
    modes: { yolo: 'danger', autoEdit: 'caution', 'auto-edit': 'caution' },
  },
  {
    agents: new Set(['copilot', 'github-copilot-cli']),
    modes: {
      autopilot: 'danger',
      'https://agentclientprotocol.com/protocol/session-modes#autopilot': 'danger',
    },
  },
];

const GENERIC_DANGER = new Set([
  'yolo',
  'bypass',
  'bypasspermissions',
  'bypass-permissions',
  'bypass_permissions',
  'full-access',
  'full_access',
  'agent-full-access',
  'autopilot',
  'dangerously-skip-permissions',
  'dont-ask',
  'dontask',
]);

const GENERIC_CAUTION = new Set([
  'auto-edit',
  'auto_edit',
  'autoedit',
  'accept-edits',
  'accept_edits',
  'acceptedits',
  'auto-accept',
  'auto_accept',
]);

export function acpModeRisk(agentId: string, value: string): AcpModeRisk | undefined {
  const family = RISKS.find((entry) => entry.agents.has(agentId));
  if (family) {
    return Object.hasOwn(family.modes, value) ? family.modes[value] : undefined;
  }
  const tail = value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value;
  const normalized = tail.trim().toLowerCase();
  if (GENERIC_DANGER.has(normalized)) return 'danger';
  if (GENERIC_CAUTION.has(normalized)) return 'caution';
  return undefined;
}
