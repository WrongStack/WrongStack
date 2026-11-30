import {
  detectWorkflowTagCompletion,
  insertWorkflowTagCompletion,
  type WorkflowTag,
} from '@wrongstack/contracts/types/workflow-tags';
import { type RefObject, useRef, useState } from 'react';
import type { KeyEvent } from '../components/input.js';

interface Draft {
  buffer: string;
  cursor: number;
}

interface Choice extends Draft {
  generation: number;
  selected: number | null;
}

export interface WorkflowTagPickerView {
  tags: readonly WorkflowTag[];
  selected: number;
}

function selectedFor(draft: Draft, generation: number, choice: Choice | null): number | null {
  return choice?.generation === generation &&
    choice.buffer === draft.buffer &&
    choice.cursor === draft.cursor
    ? choice.selected
    : 0;
}

export function useWorkflowTagPicker({
  draft,
  draftRef,
  sessionGenerationRef,
  lastEnterAtRef,
  disabled,
  setDraft,
}: {
  draft: Draft;
  draftRef: RefObject<Draft>;
  sessionGenerationRef: RefObject<number>;
  lastEnterAtRef: RefObject<number>;
  disabled: boolean;
  setDraft: (buffer: string, cursor: number) => void;
}) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const choiceRef = useRef<Choice | null>(null);
  const selected = selectedFor(draft, sessionGenerationRef.current, choice);
  const completion =
    disabled || selected === null ? null : detectWorkflowTagCompletion(draft.buffer, draft.cursor);
  const view: WorkflowTagPickerView | undefined =
    completion && selected !== null ? { tags: completion.tags, selected } : undefined;

  const tryKey = (key: KeyEvent, isEnter: boolean): boolean => {
    if (disabled || key.ctrl || key.meta || key.shift || key.paste || key.mouse) return false;
    if (!key.escape && !key.upArrow && !key.downArrow && !key.tab && !isEnter) return false;
    // Text and Enter can arrive in one terminal read, before React commits the draft.
    const live = draftRef.current;
    const generation = sessionGenerationRef.current;
    const index = selectedFor(live, generation, choiceRef.current);
    if (index === null) return false;
    const match = detectWorkflowTagCompletion(live.buffer, live.cursor);
    const tag = match?.tags[index];
    if (!match || !tag) return false;

    if (key.escape || key.upArrow || key.downArrow) {
      const nextIndex = key.escape
        ? null
        : (index + (key.upArrow ? -1 : 1) + match.tags.length) % match.tags.length;
      const next = { ...live, generation, selected: nextIndex };
      choiceRef.current = next;
      setChoice(next);
    } else {
      const inserted = insertWorkflowTagCompletion(live.buffer, match.start, tag);
      if (isEnter) lastEnterAtRef.current = Date.now();
      setDraft(inserted.text, inserted.cursor);
    }
    return true;
  };

  return { view, tryKey };
}
