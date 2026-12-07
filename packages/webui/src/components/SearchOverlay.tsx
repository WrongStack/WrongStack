import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { registerOpenModal } from '@/lib/open-modal-registry';
import { type ChatMessage, useChatStore, useUIStore } from '@/stores';

const searchButtonClass =
  'inline-flex size-11 shrink-0 items-center justify-center rounded hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30 @min-[26rem]/search:pointer-fine:size-7';

/** CSS rules for ::highlight() pseudo-elements (CSS Custom Highlights API).
 *  Injected via JavaScript to avoid lightningcss warnings — the pseudo-element
 *  is valid CSS (Chrome 105+, Firefox 123+) but lightningcss doesn't recognize it.
 *  Guarded with `CSS.highlights` feature detection so it is a no-op on
 *  unsupported browsers (Safari). */
const HIGHLIGHT_STYLES = `
::highlight(chat-search) { background-color: hsl(var(--primary) / 0.3); color: inherit; }
::highlight(chat-search-active) { background-color: hsl(var(--primary) / 0.85); color: hsl(var(--primary-foreground)); }
`;

/**
 * Lowercase `text` one code point at a time, remembering where each folded
 * code unit came from. Lowercasing can change length — `'İ'.toLowerCase()` is
 * `'i̇'` (two units) — so an index found in `text.toLowerCase()` is NOT an
 * index into `text`: every highlight after an `İ` was shifted, and one shifted
 * past the node end made `Range.setEnd` throw IndexSizeError.
 */
export function foldWithOffsets(text: string): {
  folded: string;
  start: number[];
  end: number[];
} {
  let folded = '';
  const start: number[] = [];
  const end: number[] = [];
  let index = 0;
  for (const char of text) {
    const lower = char.toLowerCase();
    for (let k = 0; k < lower.length; k++) {
      start.push(index);
      end.push(index + char.length);
    }
    folded += lower;
    index += char.length;
  }
  return { folded, start, end };
}

export function messageSearchText(m: ChatMessage): string {
  if (m.thinkingLog) {
    return [m.content, m.thinkingLog.text].filter(Boolean).join('\n');
  }
  if (m.role === 'tool') {
    return [m.toolName ?? '', m.toolResult ?? '', JSON.stringify(m.toolInput ?? '')].join('\n');
  }
  return m.content;
}

/**
 * Ctrl+F overlay that searches the current chat transcript. Hits are
 * counted as the user types; ↑/↓ step between hits and Enter scrolls the
 * highlighted message into view. The actual highlight is handed off via a
 * DOM data attribute so we don't need to invasively rewrap message
 * rendering — see ChatView for where the active hit gets the highlight
 * class applied.
 */
