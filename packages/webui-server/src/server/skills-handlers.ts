/**
 * Shared skills WebSocket handlers for both the standalone WebUI server
 * (`packages/webui/src/server/index.ts`) and the CLI's `--webui` embedded
 * server (`packages/cli/src/webui-server.ts`).
 *
 * These were previously inlined in BOTH servers, and the CLI copy had
 * drifted — it only wired `skills.list`, so `skills.content` /
 * `skills.export` / `skills.update` (and install/uninstall/create/edit)
 * fell through to the "Unhandled message type" warning even though the
 * SkillsPanel sends them. Extracting the full set here gives both servers
 * one source of truth. Each function handles the full request→response
 * cycle for one message type; callers drop them into their switch:
 *
 *   case 'skills.content': return handleSkillsContent(ws, skillsCtx, msg);
 *
 * The logic is a verbatim lift of the standalone's inline cases — only the
 * dependency references changed (`skillLoader`/`skillInstaller`/
 * `projectRoot` → `ctx.*`, local `send`/`errMessage` → imported helpers).
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { SkillLoader } from '@wrongstack/contracts/types';
import {
  collectSkillFiles,
  generateSkillSkeleton,
  parseSkillFrontmatter,
  type SkillInstaller,
  writeSkeletonSkill,
} from '@wrongstack/core/skills';
import { atomicWrite, resolveWstackPaths } from '@wrongstack/core/utils';
import type { WebSocket } from 'ws';
import { validateSkillsCreatePayload, validateSkillsEditPayload } from './ws-payload-validation.js';
import { errMessage, send, withRequestId } from './ws-utils.js';
import { createZipBuffer, type ZipEntryInput } from './zip.js';

// The runtime catalog is intentionally first-wins. Management also needs
// independent project/profile copies, never arbitrary client-provided paths.
function managedShadows(loader: SkillLoader) {
  return (loader.diagnostics?.().shadowed ?? []).filter(
    (entry) => entry.source === 'project' || entry.source === 'user',
  );
}

function resolveSkillCopy(
  loader: SkillLoader,
  entries: Awaited<ReturnType<SkillLoader['listEntries']>>,
  name: string,
  payload: Record<string, unknown> | undefined,
  operation: 'read' | 'edit',
) {
  const source = payload?.['source'];
  const expectedPath = payload?.['path'];
  const matchesName = (entry: { name: string }) => entry.name.toLowerCase() === name.toLowerCase();
  // Legacy name-only reads resolve like the runtime; never guess on a write.
  if (operation === 'read' && source === undefined && expectedPath === undefined)
    return entries.find(matchesName);
  const matches = [...entries, ...managedShadows(loader)].filter(
    (entry) =>
      matchesName(entry) &&
      (source === undefined || source === entry.source) &&
      (expectedPath === undefined || expectedPath === entry.path),
  );
  if (matches.length > 1) throw new Error('Multiple skills match. Select a specific skill copy.');
  return matches[0];
}

export interface SkillsContext {
  /** Backs skills.list/content/edit/export. Absent ⇒ feature disabled. */
  skillLoader: SkillLoader | undefined;
  /** Backs skills.install/uninstall/update. Absent ⇒ those ops disabled. */
  skillInstaller: SkillInstaller | undefined;
  /** Project root — used by skills.create to write `.wrongstack/skills/…`. */
  projectRoot: string;
  /** Project skills directory, normally `<project>/.wrongstack/skills`. */
  projectSkillsDir?: string | undefined;
  /** Profile skills directory, normally `~/.wrongstack/profiles/<name>/skills`. */
  globalSkillsDir?: string | undefined;
}

function payloadObject(msg: unknown): Record<string, unknown> | undefined {
  if (!msg || typeof msg !== 'object') return undefined;
  const payload = (msg as { payload?: unknown }).payload;
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : undefined;
}

// ── Shared handlers ───────────────────────────────────────────────────

/**
 * List installed skills. Enriches each manifest with the source URL + git
 * ref recorded by the installer (when present), so the panel can show
 * provenance and offer update/uninstall.
 */
