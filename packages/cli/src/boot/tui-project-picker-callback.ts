/**
 * TUI project picker callbacks — extracted from the runTui() options literal.
 *
 * Phase C step 3. getProjectPickerItems loads project items from the
 * global manifest; onProjectSelect re-roots the live TUI process to the
 * selected project via switchProjectInPlace, which refuses while work runs.
 *
 * Reads mutable state (projectRoot, wpaths) from TuiRuntimeState.
 */
import * as path from 'node:path';
import { color } from '@wrongstack/core/utils';
import type { TerminalRenderer } from '../renderer.js';
import type { ProjectSwitchContext, ProjectSwitchRestart } from './tui-project-switch.js';
import type { TuiRuntimeState } from './tui-runtime-state.js';

export interface ProjectPickerContext {
  state: TuiRuntimeState;
  renderer: TerminalRenderer;
  switchCtx: ProjectSwitchContext;
  switchProjectInPlace: (
    targetRoot: string,
    displayName: string,
  ) => Promise<string | null | ProjectSwitchRestart>;
}

/**
 * Load project picker items from the global manifest.
 * Called each time the project picker panel opens (F1).
 */
export async function getProjectPickerItems(ctx: ProjectPickerContext) {
  const { buildPickerItems } = await import('../project-picker.js');
  return buildPickerItems({
    globalConfigPath: ctx.state.wpaths.globalConfig,
    currentProjectRoot: ctx.state.projectRoot,
  });
}

/**
 * Called when the user selects a project in the picker.
 * Another project asks for a restart: a new process opens it once this one has
 * shut down. "New session" stays in this process.
 */
export async function onProjectSelect(
  ctx: ProjectPickerContext,
  slug: string,
  kind: 'project' | 'action',
): Promise<string | null | ProjectSwitchRestart> {
  const { state, renderer, switchProjectInPlace } = ctx;

  try {
    if (kind === 'action') {
      if (slug === 'new-session') {
        const name = path.basename(state.projectRoot) || state.projectRoot;
        const err = await switchProjectInPlace(state.projectRoot, name);
        if (typeof err === 'string') renderer.write(color.red(`Project switch failed: ${err}\n`));
        return err;
      }
      // prev-sessions is handled inside the TUI (/resume picker).
      return null;
    }

    const { loadManifest, updateManifest } = await import('../services/project-manifest.js');
    const manifest = await loadManifest(state.wpaths.globalConfig);
    const project = manifest.projects.find((p) => p.slug === slug);
    if (!project) return `Project not found: ${slug}`;

    const targetRoot = path.resolve(project.root);
    if (path.resolve(state.projectRoot) === targetRoot) return null;

    await updateManifest(state.wpaths.globalConfig, (current) => {
      const entry = current.projects.find((p) => p.slug === slug);
      if (!entry) return false;
      entry.lastSeen = new Date().toISOString();
      return true;
    });

    const err = await switchProjectInPlace(targetRoot, project.name);
    if (typeof err === 'string') renderer.write(color.red(`Project switch failed: ${err}\n`));
    return err;
  } catch (err) {
    renderer.write(
      color.red(`Project switch failed: ${err instanceof Error ? err.message : String(err)}\n`),
    );
    return err instanceof Error ? err.message : String(err);
  }
}
