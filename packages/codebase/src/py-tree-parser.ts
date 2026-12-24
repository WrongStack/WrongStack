/**
 * Python symbols and references from the bundled tree-sitter grammar.
 *
 * Used when no Python runtime answers. It follows the rules of `PY_CORE` in
 * `toolchain-scripts.ts`, which reads Python's own `ast`. The regex extractor
 * that stood here before saw top-level declarations only: every method of
 * every class, all docstrings and all references were missing.
 */
import type { Node } from 'web-tree-sitter';
import { dedupeRefs, toIndexSymbols } from './parser-output.js';
import type { FileSymbols, Ref } from './schema.js';
import { withFallbackTree } from './tree-sitter-parser.js';

type RawSymbol = Parameters<typeof toIndexSymbols>[0][number];

const PROPERTY_DECORATORS: ReadonlySet<string> = new Set([
  'property',
  'cached_property',
  'abstractproperty',
  'setter',
  'getter',
  'deleter',
]);

/** Nodes whose statements belong to the scope around them. */
const CONTAINERS: ReadonlySet<string> = new Set([
  'module',
  'block',
  'if_statement',
  'elif_clause',
  'else_clause',
  'try_statement',
  'except_clause',
  'except_group_clause',
  'finally_clause',
  'with_statement',
  'for_statement',
  'while_statement',
  'match_statement',
  'case_clause',
  'expression_statement',
]);

const children = (node: Node | null): Node[] =>
  (node?.namedChildren ?? []).filter(
    (child): child is Node => child !== null && child.type !== 'comment',
  );
const field = (node: Node, name: string): Node | null => node.childForFieldName(name);
const lineOf = (node: Node): number => node.startPosition.row + 1;

/** Text of a string literal; undefined for bytes and f-strings. */
function stringText(node: Node): string | undefined {
  if (node.type === 'concatenated_string') {
    const parts = children(node).map(stringText);
    return parts.includes(undefined) ? undefined : parts.join('');
  }
  if (node.type !== 'string' || /[bft]/i.test(node.firstChild?.text ?? '')) return undefined;
  return children(node)
    .filter((child) => child.type === 'string_content')
    .map((child) => child.text)
    .join('');
}

/** Dotted name of an expression, '' when it has none (`int | None`). */
function nameOf(node: Node | null): string {
  if (!node) return '';
  switch (node.type) {
    case 'identifier':
    case 'integer':
    case 'float':
    case 'true':
    case 'false':
    case 'none':
      return node.text;
    case 'string':
    case 'concatenated_string':
      return stringText(node) ?? '';
    case 'attribute':
      return `${nameOf(field(node, 'object'))}.${field(node, 'attribute')?.text ?? ''}`;
    case 'subscript':
      return nameOf(field(node, 'value'));
    case 'call':
      return nameOf(field(node, 'function'));
    case 'type':
    case 'generic_type':
    case 'parenthesized_expression':
      return nameOf(children(node)[0] ?? null);
    default:
      return '';
  }
}

const leafName = (node: Node | null): string => nameOf(node).split('.').at(-1) ?? '';

function docOf(body: Node | null): string {
  const first = children(body)[0];
  const literal = first?.type === 'expression_statement' ? children(first)[0] : undefined;
  const text = literal ? stringText(literal) : undefined;
  const line = text?.split(/\r?\n/).find((candidate) => candidate.trim());
  return line ? [...line.trim()].slice(0, 200).join('') : '';
}

function parametersOf(node: Node | null): string {
  return children(node)
    .flatMap((parameter) => {
      if (parameter.type === 'positional_separator') return [];
      if (parameter.type === 'keyword_separator') return ['*'];
      const name = field(parameter, 'name') ?? parameter;
      return [name.type === 'typed_parameter' ? (children(name)[0]?.text ?? '') : name.text];
    })
    .join(', ');
}

/** Class arguments that are bases: `metaclass=…` is not one. */
const basesOf = (node: Node): Node[] =>
  children(field(node, 'superclasses')).filter((base) => base.type !== 'keyword_argument');