export async function handleSkillsList(
  ws: WebSocket,
  ctx: SkillsContext,
  msg?: unknown,
): Promise<void> {
  if (!ctx.skillLoader) {
    send(ws, {
      type: 'skills.list',
      payload: withRequestId(msg, { skills: [], enabled: false }),
    });
    return;
  }
  try {
    // Management views request disk discovery; mention pickers still use the cached catalog.
    if (payloadObject(msg)?.['refresh'] === true) ctx.skillLoader.invalidateCache();
    const manifests = await ctx.skillLoader.list();
    const entries = await ctx.skillLoader.listEntries();
    const byName = new Map(entries.map((e) => [e.name, e]));
    const installed = new Map<string, { sourceUrl: string; ref: string }>();
    if (ctx.skillInstaller) {
      try {
        for (const entry of await ctx.skillInstaller.listInstalled()) {
          installed.set(entry.scope + ':' + entry.name, {
            sourceUrl: entry.source,
            ref: entry.ref,
          });
        }
      } catch {
        // Missing provenance must not prevent browsing or imply ownership.
      }
    }
    const provenance = (entry: { name: string; source: string; path: string }) => {
      // Installer destinations are named for the skill, unlike arbitrary authored folders.
      if (path.basename(path.dirname(entry.path)) === entry.name)
        return installed.get(entry.source + ':' + entry.name) ?? { sourceUrl: '', ref: '' };
      return { sourceUrl: '', ref: '' };
    };
    const shadowed = [];
    for (const entry of managedShadows(ctx.skillLoader)) {
      try {
        const fm = parseSkillFrontmatter(await fs.readFile(entry.path, 'utf8'));
        if (fm.name !== entry.name || !fm.description) continue;
        shadowed.push({
          name: entry.name,
          path: entry.path,
          source: entry.source,
          description: fm.description,
          version: fm.version ?? '',
          trigger: fm.trigger ?? '',
          scope: [],
          ...provenance(entry),
        });
      } catch (error) {
        // Missing or unreadable shadow copies must not hide the effective catalog.
        const code = (error as NodeJS.ErrnoException).code;
        if (!code || !['ENOENT', 'EISDIR', 'ENOTDIR', 'EACCES', 'EPERM'].includes(code))
          throw error;
      }
    }
    send(ws, {
      type: 'skills.list',
      payload: withRequestId(msg, {
        enabled: true,
        ...(shadowed.length ? { shadowed } : {}),
        skills: manifests.map((m) => ({
          name: m.name,
          description: m.description,
          version: m.version ?? '',
          source: m.source,
          ...(m.originTool ? { originTool: m.originTool } : {}),
          ...provenance(m),
          path: m.path,
          trigger: byName.get(m.name)?.trigger ?? '',
          scope: byName.get(m.name)?.scope ?? [],
        })),
      }),
    });
  } catch (err) {
    send(ws, {
      type: 'skills.list',
      payload: withRequestId(msg, {
        skills: [],
        enabled: true,
        error: errMessage(err),
      }),
    });
  }
}

/**
 * Read a single skill's body + its directory's related files + which other
 * skills reference it by name. Powers the skill detail/preview view.
 */
