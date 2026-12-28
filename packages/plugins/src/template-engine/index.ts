/**
 * template-engine plugin — File template expansion with variable substitution.
 *
 * Tools registered:
 * - template_expand: Expand a template string with variables
 * - template_render: Read a template file and expand it
 * - template_create: Save a named template to the plugin store
 * - template_list: List all saved templates
 */

import { lstatSync, realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { type Plugin, ToolValidationError } from '@wrongstack/contracts/types';
import { releaseHandle, withinProject } from '../runtime/index.js';

const API_VERSION = '^0.1.10';

interface StoredTemplate {
  name: string;
  content: string;
  description?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

// Module-level state, shared between `setup` and `teardown`.
//
// Why module-level? The Plugin interface in @wrongstack/core does not
// thread state from `setup` → `teardown`. Keeping `templates` inside
// the setup closure made the Map unreachable from teardown, which
// would leak the saved-template store across plugin reload cycles
// (H1 audit pattern, 2026-06-03 — same shape as cron/file-watcher).
// With stable Map identity at module scope, teardown can finally
// reach the resource and clear it. Setup re-initializes the Map
// (idempotent re-init on plugin reload); teardown releases it.
const templates = new Map<string, StoredTemplate>();
const MAX_TEMPLATES = 256;
const MAX_TEMPLATE_NAME_CHARS = 128;
const MAX_TEMPLATE_CONTENT_CHARS = 256 * 1024;
const MAX_TEMPLATE_DESCRIPTION_CHARS = 4 * 1024;
const MAX_TOTAL_TEMPLATE_CHARS = 8 * 1024 * 1024;

function templateChars(template: StoredTemplate): number {
  return template.name.length + template.content.length + (template.description?.length ?? 0);
}

/**
 * Handle for the system-prompt contributor.
 *
 * Unlike `api.onEvent`, the host does NOT track prompt contributors for
 * automatic cleanup (`DefaultPluginAPI.registerSystemPromptContributor`
 * returns the unregister function and keeps no reference). Discarding it
 * meant every reload added another copy of the same prompt block, and
 * teardown left one behind entirely.
 */
let contributorUnregister: (() => void) | null = null;

// ---------------------------------------------------------------------------
// Template engine
// ---------------------------------------------------------------------------

const identity = (value: string): string => value;

function escapeHtmlValue(value: string): string {
  return (
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      // Single-quoted attributes are just as common; leaving `'` broke out of them.
      .replace(/'/g, '&#39;')
  );
}

function expandTemplate(
  template: string,
  variables: Record<string, string>,
  escapeValue: (value: string) => string = identity,
): string {
  let result = template;

  // Replace simple {{variable}} patterns (supporting hyphens and dots with optional whitespace)
  result = result.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, key) => {
    const value = Object.hasOwn(variables, key) ? variables[key] : undefined;
    if (value !== undefined) return escapeValue(String(value));
    return match; // leave unresolved
  });

  return result;
}

function expandConditionals(template: string, variables: Record<string, string>): string {
  // Skip complete loops: their conditions need the iteration's bindings.
  const tokens =
    /\{\{#each\s+[\w.-]+\s*\}\}[\s\S]*?\{\{\/each\}\}|\{\{#if\s+([\w.-]+)\s*\}\}|\{\{\/if\}\}/g;
  let open: { key: string; start: number; body: number } | undefined;
  let result = '';
  let cursor = 0;
  for (const match of template.matchAll(tokens)) {
    if (match[1] && !open) {
      open = { key: match[1], start: match.index, body: match.index + match[0].length };
    } else if (open && match[0] === '{{/if}}') {
      result += template.slice(cursor, open.start);
      const val = Object.hasOwn(variables, open.key) ? variables[open.key] : undefined;
      if (val !== undefined && val !== '' && val !== 'false' && val !== '0') {
        result += template.slice(open.body, match.index);
      }
      cursor = match.index + match[0].length;
      open = undefined;
    }
  }
  return result + template.slice(cursor);
}

function expandLoopBody(
  key: string,
  content: string,
  variables: Record<string, string>,
  escapeValue: (value: string) => string,
): string {
  const val = Object.hasOwn(variables, key) ? variables[key] : undefined;
  if (!val) return '';
  const renderItem = (item: string): string => {
    const scope = { ...variables, [key]: item, item };
    return expandTemplate(expandConditionals(content, scope), scope, escapeValue);
  };
  // If the variable value is a comma-separated list, expand each
  if (typeof val === 'string' && val.includes(',')) {
    const items = val.split(',').map((s) => s.trim());
    return items.map(renderItem).join('\n');
  }
  // A newline-separated list (LF or CRLF — the natural shape of pasted
  // multi-line output) iterates once per line, binding both the loop
  // variable and {{item}} like the comma branch. Trailing separators and
  // blank lines separate items, they are not items: a value ending in
  // `\n` must not gain a phantom empty iteration. Comma-separated values
  // keep precedence (the branch above).
  if (typeof val === 'string' && val.includes('\n')) {
    const items = val
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    return items.map(renderItem).join('\n');
  }
  // A one-element list iterates once: bind the iteration variable the
  // same way the comma branch does, so the documented block syntax
  // `{{#each items}}...{{item}}...{{/each}}` (see the comment above)
  // resolves for a single value too. `{{items}}` keeps resolving to the
  // whole value — `variables[key]` already is `val`, so nothing pinned
  // changes.
  return renderItem(val);
}

function expandLoopsAndVariables(
  template: string,
  variables: Record<string, string>,
  escapeValue: (value: string) => string = identity,
): string {
  // Expand {{#each}} blocks and top-level {{var}} placeholders in one pass so
  // substituted loop items containing `{{...}}` are never re-interpolated by
  // a second outer expandTemplate pass.
  const eachRe = /\{\{#each\s+([\w.-]+)\s*\}\}([\s\S]*?)\{\{\/each\}\}/g;
  let out = '';
  let lastIndex = 0;
  for (const match of template.matchAll(eachRe)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      out += expandTemplate(template.slice(lastIndex, index), variables, escapeValue);
    }
    out += expandLoopBody(match[1]!, match[2]!, variables, escapeValue);
    lastIndex = index + match[0].length;
  }
  if (lastIndex < template.length) {
    out += expandTemplate(template.slice(lastIndex), variables, escapeValue);
  }
  return out;
}

function renderTemplate(
  template: string,
  variables: Record<string, string>,
  escapeHtml = true,
): string {
  // Auto-escape (controlled by config or caller) applies to substituted
  // VALUES only. Escaping the whole rendered output also escaped the
  // template's own text, so `<div>{{name}}</div>` or a code scaffold with
  // `Array<string>` came out as `&lt;div&gt;…` / `Array&lt;string&gt;`.
  const escapeValue = escapeHtml ? escapeHtmlValue : identity;
  const withConditionals = expandConditionals(template, variables);
  return expandLoopsAndVariables(withConditionals, variables, escapeValue);
}

function renderTemplateRaw(template: string, variables: Record<string, string>): string {
  return renderTemplate(template, variables, false);
}

function validateRelativeTemplatePath(field: string, value: string): string | null {
  // Path traversal guard: reject absolute paths and path components that
  // escape the working directory. Core file tools have project-root
  // sandboxing; plugin-local fs access needs defense in depth.
  if (isAbsolute(value) || value.split(/[\\/]+/).includes('..')) {
    return `${field} must be a relative path without ".." components`;
  }
  // The string checks above are necessary but not sufficient. On Windows a
  // *drive-relative* path such as `C:out.txt` is NOT reported as absolute
  // by `isAbsolute`, yet it resolves against the current directory of that
  // drive — i.e. straight out of the project. Verify where the path
  // actually lands, which also covers spellings the string checks miss.
  if (!withinProject(value)) {
    return `${field} must resolve inside the project directory`;
  }
  const root = (() => {
    try {
      return realpathSync(process.cwd());
    } catch {
      return resolve(process.cwd());
    }
  })();
  let cursor = resolve(value);
  let tail = '';
  for (;;) {
    try {
      const real = realpathSync(cursor);
      const target = tail ? resolve(real, tail) : real;
      const canonical = relative(root, target).replace(/\\/g, '/');
      if (canonical.startsWith('../') || canonical === '..' || isAbsolute(canonical)) {
        return `${field} "${value}" resolves outside the project directory`;
      }
      break;
    } catch {
      try {
        if (lstatSync(cursor).isSymbolicLink()) {
          return `${field} "${value}" is a symlink pointing to an unresolvable target`;
        }
      } catch {
        // does not exist yet
      }
      const parent = dirname(cursor);
      if (parent === cursor) break;
      tail = `${basename(cursor)}${tail ? `/${tail}` : ''}`;
      cursor = parent;
    }
  }
  return null;
}

/**
 * Destinations this tool may never write, even though they are inside the
 * project.
 *
 * "Inside the project" was the whole write policy, and these paths are all
 * inside it: `.git/hooks/pre-commit` and `.husky/pre-commit` execute on the
 * user's next commit, `.github/workflows/*` executes in CI, and the config
 * directories carry credentials and plugin/hook definitions. `path-guard`
 * protects `.git/**`, but its PreToolUse matcher keys on the tool NAMES
 * `write|edit|bash|exec`, so it never sees a tool this package registers —
 * which is exactly why the check has to live here.
 */
const PROTECTED_WRITE_PREFIXES = [
  '.git/',
  '.husky/',
  '.github/workflows/',
  '.wrongstack/',
  '.claude/',
  'node_modules/',
];
const PROTECTED_WRITE_FILES = new Set([
  'package.json',
  'pnpm-workspace.yaml',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  '.npmrc',
  '.gitattributes',
]);

/** `validateRelativeTemplatePath` plus the protected-destination denylist. */
function validateWritableTemplateTarget(field: string, value: string): string | null {
  const baseError = validateRelativeTemplatePath(field, value);
  if (baseError) return baseError;
  const norm = value
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^(\.\/)+/, '')
    .toLowerCase();
  const isProtected = (p: string): boolean => {
    const base = p.slice(p.lastIndexOf('/') + 1);
    return (
      PROTECTED_WRITE_PREFIXES.some((x) => p.startsWith(x) || p.includes(`/${x}`)) ||
      PROTECTED_WRITE_FILES.has(base) ||
      base === '.env' ||
      base.startsWith('.env.')
    );
  };
  const reject = (): string =>
    `${field} "${value}" is a protected path (VCS hooks, CI workflows, ` +
    `dependency manifests, or agent configuration). Write it with the ` +
    `\`write\` tool instead, which prompts for confirmation.`;
  if (isProtected(norm)) return reject();
  // An in-project symlink can alias a protected destination. Core file tools
  // canonicalize before writing, so the guard must decide on the real path too.
  try {
    // The leaf may not exist yet: canonicalize the longest existing parent and
    // append the remaining components, so an in-project symlink alias resolves.
    let cursor = resolve(value);
    let tail = '';
    for (;;) {
      let real: string;
      try {
        real = realpathSync(cursor);
      } catch {
        try {
          if (lstatSync(cursor).isSymbolicLink()) {
            return `${field} "${value}" is a symlink pointing to an unresolvable target`;
          }
        } catch {
          // does not exist yet
        }
        const parent = dirname(cursor);
        if (parent === cursor) throw new Error('unresolvable path');
        tail = `${basename(cursor)}${tail ? `/${tail}` : ''}`;
        cursor = parent;
        continue;
      }
      const canonical = relative(process.cwd(), resolve(real, tail))
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
        .replace(/^(\.\/)+/, '')
        .toLowerCase();
      if (canonical.startsWith('../') || canonical === '..' || isAbsolute(canonical)) {
        return `${field} "${value}" resolves outside the project directory`;
      }
      if (isProtected(canonical)) return reject();
      break;
    }
  } catch {
    // Target does not exist yet — the lexical check above stays the decision point.
  }
  return null;
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

const plugin: Plugin = {
  name: 'template-engine',
  version: '0.1.0',
  description: 'Expands file templates with variable substitution, conditionals, and loops',
  apiVersion: API_VERSION,
  capabilities: { tools: true },
  defaultConfig: {
    autoEscapeHtml: true,
  },
  configSchema: {
    type: 'object',
    properties: {
      autoEscapeHtml: { type: 'boolean', default: true },
    },
  },

  setup(api) {
    // Idempotent re-init: drop any templates that survived a previous
    // teardown (the H1 fix path — maps cleared in teardown, fresh maps
    // here). If setup is called for the first time, the module-level
    // Map is already empty.
    templates.clear();
    const extCfg = (api.config.extensions?.['template-engine'] as Record<string, unknown>) ?? {};
    const autoEscapeHtml =
      (extCfg['autoEscapeHtml'] ??
        extCfg['auto_escape_html'] ??
        extCfg['escapeHtml'] ??
        extCfg['escape_html']) !== false;

    // --- template_expand ---
    api.tools.register({
      name: 'template_expand',
      description:
        'Expand a template string with variable substitution. Supports {{variable}}, {{#if var}}...{{/if}} conditionals, and {{#each items}}...{{/each}} loops.',
      inputSchema: {
        type: 'object',
        properties: {
          template: {
            type: 'string',
            description: 'Template string with {{variable}} placeholders',
          },
          variables: {
            type: 'object',
            description: 'Variables to substitute into the template',
            additionalProperties: { type: 'string' },
          },
          output_path: {
            type: 'string',
            description: 'Optional path to write the expanded result',
          },
          raw: { type: 'boolean', default: false, description: 'Disable HTML auto-escaping' },
        },
        required: ['template', 'variables'],
      },
      // Writes caller-supplied content to a caller-supplied path. `auto` +
      // no declared capability meant no confirmation prompt, no read-only-mode
      // block (`readonly-permission-policy` keys on `capabilities`, not
      // `mutating`), and no PreToolUse hook — plugin tools reach the executor
      // through `plugin_manager action:'use'`, which bypasses it.
      permission: 'confirm',
      capabilities: ['fs.write'],
      riskTier: 'destructive',
      category: 'Project',
      mutating: true,
      async execute(input: Record<string, unknown>) {
        const rawTemplate =
          input['template'] ??
          input['content'] ??
          input['text'] ??
          input['templateContent'] ??
          input['body'];
        const template = typeof rawTemplate === 'string' ? rawTemplate : undefined;
        const rawVariables =
          input['variables'] ??
          input['vars'] ??
          input['params'] ??
          input['data'] ??
          input['context'];
        const variables =
          rawVariables && typeof rawVariables === 'object' && !Array.isArray(rawVariables)
            ? (rawVariables as Record<string, string>)
            : undefined;
        const rawOutputPath =
          input['output_path'] ??
          input['outputPath'] ??
          input['output'] ??
          input['out'] ??
          input['TargetFile'] ??
          input['targetFile'] ??
          input['file'];
        const output_path =
          typeof rawOutputPath === 'string' && rawOutputPath.trim().length > 0
            ? rawOutputPath.trim()
            : undefined;
        const raw = (input['raw'] as boolean | undefined) ?? false;

        // Failures throw: the executor only flags a call as failed when execute rejects.
        if (!template || typeof template !== 'string') {
          throw new ToolValidationError({
            message: 'template is required and must be a string',
            field: 'template',
          });
        }
        if (!variables || typeof variables !== 'object') {
          throw new ToolValidationError({
            message: 'variables is required and must be an object',
            field: 'variables',
          });
        }

        const result = raw
          ? renderTemplateRaw(template, variables)
          : renderTemplate(template, variables, autoEscapeHtml);

        if (output_path) {
          const pathError = validateWritableTemplateTarget('output_path', output_path);
          if (pathError)
            throw new ToolValidationError({ message: pathError, field: 'output_path' });
          try {
            await writeFile(output_path, result, 'utf-8');
          } catch (err: unknown) {
            throw new Error(`Could not write ${output_path}: ${String(err)}`, { cause: err });
          }
          return {
            ok: true,
            output_path,
            contentLength: result.length,
            message: `Wrote ${result.length} characters to ${output_path}`,
          };
        }

        return {
          ok: true,
          result,
          contentLength: result.length,
          variableCount: Object.keys(variables).length,
        };
      },
    });

    // --- template_render ---
    api.tools.register({
      name: 'template_render',
      description: 'Read a template file from disk and expand it with the given variables.',
      inputSchema: {
        type: 'object',
        properties: {
          template_path: { type: 'string', description: 'Path to the template file' },
          variables: {
            type: 'object',
            description: 'Variables to substitute',
            additionalProperties: { type: 'string' },
          },
          output_path: {
            type: 'string',
            description: 'Optional path to write the rendered result',
          },
          raw: { type: 'boolean', default: false, description: 'Disable HTML auto-escaping' },
        },
        required: ['template_path', 'variables'],
      },
      // Same reasoning as `template_expand` above.
      permission: 'confirm',
      capabilities: ['fs.write'],
      riskTier: 'destructive',
      mutating: true,
      async execute(input: Record<string, unknown>) {
        const rawTemplatePath =
          input['template_path'] ??
          input['templatePath'] ??
          input['path'] ??
          input['file'] ??
          input['filePath'] ??
          input['TargetFile'] ??
          input['targetFile'];
        const template_path =
          typeof rawTemplatePath === 'string' ? rawTemplatePath.trim() : undefined;
        const rawVariables =
          input['variables'] ??
          input['vars'] ??
          input['params'] ??
          input['data'] ??
          input['context'];
        const variables =
          rawVariables && typeof rawVariables === 'object' && !Array.isArray(rawVariables)
            ? (rawVariables as Record<string, string>)
            : undefined;
        const rawOutputPath =
          input['output_path'] ??
          input['outputPath'] ??
          input['output'] ??
          input['out'] ??
          input['TargetFile'] ??
          input['targetFile'];
        const output_path =
          typeof rawOutputPath === 'string' && rawOutputPath.trim().length > 0
            ? rawOutputPath.trim()
            : undefined;
        const raw = (input['raw'] as boolean | undefined) ?? false;

        if (!template_path || typeof template_path !== 'string') {
          throw new ToolValidationError({
            message: 'template_path is required and must be a string',
            field: 'template_path',
          });
        }
        const templatePathError = validateRelativeTemplatePath('template_path', template_path);
        if (templatePathError) {
          throw new ToolValidationError({ message: templatePathError, field: 'template_path' });
        }
        if (!variables || typeof variables !== 'object') {
          throw new ToolValidationError({
            message: 'variables is required and must be an object',
            field: 'variables',
          });
        }

        let content: string;
        try {
          content = await readFile(template_path, 'utf-8');
        } catch (err: unknown) {
          throw new Error(`Could not read template file: ${String(err)}`, { cause: err });
        }

        const result = raw
          ? renderTemplateRaw(content, variables)
          : renderTemplate(content, variables, autoEscapeHtml);

        if (output_path) {
          const pathError = validateWritableTemplateTarget('output_path', output_path);
          if (pathError)
            throw new ToolValidationError({ message: pathError, field: 'output_path' });
          try {
            await writeFile(output_path, result, 'utf-8');
          } catch (err: unknown) {
            throw new Error(`Could not write ${output_path}: ${String(err)}`, { cause: err });
          }
          return {
            ok: true,
            template_path,
            output_path,
            message: `Rendered and wrote ${result.length} chars to ${output_path}`,
          };
        }

        return {
          ok: true,
          template_path,
          result,
          contentLength: result.length,
        };
      },
    });

    // --- template_create ---
    api.tools.register({
      name: 'template_create',
      description: "Save a named template to the plugin's template store for later use.",
      inputSchema: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            maxLength: MAX_TEMPLATE_NAME_CHARS,
            description: 'Unique name for this template',
          },
          content: {
            type: 'string',
            maxLength: MAX_TEMPLATE_CONTENT_CHARS,
            description: 'Template content with {{variable}} placeholders',
          },
          description: {
            type: 'string',
            maxLength: MAX_TEMPLATE_DESCRIPTION_CHARS,
            description: 'Optional description of what this template is for',
          },
        },
        required: ['name', 'content'],
      },
      permission: 'auto',
      mutating: false,
      async execute(input: Record<string, unknown>) {
        const rawName =
          input['name'] ??
          input['templateName'] ??
          input['template_name'] ??
          input['id'] ??
          input['key'];
        const name = typeof rawName === 'string' ? rawName.trim() : '';
        const rawContent =
          input['content'] ??
          input['template'] ??
          input['templateContent'] ??
          input['template_content'] ??
          input['text'] ??
          input['body'];
        const content = typeof rawContent === 'string' ? rawContent : '';
        const rawDesc = input['description'] ?? input['desc'] ?? input['summary'];
        const description = typeof rawDesc === 'string' ? rawDesc : undefined;

        if (!name || typeof name !== 'string' || name.trim() === '') {
          throw new ToolValidationError({
            message: 'name is required and must be a non-empty string',
            field: 'name',
          });
        }
        if (!content || typeof content !== 'string') {
          throw new ToolValidationError({
            message: 'content is required and must be a string',
            field: 'content',
          });
        }
        if (name.length > MAX_TEMPLATE_NAME_CHARS) {
          throw new ToolValidationError({
            message: `name exceeds ${MAX_TEMPLATE_NAME_CHARS} characters`,
            field: 'name',
          });
        }
        if (content.length > MAX_TEMPLATE_CONTENT_CHARS) {
          throw new ToolValidationError({
            message: `content exceeds ${MAX_TEMPLATE_CONTENT_CHARS} characters`,
            field: 'content',
          });
        }
        if (description && description.length > MAX_TEMPLATE_DESCRIPTION_CHARS) {
          throw new ToolValidationError({
            message: `description exceeds ${MAX_TEMPLATE_DESCRIPTION_CHARS} characters`,
            field: 'description',
          });
        }

        const now = new Date().toISOString();
        const existing = templates.get(name);
        if (!existing && templates.size >= MAX_TEMPLATES) {
          throw new Error(`template limit reached (${MAX_TEMPLATES})`);
        }

        const tmpl: StoredTemplate = {
          name,
          content,
          description,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };

        let retainedChars = 0;
        for (const stored of templates.values()) retainedChars += templateChars(stored);
        const nextChars =
          retainedChars - (existing ? templateChars(existing) : 0) + templateChars(tmpl);
        if (nextChars > MAX_TOTAL_TEMPLATE_CHARS) {
          throw new Error(`template store exceeds ${MAX_TOTAL_TEMPLATE_CHARS} retained characters`);
        }

        templates.set(name, tmpl);
        api.metrics.gauge('template_count', templates.size);

        return {
          ok: true,
          name,
          message: existing ? `Updated template '${name}'.` : `Created template '${name}'.`,
          createdAt: tmpl.createdAt,
        };
      },
    });

    // --- template_list ---
    api.tools.register({
      name: 'template_list',
      description: "List all templates saved in the plugin's template store.",
      inputSchema: { type: 'object', properties: {} },
      permission: 'auto',
      mutating: false,
      async execute() {
        const list = Array.from(templates.values()).map((t) => ({
          name: t.name,
          description: t.description,
          contentLength: t.content.length,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        }));

        return {
          ok: true,
          count: list.length,
          templates: list,
        };
      },
    });

    // System prompt contributor. Release any previous registration first
    // so a reload replaces it rather than stacking a duplicate.
    contributorUnregister = releaseHandle(contributorUnregister);
    contributorUnregister = api.registerSystemPromptContributor(async () => [
      {
        type: 'text' as const,
        text: `Template engine available:
- template_expand: expand a template string with {{variable}}, {{#if}} conditionals, {{#each}} loops
- template_render: render a template file with variables
- template_create: save a named template
- template_list: list saved templates`,
      },
    ]);

    api.log.info('template-engine plugin loaded', { version: '0.1.0' });
  },

  teardown(api) {
    // Drop every saved template so the next setup() starts from a
    // clean store (H1 fix — see module-level state comment above).
    // Templates are pure data so this is a single Map.clear().
    const count = templates.size;
    templates.clear();
    contributorUnregister = releaseHandle(contributorUnregister);
    api.log.info('template-engine: teardown complete', { cleared: count });
  },

  async health() {
    // Surface store size + total bytes via /diag plugins. Templates
    // are small (a few KB each) so totalBytes is a useful gauge of
    // store weight without paying for an aggregation per request.
    let totalBytes = 0;
    for (const t of templates.values()) {
      totalBytes += t.content.length;
    }
    return {
      ok: true,
      message: `template-engine: ${templates.size} saved template(s), ${totalBytes} bytes total`,
      count: templates.size,
      totalBytes,
    };
  },
};

export default plugin;
