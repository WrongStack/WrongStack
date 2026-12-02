// Extracts bracket-style tool calls from content text as a fallback.

export interface BracketToolCall {
  toolUseId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface BracketParseResult {
  toolCalls: BracketToolCall[];
  cleanedText: string;
}

export function findJsonEnd(text: string, start: number): number {
  let braceCount = 0;
  let inString = false;
  let escapeNext = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i]!;
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (char === '\\') {
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') braceCount++;
      else if (char === '}') {
        braceCount--;
        if (braceCount === 0) return i;
      }
    }
  }
  return -1;
}

const BRACKET_PATTERN = /\[Called\s+([\w-]+)\s+with\s+args:\s*/g;

export function parseBracketToolCalls(text: string): BracketParseResult {
  const toolCalls: BracketToolCall[] = [];
  const removals: Array<{ start: number; end: number }> = [];

  BRACKET_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null = BRACKET_PATTERN.exec(text);
  while (match !== null) {
    const name = match[1]!;
    const jsonStart = match.index + match[0]!.length;
    const braceIdx = text.indexOf('{', jsonStart);
    if (braceIdx >= 0 && braceIdx === jsonStart) {
      const jsonEndIdx = findJsonEnd(text, braceIdx);
      if (jsonEndIdx >= 0) {
        const afterJson = text.indexOf(']', jsonEndIdx + 1);
        if (afterJson >= 0) {
          const between = text.substring(jsonEndIdx + 1, afterJson).trim();
          if (between.length === 0) {
            try {
              const args = JSON.parse(text.substring(braceIdx, jsonEndIdx + 1)) as Record<
                string,
                unknown
              >;
              toolCalls.push({ toolUseId: crypto.randomUUID(), name, arguments: args });
              removals.push({ start: match.index, end: afterJson + 1 });
            } catch {
              // Malformed JSON — leave the text untouched.
            }
          }
        }
      }
    }
    match = BRACKET_PATTERN.exec(text);
  }

  let cleanedText = text;
  for (let i = removals.length - 1; i >= 0; i--) {
    const removal = removals[i]!;
    cleanedText = cleanedText.substring(0, removal.start) + cleanedText.substring(removal.end);
  }
  return { toolCalls, cleanedText };
}
