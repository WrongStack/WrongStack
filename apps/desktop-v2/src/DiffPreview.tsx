import { Columns2, FilePenLine, MessageSquarePlus, Rows3 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DiffEditorSlot } from './CodeEditorSlot';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import { type DiffLine, lineDiff } from './file-model';

/** One row of the side-by-side diff: HEAD on the left, the working tree on the right. */
export interface SplitDiffRow {
  left: DiffLine | null;
  right: DiffLine | null;
  /** Indexes into the unified line list this row shows, for the changes-only context window. */
  sources: number[];
}

/**
 * Pairs the unified diff into side-by-side rows: an unchanged line fills both sides, and a run
 * of removed lines is laid against the run of added lines that follows it, so a changed line
 * reads across one row instead of as two rows with an empty half each.
 */
export function splitDiffRows(lines: readonly DiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.kind === 'same') {
      rows.push({ left: line, right: line, sources: [index] });
      index++;
      continue;
    }
    const removed: number[] = [],
      added: number[] = [];
    while (index < lines.length && lines[index]!.kind === 'remove') removed.push(index++);
    while (index < lines.length && lines[index]!.kind === 'add') added.push(index++);
    for (let k = 0; k < Math.max(removed.length, added.length); k++) {
      const l = removed[k],
        r = added[k];
      rows.push({
        left: l === undefined ? null : lines[l]!,
        right: r === undefined ? null : lines[r]!,
        sources: [l, r].filter((n): n is number => n !== undefined),
      });
    }
  }
  return rows;
}

function SplitCell({
  line,
  side,
  onComment,
  showComment,
}: {
  line: DiffLine | null;
  side: 'old' | 'new';
  onComment?: ((line: number) => void) | undefined;
  showComment: boolean;
}) {
  const { t } = useDesktopText();
  const number = line ? (side === 'old' ? line.oldLine : line.newLine) : null;
  const kind = line ? line.kind : 'empty';
  return (
    <>
      <span className={`diff-line-number diff-split-number diff-cell-${kind}`}>{number ?? ''}</span>
      <code className={`diff-${side}-cell diff-cell-${kind}`}>
        {line ? (
          <>
            <span className="diff-sign">
              {line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' '}
            </span>
            {line.text || ' '}
          </>
        ) : (
          ' '
        )}
        {onComment && showComment && number !== null ? (
          <button
            type="button"
            className="diff-line-comment diff-cell-comment"
            aria-label={t('diff.review', { line: number })}
            onClick={() => onComment(number)}
          >
            <MessageSquarePlus size={13} />
          </button>
        ) : null}
      </code>
    </>
  );
}

export function DiffPreview({
  before,
  after,
  path,
  onComment,
  edit,
}: {
  before: string;
  after: string;
  path: string;
  onComment?: (line: number) => void;
  /** Offers the editable side-by-side diff, which applies the working-tree side to the file. */
  edit?: { command: EngineCommand; onApplied: () => void } | undefined;
}) {
  const { t } = useDesktopText();
  const [split, setSplit] = useState(false),
    [all, setAll] = useState(false),
    [editing, setEditing] = useState(false);
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  const keep = useMemo(() => {
    const indexes = new Set<number>();
    lines.forEach((line, index) => {
      if (line.kind !== 'same')
        for (let j = Math.max(0, index - 3); j <= Math.min(lines.length - 1, index + 3); j++)
          indexes.add(j);
    });
    return indexes;
  }, [lines]);
  const rows = useMemo(() => (split ? splitDiffRows(lines) : []), [split, lines]);
  const added = lines.filter((l) => l.kind === 'add').length,
    removed = lines.filter((l) => l.kind === 'remove').length;
  return (
    <section className="file-diff-preview" aria-label={t('diff.label', { path })}>
      <div className="diff-preview-toolbar">
        <strong>{path.split('/').at(-1)}</strong>
        <span className="diff-added">+{added}</span>
        <span className="diff-removed">−{removed}</span>
        <button type="button" onClick={() => setAll(!all)}>
          {all ? t('diff.changesOnly') : t('diff.wholeFile')}
        </button>
        <div className="file-mode-switch">
          <button
            type="button"
            aria-label={t('diff.unified')}
            aria-pressed={!split && !editing}
            onClick={() => {
              setSplit(false);
              setEditing(false);
            }}
          >
            <Rows3 size={14} />
          </button>
          <button
            type="button"
            aria-label={t('diff.split')}
            aria-pressed={split && !editing}
            onClick={() => {
              setSplit(true);
              setEditing(false);
            }}
          >
            <Columns2 size={14} />
          </button>
          {edit && (
            <button
              type="button"
              aria-label={t('diff.edit')}
              title={t('diff.edit')}
              aria-pressed={editing}
              onClick={() => setEditing(true)}
            >
              <FilePenLine size={14} />
            </button>
          )}
        </div>
      </div>
      {editing && edit ? (
        <DiffEditorSlot
          path={path}
          before={before}
          after={after}
          command={edit.command}
          onApplied={edit.onApplied}
          loading={t('diff.editLoading')}
          onUnavailable={() => setEditing(false)}
        />
      ) : !added && !removed ? (
        <div className="file-quiet-state">{t('diff.matchesHead')}</div>
      ) : split ? (
        <div className="diff-code-lines diff-split">
          {rows.map((row, index) => {
            const shown = (r: SplitDiffRow | undefined) =>
              !!r && r.sources.some((s) => keep.has(s));
            if (!all && !shown(row))
              return index === 0 || shown(rows[index - 1]) ? (
                <button
                  type="button"
                  key={`gap-${index}`}
                  className="diff-gap"
                  onClick={() => setAll(true)}
                >
                  {t('diff.unchanged')}
                </button>
              ) : null;
            return (
              <div className="diff-code-line diff-split-row" key={index}>
                <SplitCell
                  line={row.left}
                  side="old"
                  onComment={onComment}
                  // A paired change gets a target per side; an unchanged row targets
                  // only the working-tree line, so there is one action, not two.
                  showComment={row.left !== null && row.left.kind !== 'same'}
                />
                <SplitCell
                  line={row.right}
                  side="new"
                  onComment={onComment}
                  showComment={row.right !== null}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="diff-code-lines">
          {lines.map((line, index) => {
            if (!all && !keep.has(index))
              return index === 0 || keep.has(index - 1) ? (
                <button
                  type="button"
                  key={`gap-${index}`}
                  className="diff-gap"
                  onClick={() => setAll(true)}
                >
                  {t('diff.unchanged')}
                </button>
              ) : null;
            return (
              <div className={`diff-code-line diff-line-${line.kind}`} key={index}>
                <span className="diff-line-number">{line.oldLine ?? ''}</span>
                <span className="diff-line-number">{line.newLine ?? ''}</span>
                <span className="diff-sign">
                  {line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' '}
                </span>
                <code>{line.text || ' '}</code>
                {onComment && (
                  <button
                    type="button"
                    className="diff-line-comment"
                    aria-label={t('diff.review', { line: line.newLine ?? line.oldLine })}
                    onClick={() => onComment(line.newLine ?? line.oldLine ?? 1)}
                  >
                    <MessageSquarePlus size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// The Changes view's other preview: an image's two versions, or why a binary file has no review.
export { BinaryChange } from './BinaryChange';
