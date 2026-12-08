import { useMemo } from 'react';
import { cn } from '../lib/utils';
import { lineDiff } from './loom-diff';

/** Before and after, line by line; unchanged runs longer than six lines fold. */
export function LoomDiff({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  const rows: { kind: string; text: string }[] = [];
  let same: string[] = [];
  const flush = () => {
    if (same.length > 6) {
      rows.push(...same.slice(0, 2).map((text) => ({ kind: 'same', text })));
      rows.push({ kind: 'fold', text: `… ${same.length - 4} …` });
      rows.push(...same.slice(-2).map((text) => ({ kind: 'same', text })));
    } else rows.push(...same.map((text) => ({ kind: 'same', text })));
    same = [];
  };
  for (const line of lines) {
    if (line.kind === 'same') same.push(line.text);
    else {
      flush();
      rows.push(line);
    }
  }
  flush();
  return (
    <pre className="max-h-[50vh] overflow-auto rounded-md border border-border/60 font-mono text-[11px]">
      {rows.map((row, i) => (
        <div
          key={i}
          className={cn(
            'px-2 wrap-anywhere whitespace-pre-wrap',
            row.kind === 'add' && 'bg-success/15',
            row.kind === 'remove' && 'bg-destructive/15 line-through decoration-destructive/40',
            row.kind === 'fold' && 'text-muted-foreground',
          )}
        >
          {row.kind === 'add' ? '+ ' : row.kind === 'remove' ? '- ' : '  '}
          {row.text}
        </div>
      ))}
    </pre>
  );
}
