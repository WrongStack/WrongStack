import type React from 'react';
import type { Action, State } from '../app-reducer.js';
import type { BrainPanelRow } from '../brain-panel-model.js';
import type { FKeyPanelEntry } from '../f-key-panels.js';
import type { PanelLauncherState } from '../panel-launcher.js';
import type { ReasoningEffort } from '../settings-contracts.js';
import type { AutonomyStage } from './use-statusline-state.js';

export interface PickerKeysHost {
  state: State;
  dispatch: React.Dispatch<Action>;
  lastEnterAtRef: { current: number };
  inputGateRef: { current: boolean };
  panelLauncherRef?: { current: PanelLauncherState } | undefined;

  switchProviderAndModel:
    | ((providerId: string, modelId: string) => string | null | Promise<string | null>)
    | undefined;
  setLiveProvider: ((v: string) => void) | undefined;
  setLiveModel: ((v: string) => void) | undefined;
  setActiveMaxContext: ((v: number | undefined) => void) | undefined;
  getAgentCtxMaxContext: () => number;
  activeMaxContext: number | undefined;
  currentContextTokens: number;
  currentProvider: string | undefined;
  currentModel: string | undefined;

  /**
   * Persist the reasoning effort chosen on the /model picker's effort strip.
   * Returns an error string (or a promise of one) on failure, null on success
   * — same contract as `saveSettings`, which is what the app wiring forwards to.
   */
  saveReasoningEffort:
    | ((effort: ReasoningEffort) => string | null | Promise<string | null>)
    | undefined;

  switchAutonomy: ((mode: AutonomyStage) => string | null) | undefined;
  submit: ((text: string) => void) | undefined;

  onAuthEnter: (() => void) | undefined;
  onAuthBack: (() => void) | undefined;
  onAuthShortcut: ((input: string) => void) | undefined;
  onAuthPromptSubmit: (() => void) | undefined;
  onAuthPromptCancel: (() => void) | undefined;
  onAuthConfirm: ((yes: boolean) => void) | undefined;
  onAuthFlowCancel: (() => void) | undefined;
  onAuthCtrlC: (() => void) | undefined;

  onPromptPickerEnter: (() => void) | undefined;
  onPromptPickerFavorite: (() => void) | undefined;
  onPromptPickerEdit: (() => void) | undefined;
  onResumePickerEnter: (() => Promise<void>) | undefined;
  onSessionsPanelEnter: (() => Promise<void>) | undefined;
  onProjectPickerEnter: (() => Promise<void>) | undefined;
  onSkillMentionPick?: ((name: string) => void) | undefined;
  onSlashPickerEnter: (() => void) | undefined;
  onSettingsPickerEnter: (() => void) | undefined;
  onPluginPickerToggle: (() => Promise<void> | void) | undefined;
  onMcpPickerToggle: (() => Promise<void> | void) | undefined;
  onMcpPickerRestart: (() => Promise<void> | void) | undefined;
  onMcpPickerSave?: (() => Promise<void> | void) | undefined;
  onToolsPickerToggle: (() => Promise<void> | void) | undefined;
  onHelpPanelEnter: (() => void) | undefined;
  onBrainRiskChange: ((delta: number) => void) | undefined;
  onBrainAdjust: ((row: BrainPanelRow, delta: number) => void) | undefined;
  onBrainEnter: ((row: BrainPanelRow) => void) | undefined;
  onBrainDelete: ((row: BrainPanelRow) => void) | undefined;
  onBrainVoterMod: ((index: number, mod: 'persona' | 'veto') => void) | undefined;
  onModelPicked: ((providerId: string, modelId: string) => void) | undefined;
  onShadowStart: (() => Promise<void> | void) | undefined;
  onShadowStop: (() => Promise<void> | void) | undefined;
  /** `/subagent-models` panel: edit the focused lane through the shared picker. */
  onSubagentLaneEdit: ((index: number) => void) | undefined;
  /** `/subagent-models` panel: clear the focused lane. */
  onSubagentLaneClear: ((index: number) => void) | undefined;
  /** `/subagent-models` panel: toggle `lock` (lanes vs leader) or `enabled`. */
  onSubagentPlanToggle: ((field: 'lock' | 'enabled' | 'followSessionModel') => void) | undefined;
  onFKeyPickerEnter: ((entry: FKeyPanelEntry) => void) | undefined;
  onPickerEnter: (() => Promise<void>) | undefined;
  /**
   * Enter-handler for the `/theme` picker. The key dispatcher delegates
   * the apply step here so the parent can call `setActiveTheme()` and
   * persist the choice to configStore. Optional — omitted hosts simply
   * leave Enter as a no-op (the picker still navigates, just doesn't apply).
   */
  onThemePickerEnter?: (() => void) | undefined;
  /** Interactive ACP settings picker key handler & opener. */
  handleAcpPickerKey?:
    | ((input: string, key: import('../components/input.js').KeyEvent, isEnter: boolean) => boolean)
    | undefined;
  openAcpPicker?: ((agentId: string) => void) | undefined;
  /**
   * Restores the preset that was live when the picker opened, keeping the
   * picker open. Optional — omitted hosts leave `u` inert.
   */
  onThemePickerUndo?: (() => void) | undefined;

  onSlashPickerTab: (() => void) | undefined;
}
