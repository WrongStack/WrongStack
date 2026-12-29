// ---------------------------------------------------------------------------
// JMESPath subset (from json-path plugin)
// ---------------------------------------------------------------------------

// JSON numbers use the same equality at every nesting depth, including -0.
function equalJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => equalJson(v, b[i]));
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equalJson(ownProp(a, k), ownProp(b, k)))
  );
}

export const JSON_QUERY_FORMS =
  '@, $, a.b, a[0], [0], [*], a[*].b, [?field==`value`] (no spaces around operator), ' +
  'length(@), keys(@), values(@), type(@).';

function ownProp(obj: unknown, key: string): unknown {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  return Object.hasOwn(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

// A skipped branch still has to parse its suffix. Discard its value, not syntax errors.
function validateSkippedQuery(rest: string | undefined): void {
  if (rest) jmespathSearch(undefined, rest);
}

function project(items: unknown[], rest: string): unknown[] {
  if (items.length === 0) validateSkippedQuery(rest);
  return items.map((item) => jmespathSearch(item, rest)).filter((value) => value != null);
}

export function jmespathSearch(data: unknown, query: string): unknown {
  // Handle basic JMESPath expressions
  if (!query || query === '@') return data;

  // Root access
  if (query === '$') return data;

  // Dot notation: foo.bar
  const dotMatch = query.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?:\.(.+))?$/);
  if (dotMatch) {
    const key = dotMatch[1]!;
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      return undefined;
    }
    const rest = dotMatch[2];
    const val = ownProp(data, key);
    if (rest === undefined) return val;
    return jmespathSearch(val, rest);
  }

  // Property indexing: foo[0], foo[0].bar, foo[0][1]
  const propIdxMatch = query.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\[(\d+)\](?:\.(.+)|(\[.*))?$/);
  if (propIdxMatch) {
    const key = propIdxMatch[1]!;
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      return undefined;
    }
    const idx = Number.parseInt(propIdxMatch[2]!, 10);
    const rest = propIdxMatch[3] ?? propIdxMatch[4];
    const arr = ownProp(data, key);
    if (!Array.isArray(arr)) {
      validateSkippedQuery(rest);
      return undefined;
    }
    const val = arr[idx];
    if (rest === undefined) return val;
    return jmespathSearch(val, rest);
  }

  // Array access: [0], [0].rest, or [0][1]
  const arrMatch = query.match(/^\[(\d+)\](?:\.(.+)|(\[.*))?$/);
  if (arrMatch) {
    const idx = Number.parseInt(arrMatch[1]!, 10);
    const rest = arrMatch[2] ?? arrMatch[3];
    if (!Array.isArray(data)) {
      validateSkippedQuery(rest);
      return undefined;
    }
    const val = data[idx];
    if (rest === undefined) return val;
    return jmespathSearch(val, rest);
  }

  // Wildcard: [*] or [*].rest
  const wildcardMatch = query.match(/^\[\*\](?:\.(.+))?$/);
  if (wildcardMatch) {
    const rest = wildcardMatch[1];
    return project(Array.isArray(data) ? data : [], rest ?? '@');
  }

  // Multi-select: foo.bar[*].baz
  const multiMatch = query.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\[\*\](?:\.(.+))?$/);
  if (multiMatch) {
    const key = multiMatch[1]!;
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      return [];
    }
    const rest = multiMatch[2];
    const arr = ownProp(data, key);
    return project(Array.isArray(arr) ? arr : [], rest ?? '@');
  }

  // Filter: [?foo==`bar`]
  const filterMatch = query.match(
    /^\[\??([a-zA-Z_][a-zA-Z0-9_]*)(==|!=|<|>|<=|>=)(`(?:[^`\\]|\\.)+`|'(?:[^'\\]|\\.)*')\](?:\.(.+))?$/,
  );
  if (filterMatch) {
    const field = filterMatch[1]!;
    if (field === '__proto__' || field === 'prototype' || field === 'constructor') {
      return [];
    }
    const op = filterMatch[2]!;
    const rawVal = filterMatch[3]!;
    const rest = filterMatch[4];
    let cmpVal: unknown;
    if (rawVal.startsWith("'") && rawVal.endsWith("'")) {
      cmpVal = rawVal.slice(1, -1).replace(/\\(['\\])/g, '$1');
    } else {
      const inner = rawVal.slice(1, -1).replace(/\\`/g, '`');
      try {
        cmpVal = JSON.parse(inner);
      } catch {
        cmpVal = inner;
      }
    }
    const arr = data as Record<string, unknown>[];
    if (!Array.isArray(arr)) {
      validateSkippedQuery(rest);
      return [];
    }
    const filtered = arr.filter((item) => {
      // A `null` element (valid JSON) has no fields: JMESPath reads it as null
      // instead of failing the whole query.
      const itemVal = ownProp(item, field) ?? null;
      // Ordering is number-only in JMESPath; coercion would select nulls,
      // booleans, numeric strings and arrays as if they were numeric fields.
      if (
        op !== '==' &&
        op !== '!=' &&
        (typeof itemVal !== 'number' || typeof cmpVal !== 'number')
      ) {
        return false;
      }
      switch (op) {
        case '==':
          return equalJson(itemVal, cmpVal);
        case '!=':
          return !equalJson(itemVal, cmpVal);
        case '>':
          return Number(itemVal) > Number(cmpVal);
        case '<':
          return Number(itemVal) < Number(cmpVal);
        case '>=':
          return Number(itemVal) >= Number(cmpVal);
        case '<=':
          return Number(itemVal) <= Number(cmpVal);
        /* v8 ignore next -- op is constrained to the six operators by the filter regex; default is unreachable. */
        default:
          return true;
      }
    });
    if (rest === undefined) return filtered.filter((item) => item != null);
    return project(filtered, rest);
  }

  // Function calls: length(@)
  const fnMatch = query.match(/^(length|keys|values|type)\(@\)$/);
  if (fnMatch) {
    const fn = fnMatch[1]!;
    switch (fn) {
      case 'length':
        if (Array.isArray(data)) return data.length;
        if (typeof data === 'string') return Array.from(data).length;
        if (typeof data === 'object' && data !== null) return Object.keys(data as object).length;
        return 0;
      case 'keys':
        if (typeof data === 'object' && data !== null && !Array.isArray(data))
          return Object.keys(data as object);
        return [];
      case 'values':
        if (typeof data === 'object' && data !== null && !Array.isArray(data))
          return Object.values(data as object);
        return [];
      case 'type':
        if (data == null) return 'null';
        if (Array.isArray(data)) return 'array';
        return typeof data;
      /* v8 ignore next 2 -- fn is constrained to the four names by the function regex; default is unreachable. */
      default:
        return null;
    }
  }

  // No shape matched — a question about the query TEXT, never the data. A
  // `null` here was reported as `query_result: null`, indistinguishable from a
  // real null at that path, so standard JMESPath this subset does not parse
  // (`items[?price > \`10\`]`, `length(items)`, `"a-b"`) read as an answer.
  throw new Error(
    `unsupported query syntax "${query}" — only a JMESPath subset is supported. ` +
      'Try a plain path instead of an object selector: for example, use "scripts" for the ' +
      'whole object or "scripts.test" for one field. ' +
      `Supported forms: ${JSON_QUERY_FORMS}`,
  );
}

// ---------------------------------------------------------------------------
// Simple path-based query (original json tool query, backward compat)
// ---------------------------------------------------------------------------

export function simpleQuery(data: unknown, path: string): unknown {
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let current: unknown = data;

  for (const part of parts) {
    if (current === null || current === undefined) return undefined;

    if (part === '__proto__' || part === 'prototype' || part === 'constructor') {
      return undefined;
    }

    const idx = Number(part);
    if (!Number.isNaN(idx) && Array.isArray(current)) {
      current = current[idx];
    } else if (typeof current === 'object' && current !== null) {
      current = ownProp(current, part);
    } else {
      return undefined;
    }
  }

  return current;
}