export function SearchOverlay() {
  const { t } = useAppTranslation();
  const open = useUIStore((s) => s.searchOpen);
  const setOpen = useUIStore((s) => s.setSearchOpen);
  // Register as an open modal so the global Esc handler defers to this
  // dialog instead of aborting the in-flight run underneath it.
  useEffect(() => {
    if (!open) return;
    return registerOpenModal('search-overlay');
  }, [open]);
  const query = useUIStore((s) => s.searchQuery);
  const setQuery = useUIStore((s) => s.setSearchQuery);
  const messages = useChatStore((s) => s.messages);

  const requestScrollToMessage = useUIStore((s) => s.requestScrollToMessage);
  const setSearchActiveMessageId = useUIStore((s) => s.setSearchActiveMessageId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeHit, setActiveHit] = useState(0);
  // Bumped over a few frames after a navigation so the highlight pass re-runs
  // once the (virtualized-out) active hit has been scrolled in and mounted.
  const [repaintNonce, setRepaintNonce] = useState(0);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  /** Close and hand focus back to the chat textarea — without this, keyboard
   *  users are left with no focused element after Escape/✕. */
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => document.querySelector('textarea')?.focus());
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  // Inject ::highlight() CSS rules once on mount. lightningcss warns about
  // ::highlight() being an unrecognized pseudo-element, so we bypass it
  // entirely by injecting via JavaScript. The rules are inert on browsers
  // without CSS Custom Highlights API support (Safari) — the JS side already
  // guards with `CSS.highlights` feature detection.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = HIGHLIGHT_STYLES;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, []);

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as string[];
    return messages.filter((m) => messageSearchText(m).toLowerCase().includes(q)).map((m) => m.id);
  }, [messages, query]);

  useEffect(() => {
    if (activeHit >= hits.length) setActiveHit(0);
  }, [hits, activeHit]);

  useEffect(() => {
    setSearchActiveMessageId(open && query.trim() ? (hits[activeHit] ?? null) : null);
  }, [open, query, hits, activeHit, setSearchActiveMessageId]);

  // Paint every match of the current query inside chat bubbles using the
  // CSS Custom Highlights API. We walk the text nodes under every
  // `[data-message-id]` element, build Range objects per hit, then register
  // two highlights: `chat-search` covers everything, `chat-search-active`
  // covers only the message currently navigated to (so the user can see
  // where they are in the list). The registry is cleared on unmount and on
  // every query change so stale ranges don't linger.
  useEffect(() => {
    // Feature-detect — falls back to silent no-op on older browsers; the
    // ring-flash navigation behaviour below still works.
    const win = window as never as {
      CSS?: { highlights?: Map<string, unknown> };
      Highlight?: new (...ranges: Range[]) => unknown | undefined;
    };
    const highlights = win.CSS?.highlights;
    const HighlightCtor = win.Highlight;
    if (!highlights || !HighlightCtor) return;
    const clear = () => {
      highlights.delete('chat-search');
      highlights.delete('chat-search-active');
    };
    const q = query.trim();
    if (!q || !open) {
      clear();
      return;
    }
    const lcQuery = foldWithOffsets(q).folded;
    const allRanges: Range[] = [];
    const activeRanges: Range[] = [];
    const activeId = hits[activeHit];
    for (const el of document.querySelectorAll('[data-message-id]')) {
      const id = (el as HTMLElement).dataset.messageId;
      const isActive = id === activeId;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text | null;
      while (node) {
        const text = node.nodeValue ?? '';
        if (text.length > 0) {
          const { folded: lc, start, end } = foldWithOffsets(text);
          let from = 0;
          while (from <= lc.length - lcQuery.length) {
            const at = lc.indexOf(lcQuery, from);
            if (at === -1) break;
            const range = document.createRange();
            // Folded offsets mapped back onto the node's own text.
            range.setStart(node, start[at]!);
            range.setEnd(node, end[at + lcQuery.length - 1]!);
            allRanges.push(range);
            if (isActive) activeRanges.push(range);
            from = at + lcQuery.length;
          }
        }
        node = walker.nextNode() as Text | null;
      }
    }
    if (allRanges.length > 0) {
      highlights.set('chat-search', new HighlightCtor(...allRanges) as never);
    } else {
      highlights.delete('chat-search');
    }
    if (activeRanges.length > 0) {
      highlights.set('chat-search-active', new HighlightCtor(...activeRanges) as never);
    } else {
      highlights.delete('chat-search-active');
    }
    return clear;
  }, [query, hits, activeHit, open, repaintNonce]);

  // Resolve the active hit id here (primitive string, not the hits array) so
  // the scroll effect below only re-fires when the *target message* actually
  // changes. Depending on `hits` (the array) caused re-scrolls on every
  // message update (streaming deltas, tool progress, …) because useMemo gives
  // the array a new identity each time even though the active hit's id is
  // identical.
  const activeHitId = hits[activeHit];

  useEffect(() => {
    if (!activeHitId) return;
    // The chat list is virtualized, so the hit may have no DOM node yet — ask
    // ChatView to scroll its VList to that row, then repaint highlights over
    // the next few frames once the element has mounted.
    requestScrollToMessage(activeHitId);
    let n = 0;
    let raf = requestAnimationFrame(function tick() {
      setRepaintNonce((v) => v + 1);
      if (++n < 3) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeHitId, requestScrollToMessage]);

  if (!open) return null;

  const step = (dir: 1 | -1) => {
    if (hits.length === 0) return;
    setActiveHit((i) => (i + dir + hits.length) % hits.length);
  };

  return (
    <div className="ws-dialog @container/search absolute top-2 right-4 z-30 w-[28rem] max-w-[calc(100%-2rem)] rounded-lg border bg-popover">
      <div className="flex flex-col px-2 py-1 @min-[26rem]/search:flex-row @min-[26rem]/search:items-center @min-[26rem]/search:gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            aria-label={t('activity:search.placeholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                close();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                step(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                step(-1);
              }
            }}
            placeholder={t('activity:search.placeholder')}
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-base placeholder:text-muted-foreground @min-[26rem]/search:pointer-fine:text-sm"
          />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/60 px-1 pt-1 @min-[26rem]/search:border-t-0 @min-[26rem]/search:pt-0">
          <span role="status" className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {hits.length === 0 ? (query.trim() ? '0' : '') : `${activeHit + 1} / ${hits.length}`}
          </span>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => step(-1)}
              disabled={hits.length === 0}
              className={searchButtonClass}
              title={t('activity:search.prevHit')}
              aria-label={t('activity:search.prevHit')}
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              disabled={hits.length === 0}
              className={searchButtonClass}
              title={t('activity:search.nextHit')}
              aria-label={t('activity:search.nextHit')}
            >
              <ArrowDown className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={close}
              className={searchButtonClass}
              title={t('activity:search.close')}
              aria-label={t('activity:search.close')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