export async function handleSkillsContent(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  if (!ctx.skillLoader) {
    send(ws, {
      type: 'skills.content',
      payload: withRequestId(msg, {
        name: '',
        body: '',
        path: '',
        source: '',
        relatedFiles: [],
        references: [],
        error: 'Skills not enabled',
      }),
    });
    return;
  }
  const contentPayload = payloadObject(msg);
  const rawName = contentPayload?.['name'];
  const source = typeof contentPayload?.['source'] === 'string' ? contentPayload['source'] : '';
  if (typeof rawName !== 'string' || !rawName.trim()) {
    send(ws, {
      type: 'skills.content',
      payload: withRequestId(msg, {
        name: '',
        body: '',
        path: '',
        source: '',
        relatedFiles: [],
        references: [],
        error: 'Skill name is required',
      }),
    });
    return;
  }
  const name = rawName;
  try {
    const entries = await ctx.skillLoader.listEntries();
    const entry = resolveSkillCopy(ctx.skillLoader, entries, name, contentPayload, 'read');
    if (!entry) {
      send(ws, {
        type: 'skills.content',
        payload: withRequestId(msg, {
          name,
          body: '',
          path: '',
          source,
          relatedFiles: [],
          references: [],
          error: `Skill "${name}" not found`,
        }),
      });
      return;
    }
    // Read body directly from path — avoids re-running find() which re-reads all SKILL.md files
    const body = await fs.readFile(entry.path, 'utf8');
    const skillDir = path.dirname(entry.path);

    // Related files — other files in the same skill directory
    let relatedFiles: string[] = [];
    try {
      const files = await fs.readdir(skillDir);
      relatedFiles = files
        .filter((f) => f !== path.basename(entry.path))
        .map((f) => path.join(skillDir, f));
    } catch {
      // Non-fatal
    }

    // References — which other skills reference this one (by name)
    // Read all other skill bodies in parallel, keyed by name for O(1) lookup
    const nameLower = name.toLowerCase();
    const refResults = await Promise.all(
      entries
        .filter((e) => e.name.toLowerCase() !== nameLower)
        .map(async (e): Promise<[string, boolean]> => {
          try {
            // Use entry.path directly to skip find() overhead
            const content = await fs.readFile(e.path, 'utf8');
            return [e.name, content.toLowerCase().includes(nameLower)];
          } catch {
            return [e.name, false];
          }
        }),
    );
    const refs = refResults.filter(([, hasRef]) => hasRef).map(([n]) => n);

    send(ws, {
      type: 'skills.content',
      payload: withRequestId(msg, {
        name,
        body,
        path: entry.path,
        source: entry.source,
        relatedFiles,
        references: refs,
      }),
    });
  } catch (err) {
    send(ws, {
      type: 'skills.content',
      payload: withRequestId(msg, {
        name,
        body: '',
        path: '',
        source,
        relatedFiles: [],
        references: [],
        error: errMessage(err),
      }),
    });
  }
}

/**
 * Install a skill from a git ref (`owner/repo` or URL). Optional `global`
 * installs into the user-wide skills dir instead of the project's.
 */
export async function handleSkillsInstall(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  if (!ctx.skillInstaller) {
    send(ws, {
      type: 'skills.installed',
      payload: { success: false, error: 'Skills not enabled' },
    });
    return;
  }
  const installPayload = payloadObject(msg);
  const ref = installPayload?.['ref'];
  if (typeof ref !== 'string' || !ref.trim()) {
    send(ws, {
      type: 'skills.installed',
      payload: {
        success: false,
        error: 'Skill reference is required (e.g. owner/repo or https://github.com/owner/repo)',
      },
    });
    return;
  }
  const global = installPayload?.['global'];
  if (global !== undefined && typeof global !== 'boolean') {
    send(ws, {
      type: 'skills.installed',
      payload: { success: false, error: 'skills.install payload.global must be a boolean' },
    });
    return;
  }
  try {
    const results = await ctx.skillInstaller.install(ref.trim(), {
      global,
    });
    send(ws, {
      type: 'skills.installed',
      payload: {
        success: true,
        results,
        error: null,
      },
    });
  } catch (err) {
    send(ws, {
      type: 'skills.installed',
      payload: {
        success: false,
        error: errMessage(err),
      },
    });
  }
}

/**
 * Uninstall a skill by name. Optional `global` restricts/Targets the
 * user-wide install.
 */
export async function handleSkillsUninstall(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  if (!ctx.skillInstaller) {
    send(ws, {
      type: 'skills.uninstalled',
      payload: { success: false, error: 'Skills not enabled' },
    });
    return;
  }
  const uninstallPayload = payloadObject(msg);
  const name = uninstallPayload?.['name'];
  if (typeof name !== 'string' || !name.trim()) {
    send(ws, {
      type: 'skills.uninstalled',
      payload: { success: false, error: 'Skill name is required' },
    });
    return;
  }
  const global = uninstallPayload?.['global'];
  if (global !== undefined && typeof global !== 'boolean') {
    send(ws, {
      type: 'skills.uninstalled',
      payload: { success: false, error: 'skills.uninstall payload.global must be a boolean' },
    });
    return;
  }
  try {
    await ctx.skillInstaller.uninstall(name.trim(), {
      global,
    });
    send(ws, { type: 'skills.uninstalled', payload: { success: true, error: null } });
  } catch (err) {
    send(ws, { type: 'skills.uninstalled', payload: { success: false, error: errMessage(err) } });
  }
}

