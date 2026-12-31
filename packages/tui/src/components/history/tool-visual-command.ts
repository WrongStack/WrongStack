import { numOf, stringOf, toolErrorMessage, tryParseJson } from './basic-format.js';
import {
  appendOutputPreview,
  numberFromParsedField,
  parseHeaderLine,
  parseNamedSections,
} from './tool-visual-format.js';
import type { ToolVisualLine, ToolVisualLineKind } from './tool-visual-types.js';

const VISUAL_MAX_LINES = 7;

export function visualCommand(
  toolName: string,
  text: string,
  ok: boolean,
): ToolVisualLine[] | undefined {
  const json = tryParseJson(text);
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (
      ok &&
      toolName === 'pwsh' &&
      ![
        'exit_code',
        'exitCode',
        'timed_out',
        'timedOut',
        'stdout',
        'stderr',
        'output',
        'error',
      ].some((key) => key in obj)
    )
      return undefined;
    return commandRows({
      exit: numOf(obj['exit_code']) ?? numOf(obj['exitCode']),
      timedOut: obj['timed_out'] === true || obj['timedOut'] === true,
      stdout:
        stringOf(obj['stdout']) ??
        stringOf(obj['output']) ??
        (ok ? stringOf(obj['message']) : undefined),
      stderr:
        stringOf(obj['stderr']) ??
        stringOf(obj['error']) ??
        (!ok ? toolErrorMessage(obj) : undefined),
      ok,
    });
  }

  const header = parseHeaderLine(text);
  const sections = parseNamedSections(text);
  if (
    !header.fields['exit_code'] &&
    !header.fields['exitCode'] &&
    !header.fields['timed_out'] &&
    !header.fields['timedOut'] &&
    sections.size === 0
  ) {
    return undefined;
  }
  return commandRows({
    exit:
      numberFromParsedField(header.fields, 'exit_code') ??
      numberFromParsedField(header.fields, 'exitCode'),
    timedOut: header.fields['timed_out'] === 'true' || header.fields['timedOut'] === 'true',
    stdout: sections.get('stdout') ?? sections.get('output'),
    stderr: sections.get('stderr') ?? sections.get('error'),
    ok,
    label: toolName,
  });
}

function commandRows(opts: {
  exit?: number | undefined;
  timedOut: boolean;
  stdout?: string | undefined;
  stderr?: string | undefined;
  ok: boolean;
  label?: string | undefined;
}): ToolVisualLine[] | undefined {
  const rows: ToolVisualLine[] = [];
  const statusKind: ToolVisualLineKind = opts.timedOut
    ? 'warn'
    : opts.ok && (opts.exit ?? 0) === 0
      ? 'ok'
      : 'error';
  const status = opts.timedOut
    ? 'timed out'
    : opts.exit !== undefined
      ? `exit ${opts.exit}`
      : opts.ok
        ? 'completed'
        : 'failed';
  rows.push({
    kind: statusKind,
    marker: statusKind === 'ok' ? 'ok ' : statusKind === 'warn' ? '! ' : 'x ',
    text: opts.label ? `${opts.label} ${status}` : status,
  });

  // Reserve space for both streams' omission counts. Failures lead with diagnostics.
  const same = opts.stdout?.trim() === opts.stderr?.trim();
  if (statusKind === 'ok') {
    appendOutputPreview(rows, opts.stdout, 'stdout');
    if (rows[1]?.kind === 'stdout') rows.shift();
    if (!same) appendOutputPreview(rows, opts.stderr, 'stderr', VISUAL_MAX_LINES - rows.length);
  } else {
    appendOutputPreview(rows, opts.stderr, 'stderr');
    if (statusKind === 'error' && opts.exit === undefined && rows[1]?.kind === 'stderr')
      rows.shift();
    if (!same) appendOutputPreview(rows, opts.stdout, 'stdout', VISUAL_MAX_LINES - rows.length);
  }
  return rows;
}
