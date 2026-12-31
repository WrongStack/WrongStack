import { sanitizeTerminalText } from '../../terminal-width.js';
import { stringOf, toolErrorMessage, tryParseJson } from './basic-format.js';
import {
  parseHeaderLine,
  parseKeyValueLines,
  parseNamedSections,
  recordToStringFields,
  numberFromParsedField,
} from './tool-visual-format.js';
import type { ToolVisualLine } from './tool-visual-types.js';

const verifiers = new Set(['test', 'typecheck', 'lint', 'format']);
export function isVerifier(name: string) {
  return verifiers.has(name);
}

// Show one actionable location and its message, not the runner's startup banner.
function diagnostic(context: string, kind: 'stderr' | 'warn'): ToolVisualLine[] {
  const lines = sanitizeTerminalText(context)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const location = /^(.+?\.[\w-]+)(?:\((\d+),(\d+)\)|:(\d+):(\d+)):?\s*(.*)$/u;
  const index = lines.findIndex(
    (line) =>
      location.test(line) ||
      /^(?:FAIL\b|AssertionError|Error:|error TS|× |✗ |\(fail\))/iu.test(line),
  );
  const line = lines[Math.max(index, 0)];
  if (!line) return [];
  const match = location.exec(line);
  if (match) {
    const message = match[6]?.replace(/^error (TS\d+:)/iu, '$1').split(/\s+━+/u)[0];
    const rows: ToolVisualLine[] = [
      {
        kind: 'path',
        path: match[1] + ':' + (match[2] ?? match[4]) + ':' + (match[3] ?? match[5]),
        text: '',
      },
    ];
    const detail = message || lines[index + 1];
    if (detail) rows.push({ kind, text: detail });
    return rows;
  }
  const failedTest = /^FAIL\s+(.+?\.[cm]?[jt]sx?)(?:\s+>\s+(.+))?$/iu.exec(line);
  const rows: ToolVisualLine[] = failedTest
    ? [{ kind: 'path', path: failedTest[1], text: '' }]
    : [{ kind, text: line }];
  if (failedTest?.[2]) rows.push({ kind, text: failedTest[2] });
  const reason = lines.find(
    (item, i) =>
      i > Math.max(index, 0) &&
      /^(?:AssertionError|Error:|TypeError:|expected |error:)/iu.test(item),
  );
  if (reason && reason !== line) rows.push({ kind, text: reason });
  return rows;
}

export function visualVerifier(name: string, text: string, ok: boolean): ToolVisualLine[] {
  const parsed = tryParseJson(text);
  const obj =
    parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  const sections = obj ? undefined : parseNamedSections(text);
  const fields = obj
    ? recordToStringFields(obj)
    : { ...parseHeaderLine(text).fields, ...parseKeyValueLines(sections?.get('report') ?? '') };
  const count = (key: string) => numberFromParsedField(fields, key);
  const exit = count('exit_code');
  const errors = count('errors') ?? 0;
  const failed = count('failed') ?? 0;
  const warnings = count('warnings') ?? 0;
  const changed = count('files_changed') ?? 0;
  const passed = count('passed');
  const total = count('tests_run');
  const status = fields['status'];
  const noTests =
    name === 'test' &&
    (status === 'no_tests' || (total === 0 && !failed && status !== 'failed' && !exit));
  const errorContext = sections?.get('error_context') ?? fields['error_context'];
  const warningContext = sections?.get('warning_context') ?? fields['warning_context'];
  const broken =
    !ok ||
    errors > 0 ||
    failed > 0 ||
    status === 'failed' ||
    status === 'error' ||
    Boolean(errorContext || obj?.['error']) ||
    (!noTests && exit !== undefined && exit !== 0);
  const kind = broken ? 'error' : noTests || changed > 0 || status === 'changed' ? 'warn' : 'ok';
  const parts: string[] = [];
  if (failed) parts.push(failed + ' failed');
  if (errors) parts.push(errors + (errors === 1 ? ' error' : ' errors'));
  if (broken && !parts.length) parts.push(exit ? 'exit ' + exit : 'failed');
  if (noTests) parts.push('no tests');
  else if (name === 'test' && passed !== undefined && total && total > 0)
    parts.push(passed + '/' + total + ' passed');
  if (warnings) parts.push(warnings + (warnings === 1 ? ' warning' : ' warnings'));
  if (changed) parts.push(changed + ' changed');
  if (!parts.length)
    parts.push(
      status === 'changed' ? 'changed' : status === 'passed' || exit === 0 ? 'passed' : 'completed',
    );
  const rows: ToolVisualLine[] = [
    {
      kind,
      marker: kind === 'ok' ? 'ok ' : kind === 'warn' ? '! ' : 'x ',
      text: parts.join(' · '),
      compactText: parts[0],
    },
  ];
  const output = obj
    ? (toolErrorMessage(obj) ?? stringOf(obj['output']))
    : (sections?.get('output') ??
      (!sections?.size && !Object.keys(fields).length ? text : undefined));
  const context = broken
    ? (errorContext ?? output)
    : (warningContext ?? (warnings ? output : undefined));
  if (context) rows.push(...diagnostic(context, broken ? 'stderr' : 'warn'));
  return rows;
}