/**
 * An unscoped catalog check compares both scopes. Writes default to the project
 * like /skill-update; updating the profile requires an explicit global: true.
 */
export async function handleSkillsUpdate(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  if (!ctx.skillInstaller) {
    send(ws, { type: 'skills.updated', payload: { success: false, error: 'Skills not enabled' } });
    return;
  }
  const updatePayload = payloadObject(msg);
  const rawName = updatePayload?.['name'];
  if (rawName !== undefined && (typeof rawName !== 'string' || !rawName.trim())) {
    send(ws, {
      type: 'skills.updated',
      payload: { success: false, error: 'Skill name must be a non-empty string when provided' },
    });
    return;
  }
  const global = updatePayload?.['global'];
  if (global !== undefined && typeof global !== 'boolean') {
    send(ws, {
      type: 'skills.updated',
      payload: { success: false, error: 'skills.update payload.global must be a boolean' },
    });
    return;
  }
  try {
    // A distinct request type fails closed on older servers. Never interpret
    // a payload flag or a failed check as permission to install.
    const check =
      typeof msg === 'object' &&
      msg !== null &&
      'type' in msg &&
      msg.type === 'skills.checkUpdates';
    const result = check
      ? await ctx.skillInstaller.checkForUpdates(rawName?.trim(), { global })
      : await ctx.skillInstaller.update(rawName?.trim(), { global: global ?? false });
    send(ws, { type: 'skills.updated', payload: { success: true, error: null, ...result } });
  } catch (err) {
    send(ws, { type: 'skills.updated', payload: { success: false, error: errMessage(err) } });
  }
}

/**
 * Scaffold a new project- or global-scoped skill from a name + description.
 * Writes a templated `SKILL.md` under `.wrongstack/skills/<name>/` (project)
 * or the user-wide skills dir (global).
 */
export async function handleSkillsCreate(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  const parsed = validateSkillsCreatePayload(payloadObject(msg));
  if (!parsed.ok) {
    send(ws, { type: 'skills.created', payload: { success: false, error: parsed.message } });
    return;
  }
  const createPayload = parsed.value;
  try {
    const targetDir =
      createPayload.scope === 'global'
        ? path.join(
            ctx.globalSkillsDir ??
              resolveWstackPaths({ projectRoot: ctx.projectRoot }).globalSkills,
            createPayload.name.trim(),
          )
        : path.join(
            ctx.projectSkillsDir ?? path.join(ctx.projectRoot, '.wrongstack', 'skills'),
            createPayload.name.trim(),
          );

    // Check if directory already exists
    try {
      await fs.access(targetDir);
      send(ws, {
        type: 'skills.created',
        payload: { success: false, error: `Skill "${createPayload.name}" already exists` },
      });
      return;
    } catch {
      // Directory does not exist — good
    }

    await fs.mkdir(targetDir, { recursive: true });

    const skillContent = generateSkillSkeleton({
      name: createPayload.name.trim(),
      description: createPayload.description,
    });
    await writeSkeletonSkill(path.dirname(targetDir), skillContent);

    // Invalidate the SkillLoader cache so the new skill appears immediately
    // in skills.list and the system prompt builder. Without this, the
    // DefaultSkillLoader caches its results and the skill would stay invisible
    // until the next process restart.
    ctx.skillLoader?.invalidateCache();

    send(ws, {
      type: 'skills.created',
      payload: {
        success: true,
        error: null,
        skill: {
          name: createPayload.name.trim(),
          path: path.join(targetDir, 'SKILL.md'),
          scope: createPayload.scope,
        },
      },
    });
  } catch (err) {
    send(ws, { type: 'skills.created', payload: { success: false, error: errMessage(err) } });
  }
}

/**
 * Overwrite a skill's body. Refuses bundled skills (read-only) and unknown
 * names.
 */
