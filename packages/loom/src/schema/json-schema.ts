import { deepEqual } from '../expr/functions.js';
import type { JsonSchema } from '../types.js';

/**
 * Validator for the JSON Schema subset Loom uses for node outputs, inputs and
 * profiles: type, required, properties, additionalProperties, enum, const,
 * items, minItems/maxItems, minLength/maxLength, minimum/maximum, pattern,
 * anyOf. Unknown keywords are ignored (annotations such as `description`).
 */

/**
 * Longest `pattern` source {@link validateJsonSchema} will compile. A longer
 * one is skipped rather than risking a pathological (ReDoS) regex on the run
 * path, so {@link lintJsonSchema} rejects it at authoring time instead of
 * letting a pipeline load with a pattern that is never enforced.
 */
export const MAX_PATTERN_LENGTH = 256;

const SUPPORTED_TYPES = new Set([
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'null',
]);

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  return actual === type;
}

function isSchema(value: unknown): value is JsonSchema {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateJsonSchema(value: unknown, schema: JsonSchema, path = '$'): string[] {
  const errors: string[] = [];
  const type = schema['type'];
  if (typeof type === 'string' || Array.isArray(type)) {
    const types = (Array.isArray(type) ? type : [type]).filter(
      (t): t is string => typeof t === 'string',
    );
    if (!types.some((t) => matchesType(value, t))) {
      errors.push(`${path}: expected ${types.join(' | ')}, got ${typeOf(value)}`);
      return errors;
    }
  }
  if (Array.isArray(schema['enum']) && !schema['enum'].some((option) => deepEqual(option, value))) {
    errors.push(`${path}: must be one of ${JSON.stringify(schema['enum'])}`);
  }
  if ('const' in schema && !deepEqual(schema['const'], value)) {
    errors.push(`${path}: must equal ${JSON.stringify(schema['const'])}`);
  }
  if (Array.isArray(schema['anyOf'])) {
    const branches = schema['anyOf'].filter(isSchema);
    if (!branches.some((branch) => validateJsonSchema(value, branch, path).length === 0)) {
      errors.push(`${path}: matches none of anyOf`);
    }
  }
  if (typeof value === 'string') {
    const min = schema['minLength'];
    const max = schema['maxLength'];
    if (typeof min === 'number' && value.length < min) errors.push(`${path}: shorter than ${min}`);
    if (typeof max === 'number' && value.length > max) errors.push(`${path}: longer than ${max}`);
    const pattern = schema['pattern'];
    if (
      typeof pattern === 'string' &&
      pattern.length <= MAX_PATTERN_LENGTH &&
      !new RegExp(pattern, 'u').test(value)
    ) {
      errors.push(`${path}: does not match /${pattern}/`);
    }
  }
  if (typeof value === 'number') {
    const min = schema['minimum'];
    const max = schema['maximum'];
    if (typeof min === 'number' && value < min) errors.push(`${path}: below minimum ${min}`);
    if (typeof max === 'number' && value > max) errors.push(`${path}: above maximum ${max}`);
  }
  if (Array.isArray(value)) {
    const min = schema['minItems'];
    const max = schema['maxItems'];
    if (typeof min === 'number' && value.length < min)
      errors.push(`${path}: fewer than ${min} items`);
    if (typeof max === 'number' && value.length > max)
      errors.push(`${path}: more than ${max} items`);
    const items = schema['items'];
    if (isSchema(items)) {
      value.forEach((item, i) => {
        errors.push(...validateJsonSchema(item, items, `${path}[${i}]`));
      });
    }
  }
  if (isSchema(value) && typeOf(value) === 'object') {
    const obj = value as Record<string, unknown>;
    const required = schema['required'];
    if (Array.isArray(required)) {
      for (const key of required) {
        if (typeof key === 'string' && !Object.hasOwn(obj, key))
          errors.push(`${path}.${key}: required`);
      }
    }
    const properties = isSchema(schema['properties']) ? schema['properties'] : {};
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(obj, key) && isSchema(child))
        errors.push(...validateJsonSchema(obj[key], child, `${path}.${key}`));
    }
    const additional = schema['additionalProperties'];
    if (additional !== undefined) {
      for (const key of Object.keys(obj)) {
        if (Object.hasOwn(properties, key)) continue;
        if (additional === false) errors.push(`${path}.${key}: not allowed`);
        else if (isSchema(additional))
          errors.push(...validateJsonSchema(obj[key], additional, `${path}.${key}`));
      }
    }
  }
  return errors;
}

/** Structural problems in a schema itself (unknown type names, malformed keywords). */
export function lintJsonSchema(schema: unknown, path = '$'): string[] {
  if (!isSchema(schema)) return [`${path}: schema must be an object`];
  const problems: string[] = [];
  const type = schema['type'];
  if (type !== undefined) {
    const types = Array.isArray(type) ? type : [type];
    for (const t of types) {
      if (typeof t !== 'string' || !SUPPORTED_TYPES.has(t))
        problems.push(`${path}.type: unknown type ${JSON.stringify(t)}`);
    }
  }
  if (schema['required'] !== undefined && !Array.isArray(schema['required'])) {
    problems.push(`${path}.required: must be a list`);
  }
  if (schema['enum'] !== undefined && !Array.isArray(schema['enum'])) {
    problems.push(`${path}.enum: must be a list`);
  }
  if (typeof schema['pattern'] === 'string') {
    if (schema['pattern'].length > MAX_PATTERN_LENGTH) {
      problems.push(
        `${path}.pattern: longer than ${MAX_PATTERN_LENGTH} characters, so it would never be enforced`,
      );
    } else {
      try {
        new RegExp(schema['pattern'], 'u');
      } catch {
        problems.push(`${path}.pattern: invalid regular expression`);
      }
    }
  }
  if (isSchema(schema['properties'])) {
    for (const [key, child] of Object.entries(schema['properties'])) {
      problems.push(...lintJsonSchema(child, `${path}.properties.${key}`));
    }
  }
  if (schema['items'] !== undefined)
    problems.push(...lintJsonSchema(schema['items'], `${path}.items`));
  return problems;
}
