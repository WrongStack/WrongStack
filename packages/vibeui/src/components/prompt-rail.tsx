'use client';

import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type PromptRailEntry,
  promptAtLine,
  promptRailEntries,
  sameEntries,
} from '../lib/prompt-rail';
import type { ChatEntry } from '../lib/session-state';
import './prompt-rail.css';

/**
 * A column of ticks along the conversation's edge, one per prompt the reader wrote. Hovering or
 * focusing a tick shows that prompt; choosing it scrolls the transcript there. The rail tracks
 * the prompt being read through scroll events of its parent (captured, since scroll does not
 * bubble), so it can sit beside any scroller in the same box.
 */
export function PromptRail({
  entries,
  locate,
  onJump,
  label,
  tickLabel,
  emptyPreview,
}: {
  entries: readonly PromptRailEntry[];
  /** Position in `entries` of the prompt being read, or -1. */
  locate: () => number;
  onJump: (entry: PromptRailEntry) => void;
  label: string;
  /** The tick's name; the prompt itself is its description, so names stay short and unique. */
  tickLabel: (n: number) => string;
  emptyPreview: string;
}) {
  const nav = useRef<HTMLElement>(null),
    track = useRef<HTMLDivElement>(null),
    tip = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [hover, setHover] = useState<{ position: number; center: number } | null>(null);
  const liveLocate = useRef(locate);
  liveLocate.current = locate;
  // A chosen prompt stays marked until the conversation moves on: near the end a short last
  // turn cannot bring it to the top, and the position alone would name the newest prompt.
  const held = useRef<{ at: number; anchor?: number } | null>(null);
  const visible = entries.length >= 2;
  useEffect(() => {
    const host = nav.current?.parentElement;
    if (!visible || !host) return;
    held.current = null;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!held.current) setActive(liveLocate.current());
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const scrolled = (event: Event) => {
      const hold = held.current,
        target = event.target;
      if (hold && target instanceof Element && !nav.current?.contains(target)) {
        // The jump scrolls for a moment (a virtual list also corrects itself); after that,
        // any real move of the conversation ends the hold, whatever moved it.
        if (performance.now() - hold.at < 600 || hold.anchor === undefined)
          hold.anchor = target.scrollTop;
        else if (Math.abs(target.scrollTop - hold.anchor) > 48) held.current = null;
      }
      schedule();
    };
    const release = (event: Event) => {
      if (nav.current?.contains(event.target as Node)) return;
      // Typing in the composer (or any field beside the transcript) is not the reader moving the
      // conversation; only keys aimed at the transcript itself can end a held jump.
      if (
        (event.type === 'keydown' || event.type === 'pointerdown' || event.type === 'touchstart') &&
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.tagName === 'INPUT' ||
          event.target.tagName === 'TEXTAREA' ||
          event.target.tagName === 'SELECT')
      )
        return;
      held.current = null;
      // At the end a wheel moves nothing and fires no scroll; read the position now.
      schedule();
    };
    const manual = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    schedule();
    host.addEventListener('scroll', scrolled, { capture: true, passive: true });
    for (const type of manual)
      host.addEventListener(type, release, { capture: true, passive: true });
    return () => {
      host.removeEventListener('scroll', scrolled, { capture: true });
      for (const type of manual) host.removeEventListener(type, release, { capture: true });
      if (frame) cancelAnimationFrame(frame);
    };
  }, [visible, entries]);
  // Keep the prompt being read in view when the rail itself has to scroll.
  useEffect(() => {
    const box = track.current;
    const tick = box?.children[active] as HTMLElement | undefined;
    if (!box || !tick) return;
    if (tick.offsetTop < box.scrollTop) box.scrollTop = tick.offsetTop;
    else if (tick.offsetTop + tick.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = tick.offsetTop + tick.offsetHeight - box.clientHeight;
  }, [active]);
  // Centre the tooltip on its tick, kept inside the box that clips the rail.
  useLayoutEffect(() => {
    const element = tip.current,
      rail = nav.current;
    if (!hover || !element || !rail) return;
    const host = rail.parentElement;
    const railTop = rail.getBoundingClientRect().top - (host?.getBoundingClientRect().top ?? 0);
    const height = element.offsetHeight;
    const lowest = (host?.clientHeight ?? Number.POSITIVE_INFINITY) - railTop - height - 8;
    const top = Math.max(8 - railTop, Math.min(lowest, hover.center - height / 2));
    element.style.top = `${top}px`;
  }, [hover]);
  if (!visible) return null;
  const show = (position: number, element: HTMLElement) => {
    const box = nav.current?.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    if (box) setHover({ position, center: rect.top + rect.height / 2 - box.top });
  };
  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const ticks = Array.from(track.current?.children ?? []) as HTMLElement[];
    const current = ticks.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'ArrowUp'
        ? current - 1
        : event.key === 'ArrowDown'
          ? current + 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? ticks.length - 1
              : null;
    if (next === null || current < 0) return;
    event.preventDefault();
    ticks[Math.max(0, Math.min(ticks.length - 1, next))]?.focus();
  };
  const focusable = active >= 0 ? active : entries.length - 1;
  const shown = hover ? entries[hover.position] : undefined;
  return (
    <nav ref={nav} className="prompt-rail" aria-label={label} onMouseLeave={() => setHover(null)}>
      <div ref={track} className="prompt-rail-track">
        {entries.map((entry, position) => (
          <button
            key={entry.key}
            type="button"
            className="prompt-rail-tick"
            tabIndex={position === focusable ? 0 : -1}
            aria-current={position === active ? 'location' : undefined}
            aria-label={tickLabel(position + 1)}
            aria-description={entry.preview || emptyPreview}
            onMouseEnter={(event) => show(position, event.currentTarget)}
            onFocus={(event) => show(position, event.currentTarget)}
            onBlur={() => setHover(null)}
            onKeyDown={move}
            onClick={() => {
              held.current = { at: performance.now() };
              setActive(position);
              onJump(entry);
            }}
          />
        ))}
      </div>
      {shown && hover && (
        <div ref={tip} className="prompt-rail-tip" aria-hidden="true">
          <strong>#{hover.position + 1}</strong>
          <span>{shown.preview || emptyPreview}</span>
        </div>
      )}
    </nav>
  );
}

/** The conversation's prompt rail; finds each prompt by its article (`chat-<id>`). */
export function ConversationPromptRail({
  messages,
  scroller,
  onJump,
}: {
  messages: readonly Pick<ChatEntry, 'id' | 'role' | 'text'>[];
  scroller: RefObject<HTMLElement | null>;
  onJump: (id: string) => void;
}) {
  // Streaming rewrites the message list on every chunk; the prompts themselves rarely change.
  const stable = useRef<PromptRailEntry[]>([]);
  const entries = useMemo(() => {
    const next = promptRailEntries(messages);
    if (!sameEntries(stable.current, next)) stable.current = next;
    return stable.current;
  }, [messages]);
  return (
    <PromptRail
      entries={entries}
      locate={() => {
        const view = scroller.current;
        if (!view) return -1;
        const atEnd = view.scrollHeight - view.scrollTop - view.clientHeight < 48;
        const tops = entries.map(
          (entry) => document.getElementById(`chat-${entry.key}`)?.getBoundingClientRect().top,
        );
        return promptAtLine(tops, view.getBoundingClientRect().top + 24, atEnd);
      }}
      onJump={(entry) => onJump(entry.key)}
      label="Your prompts"
      tickLabel={(n) => `Prompt ${n}`}
      emptyPreview="Attachment only"
    />
  );
}
