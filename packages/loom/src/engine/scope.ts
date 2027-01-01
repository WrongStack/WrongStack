import { LoomError } from '../errors.js';
import type { RunMeta } from '../journal/events.js';
import type { RunState } from '../journal/replay.js';
import type { InputDef, PipelineDef, ValidationIssue } from '../types.js';

function coerce(name: string, def: InputDef, value: unknown, issues: ValidationIssue[]): unknown {
  const fail = (message: string): undefined => {
    issues.push({ severity: 'error', path: `inputs.${name}`, message });
    return undefined;
  };
  switch (def.type) {
    case 'string':
    case 'profile':
      return typeof value === 'string' ? value : fail(`expected ${def.type}, got ${typeof value}`);
    case 'integer':
    case 'number': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n)) return fail(`expected ${def.type}`);
      if (def.type === 'integer' && !Number.isInteger(n)) return fail('expected an integer');
      return n;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      if (value === 'true' || value === 'false') return value === 'true';
      return fail('expected true or false');
    case 'array':
    case 'object': {
      let v = value;
      if (typeof v === 'string') {
        try {
          v = JSON.parse(v);
        } catch {
          return fail(`expected ${def.type} (JSON)`);
        }
      }
      const isArray = Array.isArray(v);
      const ok = def.type === 'array' ? isArray : v !== null && typeof v === 'object' && !isArray;
      return ok ? v : fail(`expected ${def.type}`);
    }
  }
}

/** Apply defaults, coerce CLI strings and reject missing or unknown inputs. */
export function resolveInputs(
  pipeline: PipelineDef,
  supplied: Record<string, unknown>,
): Record<string, unknown> {
  const issues: ValidationIssue[] = [];
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(supplied)) {
    if (!Object.hasOwn(pipeline.inputs, name)) {
      issues.push({
        severity: 'error',
        path: `inputs.${name}`,
        message: 'not an input of this pipeline',
      });
    }
  }
  for (const [name, def] of Object.entries(pipeline.inputs)) {
    const value = Object.hasOwn(supplied, name) ? supplied[name] : def.default;
    if (value === undefined) {
      if (def.required)
        issues.push({ severity: 'error', path: `inputs.${name}`, message: 'required' });
      continue;
    }
    const coerced = coerce(name, def, value, issues);
    if (coerced !== undefined) out[name] = coerced;
  }
  if (issues.length) {
    throw new LoomError(
      'validation',
      issues.map((i) => `${i.path}: ${i.message}`).join('; '),
      issues,
    );
  }
  return out;
}

/** The expression scope a node sees. */
export function buildScope(
  meta: RunMeta,
  state: RunState,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const scope: Record<string, unknown> = {};
  for (const [id, result] of Object.entries(state.nodes)) {
    scope[id] = {
      ok: result.ok,
      output: result.output,
      error: result.error ?? null,
      usage: result.usage ?? null,
      attempt: result.attempt,
      sessionId: result.sessionId ?? null,
    };
  }
  return {
    ...scope,
    inputs: meta.inputs,
    vars: state.vars,
    queue: {},
    env: {},
    run: {
      id: meta.runId,
      pipeline: meta.pipelineId,
      costUsd: state.costUsd,
      nodeRuns: state.nodeRuns,
      loops: { ...state.traversals },
      startedAt: meta.createdAt,
      subject: meta.subject ?? null,
    },
    ...extra,
  };
}
