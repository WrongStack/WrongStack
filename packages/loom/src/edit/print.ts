import { type Document, parse } from 'yaml';

/** Whitespace and bracket padding the printer may change without changing meaning. */
function shape(line: string): string {
  return line
    .replace(/\s+/g, ' ')
    .replace(/([[{]) /g, '$1')
    .replace(/ ([\]}])/g, '$1')
    .trim();
}

/** The source's indent width and whether its lists sit at their key's indent. */
function styleOf(text: string): { indent: number; indentSeq: boolean } {
  let indent = 0;
  for (const line of text.split('\n')) {
    const lead = /^( +)\S/.exec(line)?.[1]?.length ?? 0;
    if (lead > 0 && (indent === 0 || lead < indent)) indent = lead;
  }
  // `key:` followed by `- item` at the same indent.
  const indentSeq = !/^( *)[^\s#-][^\n]*:[ \t]*\r?\n\1- /m.test(text);
  return { indent: indent >= 2 && indent <= 8 ? indent : 2, indentSeq };
}

function sameMeaning(text: string, doc: Document): boolean {
  try {
    return (
      JSON.stringify(parse(text, { maxAliasCount: 50 })) ===
      JSON.stringify(doc.toJS({ maxAliasCount: 50 }))
    );
  } catch {
    return false;
  }
}

/**
 * Print an edited document, keeping every original line whose content the
 * edit did not change. The YAML printer normalizes spacing (`[ a, b ]`,
 * comment gaps); without this, editing one field would rewrite lines far from
 * it. Lines are matched in order (longest common subsequence on their shape),
 * printed in the source's own indent and list style. If the merged text does
 * not mean exactly what the document holds, the plain print is used.
 */
export function printEdited(original: string, doc: Document): string {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const plain = doc.toString({ lineWidth: 0, ...styleOf(original) });
  const next = plain.split('\n');
  const old = original.replace(/\r\n/g, '\n').split('\n');
  const a = old.map(shape);
  const b = next.map(shape);
  const n = a.length;
  const m = b.length;
  // Bounded: pipelines are small, but never spend more than ~4M cells.
  if (n * m > 4_000_000) return next.join(eol);
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = lcs[i] as Uint32Array;
    const below = lcs[i + 1] as Uint32Array;
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] =
        a[i] === b[j]
          ? (below[j + 1] as number) + 1
          : Math.max(below[j] as number, row[j + 1] as number);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (j < m) {
    if (i < n && a[i] === b[j]) {
      out.push(old[i] as string);
      i += 1;
      j += 1;
    } else if (i < n && (lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0)) {
      i += 1;
    } else {
      out.push(next[j] as string);
      j += 1;
    }
  }
  const merged = out.join('\n');
  return (sameMeaning(merged, doc) ? merged : plain).split('\n').join(eol);
}