function collectSymbols(root: Node, moduleName: string): RawSymbol[] {
  const symbols: RawSymbol[] = [];
  const scope = [moduleName];
  const add = (at: Node, symbol: Pick<RawSymbol, 'name' | 'kind' | 'signature'>, doc?: string) => {
    symbols.push({
      ...symbol,
      line: lineOf(at),
      col: at.startPosition.column,
      scope: doc === undefined ? scope.join('.') : `${scope.join('.')}.${symbol.name}`,
      doc: doc ?? '',
    });
  };

  const addTarget = (target: Node, line: number, annotation?: string): void => {
    if (target.type !== 'identifier') {
      if (/^(?:pattern_list|tuple_pattern|list_pattern|list_splat_pattern)$/.test(target.type))
        for (const element of children(target)) addTarget(element, line);
      return;
    }
    const name = target.text;
    if (name.startsWith('__') && !name.endsWith('__')) return;
    const upper = name === name.toUpperCase() && name !== name.toLowerCase();
    symbols.push({
      name,
      kind: upper ? 'const' : 'var',
      line,
      col: target.startPosition.column,
      signature: `${name}${annotation ?? ' = ...'}`,
      scope: scope.join('.'),
      doc: '',
    });
  };

  const visit = (node: Node, inClass: boolean, decorators: readonly string[] = []): void => {
    switch (node.type) {
      case 'decorated_definition': {
        const names = children(node)
          .filter((child) => child.type === 'decorator')
          .map((child) => leafName(children(child)[0] ?? null));
        const definition = field(node, 'definition');
        if (definition) visit(definition, inClass, names);
        return;
      }
      case 'class_definition': {
        const name = field(node, 'name')?.text ?? '';
        const bases = basesOf(node).map(nameOf).join(', ');
        const signature = `class ${name}${basesOf(node).length > 0 ? `(${bases})` : ''}: ...`;
        const body = field(node, 'body');
        add(node, { name, kind: 'class', signature }, docOf(body));
        scope.push(name);
        if (body) visit(body, true);
        scope.pop();
        return;
      }
      case 'function_definition': {
        // The body is not visited: function locals are not index symbols.
        const name = field(node, 'name')?.text ?? '';
        const property = decorators.some((decorator) => PROPERTY_DECORATORS.has(decorator));
        const returns = nameOf(field(node, 'return_type'));
        const signature = `${node.firstChild?.type === 'async' ? 'async ' : ''}def ${name}(${parametersOf(
          field(node, 'parameters'),
        )})${returns ? ` -> ${returns}` : ''}`;
        const kind = property ? 'property' : inClass ? 'method' : 'function';
        add(node, { name, kind, signature }, docOf(field(node, 'body')));
        return;
      }
      case 'assignment': {
        const line = lineOf(node);
        // `a = b = 1` nests: the right side is the next assignment.
        for (let current: Node | null = node; current?.type === 'assignment'; ) {
          const target = field(current, 'left');
          const type = field(current, 'type');
          const right: Node | null = field(current, 'right');
          const annotation = type ? `: ${nameOf(type)}${right ? ' = ...' : ''}` : undefined;
          if (target) addTarget(target, line, annotation);
          current = right;
        }
        return;
      }
      case 'type_alias_statement': {
        const name = nameOf(field(node, 'left') ?? children(node)[0] ?? null);
        if (name) add(node, { name, kind: 'type', signature: `type ${name} = ...` });
        return;
      }
      default:
        if (CONTAINERS.has(node.type)) for (const child of children(node)) visit(child, inClass);
    }
  };
  visit(root, false);
  return symbols;
}

function collectRefs(root: Node): Ref[] {
  const refs: Ref[] = [];
  const push = (ref: Omit<Ref, 'fromId'>): void => {
    refs.push({ fromId: 0, lang: 'py', ...ref });
  };
  const found = root.descendantsOfType([
    'call',
    'import_statement',
    'import_from_statement',
    'future_import_statement',
    'class_definition',
  ]);
  for (const node of found) {
    if (!node) continue;
    const line = lineOf(node);
    if (node.type === 'call') {
      const toName = leafName(field(node, 'function'));
      if (toName) push({ toName, callType: 'call', line });
      continue;
    }
    if (node.type === 'class_definition') {
      for (const base of basesOf(node)) {
        const toName = leafName(base);
        if (toName) push({ toName, callType: 'inherit', line });
      }
      continue;
    }
    const from = field(node, 'module_name');
    const names = children(node)
      .filter((child) => child.id !== from?.id)
      .map((child) => (field(child, 'name') ?? child).text.replace(/\s+/g, ''));
    for (const name of names) {
      push({
        toName: node.type === 'import_statement' ? (name.split('.').at(-1) ?? name) : name,
        callType: 'import',
        line,
        module:
          node.type === 'import_statement'
            ? name
            : (from?.text.replace(/\s+/g, '') ?? '__future__'),
      });
    }
  }
  return dedupeRefs(refs);
}

/** Undefined when the grammar cannot be loaded or yields nothing. */
export async function parsePythonTree(
  file: string,
  content: string,
): Promise<FileSymbols | undefined> {
  const base = file.replaceAll('\\', '/').split('/').at(-1) ?? file;
  const moduleName = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  const source = content.startsWith('\ufeff') ? content.slice(1) : content;
  return withFallbackTree('py', source, (root) => {
    const symbols = toIndexSymbols(collectSymbols(root, moduleName), file, 'py');
    const refs = collectRefs(root);
    if (symbols.length === 0 && refs.length === 0) return undefined;
    return { file, lang: 'py', symbols, refs, mtimeMs: Date.now() };
  });
}