export async function handleSkillsEdit(
  ws: WebSocket,
  ctx: SkillsContext,
  msg: unknown,
): Promise<void> {
  if (!ctx.skillLoader) {
    send(ws, { type: 'skills.edited', payload: { success: false, error: 'Skills not enabled' } });
    return;
  }
  const parsed = validateSkillsEditPayload(payloadObject(msg));
  if (!parsed.ok) {
    send(ws, { type: 'skills.edited', payload: { success: false, error: parsed.message } });
    return;
  }
  const editPayload = parsed.value;
  try {
    const entries = await ctx.skillLoader.listEntries();
    const entry = resolveSkillCopy(
      ctx.skillLoader,
      entries,
      editPayload.name,
      payloadObject(msg),
      'edit',
    );
    if (!entry) {
      send(ws, {
        type: 'skills.edited',
        payload: { success: false, error: `Skill "${editPayload.name}" not found` },
      });
      return;
    }
    // Only allow editing WrongStack-managed skills (project/user). Bundled and
    // foreign (.claude/*, extra) sources are read-only — editing them would
    // write into another tool's directory.
    if (entry.source !== 'project' && entry.source !== 'user') {
      const label = entry.source === 'bundled' ? 'Bundled' : 'Foreign (read-only)';
      send(ws, {
        type: 'skills.edited',
        payload: { success: false, error: `${label} skills cannot be edited` },
      });
      return;
    }
    // Checked immediately before the write: an edit based on an older read is refused instead of
    // replacing a newer save from another window.
    if (
      editPayload.expectedBody !== undefined &&
      (await fs.readFile(entry.path, 'utf8').catch(() => null)) !== editPayload.expectedBody
    ) {
      send(ws, {
        type: 'skills.edited',
        payload: {
          success: false,
          error: 'This skill changed since it was read. Reload it before saving.',
        },
      });
      return;
    }
    await atomicWrite(entry.path, editPayload.body);
    // Invalidate the SkillLoader cache so the edited body is picked up
    // immediately by readBody and the system prompt builder.
    ctx.skillLoader?.invalidateCache();
    send(ws, { type: 'skills.edited', payload: { success: true, error: null } });
  } catch (err) {
    send(ws, { type: 'skills.edited', payload: { success: false, error: errMessage(err) } });
  }
}

/**
 * Export every readable skill as a base64-encoded zip (one folder per skill,
 * each with its `SKILL.md`). Powers the panel's "Export all" button.
 */
export async function handleSkillsExport(ws: WebSocket, ctx: SkillsContext): Promise<void> {
  if (!ctx.skillLoader) {
    send(ws, {
      type: 'skills.exported',
      payload: { zipBase64: '', skillCount: 0, error: 'Skills not enabled' },
    });
    return;
  }
  try {
    const entries = await ctx.skillLoader.listEntries();
    const zipEntries: ZipEntryInput[] = [];
    let skillCount = 0;
    for (const entry of entries) {
      try {
        const body = await ctx.skillLoader!.readBody(entry.name);
        const safeName = entry.name.replace(/[\\/]/g, '_');
        const packageEntries: ZipEntryInput[] = [{ name: `${safeName}/SKILL.md`, data: body }];
        if (entry.path) {
          const root = path.dirname(entry.path);
          for (const file of await collectSkillFiles(root)) {
            if (file === 'SKILL.md') continue;
            packageEntries.push({
              name: `${safeName}/${file.split(path.sep).join('/')}`,
              data: await fs.readFile(path.join(root, file)),
            });
          }
        }
        zipEntries.push(...packageEntries);
        skillCount++;
      } catch (error) {
        if (entry.path)
          throw new Error(`Cannot export complete skill "${entry.name}": ${errMessage(error)}`);
        // Virtual loaders may expose an unreadable entry without a filesystem path.
      }
    }
    const zipBuffer = createZipBuffer(zipEntries);
    const zipBase64 = zipBuffer.toString('base64');
    send(ws, {
      type: 'skills.exported',
      payload: { zipBase64, skillCount, error: undefined },
    });
  } catch (err) {
    send(ws, {
      type: 'skills.exported',
      payload: { zipBase64: '', skillCount: 0, error: errMessage(err) },
    });
  }
}
