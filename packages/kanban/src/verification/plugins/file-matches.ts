/**
 * file_matches plugin — reads a file and tests its content against a regex pattern.
 * The pattern is stored in check.notes as a JSON object { file, pattern, flags }.
 * Produces evidence: { path, pattern, matched, lineNumbers[] }.
 */

import type { KanbanCheck, KanbanVerificationCheckResult } from '../../types.js';
import { capSubject, compileSafeRegex, MAX_SUBJECT_LEN } from '../safe-regex.js';
import type { VerificationContext } from '../verification-context.js';
import type { VerifierPlugin } from '../verifier-plugin.js';

/**
 * Search the part of `content` behind the regex subject cap, line by line, so
 * the subject stays bounded. `line` is the first match; `complete` says whether
 * "no match" can be trusted. A file-level anchor or a negative lookaround means
 * something else on a lone line, so such a pattern is not searched here at all;
 * a pattern that can span lines, or a line longer than the cap, can be missed.
 */
function searchBehindCap(
  content: string,
  pattern: string,
  flags: string,
): { line?: number; complete: boolean } {
  const bare = pattern.replace(/\\[\s\S]/g, '').replace(/\[[^\]]*\]/g, '');
  const fileAnchored = !flags.includes('m') && /[\^$]/.test(bare);
  if (fileAnchored || flags.includes('y') || /\(\?<?!/.test(pattern)) return { complete: false };
  const compiled = compileSafeRegex(pattern, flags.replace('g', ''));
  if (!compiled.ok) return { complete: false };

  const start = content.lastIndexOf('\n', MAX_SUBJECT_LEN - 1) + 1;
  let line = content.slice(0, start).split('\n').length;
  let complete = !flags.includes('s') && !/\\[nrsWDPxuc]|\[\^|[\r\n]/.test(pattern);
  for (const text of content.slice(start).split('\n')) {
    if (compiled.regex.test(capSubject(text))) return { line, complete: true };
    if (text.length > MAX_SUBJECT_LEN) complete = false;
    line += 1;
  }
  return { complete };
}

export class FileMatchesPlugin implements VerifierPlugin {
  readonly id = 'file_matches';
  readonly kind = 'deterministic' as const;

  canHandle(checkType: string): boolean {
    return checkType === 'file_matches';
  }

  async verify(
    check: KanbanCheck,
    context: VerificationContext,
  ): Promise<KanbanVerificationCheckResult> {
    // Parse config from notes JSON or extract from description
    let config: { file: string; pattern: string; flags?: string } | null = null;
    try {
      if (check.notes?.trim()) {
        const parsed: unknown = JSON.parse(check.notes);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const rec = parsed as Record<string, unknown>;
          const validFlags = rec['flags'] === undefined || typeof rec['flags'] === 'string';
          config =
            typeof rec['file'] === 'string' && typeof rec['pattern'] === 'string' && validFlags
              ? {
                  file: rec['file'].trim(),
                  pattern: rec['pattern'],
                  ...(typeof rec['flags'] === 'string' ? { flags: rec['flags'] } : {}),
                }
              : { file: '', pattern: '' };
        } else {
          config = { file: '', pattern: '' };
        }
      }
    } catch {
      // not JSON — parse from description
    }

    if (!config) {
      // Fallback: description = "file should contain pattern"
      const parts = check.description.split(/\s+(should|must|contains?)\s+/i);
      // A two-word connector (`should contain`, `must match`) splits on the
      // modal, leaving the verb glued to the pattern — `"a.ts should contain
      // TODO"` yielded `"contain TODO"`, which no file matches, so a card that
      // genuinely met its criterion failed verification. Drop a leading verb.
      const pattern = (parts.length >= 3 ? (parts[parts.length - 1]?.trim() ?? '') : '').replace(
        /^(?:contain(?:s|ing)?|include(?:s|ing)?|match(?:es|ing)?|hav(?:e|ing)|with)\s+/i,
        '',
      );
      config = {
        file: parts[0]?.trim() ?? '',
        pattern,
      };
    }

    if (!config.file || !config.pattern) {
      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: 'error',
        evidence: {},
        error: 'file_matches check requires { file, pattern } in notes JSON or description.',
      };
    }

    // The pattern arrives from check config, which the agent may author from
    // repo content — untrusted. Compile it through the ReDoS guard rather than
    // `new RegExp` directly, and report a bad pattern as a check error instead
    // of throwing out of the plugin.
    const compiled = compileSafeRegex(config.pattern, config.flags ?? '');
    if (!compiled.ok) {
      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: 'error',
        evidence: { path: config.file, pattern: config.pattern },
        error: `Invalid file_matches pattern: ${compiled.reason}`,
      };
    }

    try {
      const content = await context.readFile(config.file);
      const regex = compiled.regex;
      const capped = capSubject(content);
      const match = capped.match(regex);
      const lineNumbers: number[] = [];
      if (match) {
        // Collect line numbers for matches. If the pattern is not global, compile
        // a global variant using the same pattern and flags to find all match locations.
        const flags = config.flags ?? '';
        const globalFlags = flags.includes('g') ? flags : `${flags}g`;
        const globalCompiled = compileSafeRegex(config.pattern, globalFlags);
        const scanRegex = globalCompiled.ok ? globalCompiled.regex : regex;
        scanRegex.lastIndex = 0;
        for (let m = scanRegex.exec(capped); m !== null; m = scanRegex.exec(capped)) {
          const lineNo = capped.slice(0, m.index).split('\n').length;
          lineNumbers.push(lineNo);
          if (!scanRegex.global) break;
          // A global regex whose match is empty (`b*`, `\s*`, `^`, `\b`) does
          // NOT advance `lastIndex`, so `exec` returns the identical
          // zero-length match at the same index forever. Step past it
          // explicitly: without this the loop grows `lineNumbers` until V8
          // throws `RangeError: Invalid array length`, which the catch below
          // reports as a bogus file-read error instead of a match verdict.
          if (m[0]?.length === 0) scanRegex.lastIndex += 1;
        }
      }

      let matched = match !== null;
      if (!matched && content.length > MAX_SUBJECT_LEN) {
        const rest = searchBehindCap(content, config.pattern, config.flags ?? '');
        if (rest.line !== undefined) {
          matched = true;
          lineNumbers.push(rest.line);
        } else if (!rest.complete) {
          return {
            checkId: check.id,
            description: check.description,
            type: check.type,
            status: 'error',
            evidence: { path: config.file, pattern: config.pattern },
            error:
              `Pattern "${config.pattern}" was not found, but ${config.file} is larger than the ` +
              `${MAX_SUBJECT_LEN} characters it can be searched in as a whole. ` +
              'Use a pattern that matches within one line, without file anchors or negative lookarounds.',
          };
        }
      }

      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: matched ? 'passed' : 'failed',
        evidence: {
          path: config.file,
          pattern: config.pattern,
          matched,
          matchCount: lineNumbers.length,
          lineNumbers: lineNumbers.length > 0 ? lineNumbers : undefined,
        },
        error: matched ? undefined : `Pattern "${config.pattern}" not found in ${config.file}.`,
      };
    } catch (err) {
      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: 'error',
        evidence: { path: config.file, pattern: config.pattern },
        error: `Error reading ${config.file}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}
