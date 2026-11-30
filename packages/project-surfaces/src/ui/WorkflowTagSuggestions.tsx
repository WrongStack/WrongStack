import {
  detectWorkflowTagCompletion,
  insertWorkflowTagCompletion,
  type WorkflowTag,
} from '@wrongstack/webui-protocol';
import { useId, useState } from 'react';

export function useWorkflowTagSuggestions({
  draft,
  cursor,
  scope,
  disabled,
  onInsert,
}: {
  draft: string;
  cursor: number;
  scope: string | null;
  disabled?: boolean;
  onInsert: (text: string, cursor: number) => void;
}) {
  const listId = useId();
  const [dismissed, setDismissed] = useState('');
  const [selection, setSelection] = useState({ key: '', index: 0 });
  const key = `${scope}\0${draft}\0${cursor}`;
  const completion =
    disabled || dismissed === key ? null : detectWorkflowTagCompletion(draft, cursor);
  const tags = completion?.tags ?? [];
  const index = selection.key === key ? selection.index : 0;

  const pick = (tag: WorkflowTag) => {
    if (!completion) return;
    const next = insertWorkflowTagCompletion(draft, completion.start, tag);
    onInsert(next.text, next.cursor);
  };

  const onKey = (pressed: string, shift: boolean): boolean => {
    const selected = tags[index];
    if (!selected) return false;
    if (pressed === 'Escape') setDismissed(key);
    else if (pressed === 'ArrowUp' || pressed === 'ArrowDown')
      setSelection({
        key,
        index: (index + (pressed === 'ArrowUp' ? -1 : 1) + tags.length) % tags.length,
      });
    else if (!shift && (pressed === 'Enter' || pressed === 'Tab')) pick(selected);
    else return false;
    return true;
  };

  return {
    listId,
    open: completion !== null,
    tags,
    index,
    activeId: completion ? `${listId}-${index}` : undefined,
    pick,
    select: (index: number) => setSelection({ key, index }),
    onKey,
  };
}

export function WorkflowTagSuggestions({
  picker,
  label,
  className,
  optionClassName,
}: {
  picker: ReturnType<typeof useWorkflowTagSuggestions>;
  label: string;
  className: string;
  optionClassName?: string;
}) {
  if (!picker.open) return null;
  return (
    <div id={picker.listId} role="listbox" aria-label={label} className={className}>
      {picker.tags.map((tag, index) => (
        <button
          type="button"
          role="option"
          key={tag}
          id={`${picker.listId}-${index}`}
          aria-selected={index === picker.index}
          className={optionClassName}
          onPointerDown={(event) => event.preventDefault()}
          onMouseEnter={() => picker.select(index)}
          onClick={() => picker.pick(tag)}
        >
          {tag}
        </button>
      ))}
    </div>
  );
}
