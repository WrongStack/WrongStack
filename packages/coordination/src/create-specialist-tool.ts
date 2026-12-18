/**
 * Leader-facing creation of a durable project specialist.
 *
 * `define_subagent` registers an ad-hoc worker for the current session only.
 * This tool is the persistent counterpart: it wraps `createProjectAgent`, so
 * the new role lands in `.wrongstack/agents/<role>/` (committed to the repo),
 * is lazily merged into the live roster by `createProjectAgentRoster`, becomes
 * dispatchable by description, and inherits the whole per-role learning loop
 * (learned.md, skill affinity, consolidation) from its first task.
 *
 * Built-in roles are protected: a specialist may never shadow a catalog role
 * id, even in a fresh project where no `.wrongstack/agents/<role>/` directory
 * exists yet — `createProjectAgent` alone only rejects non-empty directories.
 */

import {
  createProjectAgent,
  getAgentDefinition,
  slugifyProjectAgentRole,
} from '@wrongstack/agent-catalog';
import { ToolValidationError } from '@wrongstack/contracts/types/errors';
import type { SubagentConfig } from '@wrongstack/contracts/types/multi-agent';
import type { JSONSchema, Tool } from '@wrongstack/contracts/types/tool';
import { ToolCapabilities } from '@wrongstack/core/security';

export interface CreateSpecialistInput {
  /** Display name; also the default source of the role slug. */
  name: string;
  /** What this specialist owns, 10-4000 characters. Becomes its dispatch summary. */
  purpose: string;
  /** 1-32 concrete task descriptions; they seed the dispatcher keywords. */
  taskTypes: string[];
  /** Optional explicit role id (slug). Defaults to the slugified name. */
  role?: string | undefined;
  /** Roster role to clone tools/budget from. Default 'generic'. */
  baseRole?: string | undefined;
}

export interface CreateSpecialistOutput {
  success: boolean;
  role: string;
  name: string;
  baseRole: string;
  message: string;
}

export interface CreateCreateSpecialistToolOptions {
  /** Live roster (built-ins + project overlay). Used to protect built-in ids. */
  roster?: Record<string, SubagentConfig> | undefined;
}

/** Resolve the role id the call would create, or a validation error. */
function resolveSpecialistRole(input: CreateSpecialistInput): string {
  const explicit = input.role?.trim().toLowerCase();
  if (explicit !== undefined && explicit.length > 0) {
    try {
      return slugifyProjectAgentRole(explicit);
    } catch {
      throw new ToolValidationError({
        message: `Invalid specialist role "${input.role}". Use letters, digits, '.', '_' or '-' (max 96 chars).`,
        field: 'role',
      });
    }
  }
  try {
    return slugifyProjectAgentRole(input.name ?? '');
  } catch {
    throw new ToolValidationError({
      message: `Specialist name "${input.name}" cannot form a valid role id. Pass an explicit \`role\` slug.`,
      field: 'name',
    });
  }
}

export function createCreateSpecialistTool(
  opts: CreateCreateSpecialistToolOptions = {},
): Tool<CreateSpecialistInput, CreateSpecialistOutput> {
  const inputSchema: JSONSchema = {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        minLength: 1,
        maxLength: 120,
        description: 'Display name for the specialist (e.g. "Kafka Pipeline Specialist").',
      },
      purpose: {
        type: 'string',
        minLength: 10,
        maxLength: 4000,
        description:
          'What this specialist owns and when to route work to it. Becomes the dispatch summary the leader and the classifier read.',
      },
      taskTypes: {
        type: 'array',
        minItems: 1,
        maxItems: 32,
        items: { type: 'string', maxLength: 160 },
        description:
          'Concrete task descriptions this specialist handles (e.g. "kafka consumer lag tuning"). They seed the dispatcher keywords.',
      },
      role: {
        type: 'string',
        description: 'Optional explicit role id (slug). Defaults to the slugified name.',
      },
      baseRole: {
        type: 'string',
        description:
          "Roster role to clone tools and budget from (default 'generic'). Must be an existing role.",
      },
    },
    required: ['name', 'purpose', 'taskTypes'],
    additionalProperties: false,
  };

  return {
    name: 'create_specialist',
    category: 'Coordination',
    icon: 'meta',
    permission: 'confirm',
    mutating: true,
    capabilities: [ToolCapabilities.FS_WRITE],
    subjectKey: 'name',
    description:
      'Create a durable project specialist role that persists in .wrongstack/agents/, learns from its completed tasks, and is dispatchable by description in future sessions. ' +
      'Use this when a recurring topic deserves its own specialist and no catalog role fits. ' +
      'For a throwaway worker scoped to this session only, use define_subagent instead.',
    usageHint:
      'Pass `name`, a concrete `purpose`, and 1-32 `taskTypes` phrased like the tasks you will route to it. ' +
      'After creation, delegate to it by description (omit `role` so dispatch can find it) or by its returned role id. ' +
      'Built-in role ids are refused; pick a distinct topic name.',
    inputSchema,
    writeTargets(input: CreateSpecialistInput): string[] {
      let role: string;
      try {
        role = resolveSpecialistRole(input);
      } catch {
        return [];
      }
      return [
        `.wrongstack/agents/${role}/identity.md`,
        `.wrongstack/agents/${role}/profile.json`,
      ];
    },
    async execute(input, ctx) {
      const role = resolveSpecialistRole(input);

      // Built-in protection: a project specialist must never shadow a catalog
      // role. The live roster covers built-ins and existing project roles; the
      // catalog check covers built-ins even when no roster is attached.
      if ((opts.roster && Object.hasOwn(opts.roster, role)) || getAgentDefinition(role)) {
        throw new ToolValidationError({
          message: `Role "${role}" is a built-in roster role and cannot be recreated as a project specialist. Choose a distinct role id.`,
          field: input.role ? 'role' : 'name',
        });
      }

      const baseRole = input.baseRole?.trim().toLowerCase() || 'generic';
      if (opts.roster && !Object.hasOwn(opts.roster, baseRole)) {
        throw new ToolValidationError({
          message: `Unknown baseRole "${input.baseRole}". Pick an existing roster role (e.g. 'generic', 'executor', 'research').`,
          field: 'baseRole',
        });
      }

      const profile = createProjectAgent(
        {
          name: input.name,
          purpose: input.purpose,
          taskTypes: input.taskTypes,
          role,
          baseRole,
        },
        ctx.projectRoot,
      );

      return {
        success: true,
        role: profile.role,
        name: profile.name,
        baseRole: profile.baseRole,
        message:
          `Specialist "${profile.name}" (role: ${profile.role}) created and live in the roster. ` +
          `Route work to it with delegate({ task, scope, outOfScope }) describing its topic, ` +
          `or spawn_subagent({ role: "${profile.role}", description: "..." }). ` +
          `It learns from completed tasks and persists across sessions.`,
      };
    },
  };
}
