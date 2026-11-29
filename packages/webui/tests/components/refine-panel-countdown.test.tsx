// Regression tests for the RefinePanel pre-refine countdown phase.
//
// Key invariant under test: a parent re-render mid-countdown must NOT reset
// the timer. The original bug was that `onStartRefine` (an inline arrow
// passed by ChatInput) got a new identity on every parent re-render, and
// since it was in the countdown effect's dependency array, any unrelated
// store update (fleet status, file ref change, etc.) tore down the interval
// and restarted the countdown from 3. The fix stored the callback in a ref
// and made the effect depend only on `[status]`.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mocks ──────────────────────────────────────────────────────────────
// RefinePanel pulls from useAppTranslation (i18n) and useLocalPrefs. We
// stub both so the test stays focused on countdown mechanics and doesn't
// drag in the full i18n provider chain.

vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && 'seconds' in opts) return `${key}:${String(opts.seconds)}`;
      return key;
    },
  }),
}));

const localPrefsState = {
  enhanceLanguage: 'original' as 'original' | 'english',
  enhanceCountdownMs: 3_000,
  yolo: false,
};
vi.mock('@/stores/local-prefs', () => ({
  useLocalPrefs: (selector: (s: typeof localPrefsState) => unknown) => selector(localPrefsState),
}));

// useWebSocket is used by the panel for updatePrefs in the toggle handlers
// — we don't exercise those here but the import runs at module level.
const updatePrefsMock = vi.fn();
vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => ({ updatePrefs: updatePrefsMock }),
}));

import { type RefineDecision, RefinePanel } from '../../src/components/RefinePanel.js';
import { useUIStore } from '../../src/stores/ui-store.js';

beforeEach(() => {
  localPrefsState.enhanceLanguage = 'original';
  localPrefsState.enhanceCountdownMs = 3_000;
  localPrefsState.yolo = false;
  updatePrefsMock.mockClear();
  useUIStore.setState({ refinePanel: null });
});

afterEach(() => {
  vi.useRealTimers();
});

// ── Helpers ────────────────────────────────────────────────────────────

interface RenderOpts {
  status?: 'countdown' | 'refining' | 'ready' | 'failed';
  onStartRefine?: () => void;
  onDecision?: (d: RefineDecision) => void;
  onCopyToInput?: ((text: string) => void) | undefined;
  original?: string;
  refined?: string;
  english?: string;
  autoSendDelayMs?: number;
  /** Pass explicitly to omit the prop entirely (guards the copy icons). */
  withCopyToInput?: boolean;
}

function renderCountdown(opts: RenderOpts = {}) {
  const onDecision = opts.onDecision ?? vi.fn();
  const onStartRefine = opts.onStartRefine ?? vi.fn();
  const withCopy = opts.withCopyToInput ?? true;
  const onCopyToInput = withCopy ? (opts.onCopyToInput ?? vi.fn()) : undefined;

  const utils = render(
    <RefinePanel
      original={opts.original ?? 'fix the bug'}
      refined={opts.refined ?? 'fix the bug'}
      english={opts.english ?? 'fix the bug'}
      autoSendDelayMs={opts.autoSendDelayMs ?? 0}
      status={opts.status ?? 'countdown'}
      onDecision={onDecision}
      onStartRefine={onStartRefine}
      onCopyToInput={onCopyToInput}
    />,
  );

  return { ...utils, onDecision, onStartRefine, onCopyToInput };
}

// ── Tests ──────────────────────────────────────────────────────────────

describe('RefinePanel — countdown phase', () => {
  it('shows the countdown badge starting at 3', () => {
    renderCountdown();
    // The badge renders the number "3" inside the panel header.
    expect(screen.getByText('3')).toBeDefined();
  });

  it('fires onStartRefine after 3 seconds', () => {
    vi.useFakeTimers();
    const onStartRefine = vi.fn();
    renderCountdown({ onStartRefine });

    expect(onStartRefine).not.toHaveBeenCalled();

    // 1s → still 2
    act(() => vi.advanceTimersByTime(1000));
    expect(onStartRefine).not.toHaveBeenCalled();

    // 2s → still 1
    act(() => vi.advanceTimersByTime(1000));
    expect(onStartRefine).not.toHaveBeenCalled();

    // 3s → fires
    act(() => vi.advanceTimersByTime(1000));
    expect(onStartRefine).toHaveBeenCalledTimes(1);
  });

  it('does NOT reset the countdown when the parent re-renders mid-countdown', () => {
    // This is the core regression test. The original bug: onStartRefine
    // was in the effect's dependency array, so a parent re-render that
    // gave it a new identity tore down + restarted the interval, resetting
    // the counter from 3.
    vi.useFakeTimers();
    const onStartRefine = vi.fn();

    const { rerender } = render(
      <RefinePanel
        original="fix the bug"
        refined="fix the bug"
        english="fix the bug"
        status="countdown"
        onDecision={vi.fn()}
        onStartRefine={onStartRefine}
      />,
    );

    // Advance 1 second → counter should be at 2
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('2')).toBeDefined();

    // Simulate a parent re-render with a NEW onStartRefine identity
    // (this is what ChatInput does — it passes an inline arrow).
    const onStartRefine2 = vi.fn();
    rerender(
      <RefinePanel
        original="fix the bug"
        refined="fix the bug"
        english="fix the bug"
        status="countdown"
        onDecision={vi.fn()}
        onStartRefine={onStartRefine2}
      />,
    );

    // The counter must still show 2, NOT reset back to 3.
    expect(screen.getByText('2')).toBeDefined();
    expect(screen.queryByText('3')).toBeNull();

    // Advance 1 more second → counter should be at 1 (not 2)
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('1')).toBeDefined();
    expect(screen.queryByText('3')).toBeNull();

    // Advance the remaining 1 second → onStartRefine fires (total 3s elapsed)
    act(() => vi.advanceTimersByTime(1000));
    expect(onStartRefine2).toHaveBeenCalledTimes(1);
    // The first callback should NOT have fired — the ref held the latest.
    expect(onStartRefine).not.toHaveBeenCalled();
  });

  it('"Refine now" button fires onStartRefine immediately', () => {
    vi.useFakeTimers();
    const onStartRefine = vi.fn();
    renderCountdown({ onStartRefine });

    expect(onStartRefine).not.toHaveBeenCalled();

    // Click the "Refine now" button (identified by its i18n key).
    const refineNowBtn = screen.getByText('activity:refine.countdownStartNow');
    act(() => fireEvent.click(refineNowBtn));

    expect(onStartRefine).toHaveBeenCalledTimes(1);
  });

  it('"Send as-is" button calls onDecision("original")', () => {
    const onDecision = vi.fn();
    renderCountdown({ onDecision });

    const sendAsIsBtn = screen.getByText('activity:refine.countdownSendAsIs');
    fireEvent.click(sendAsIsBtn);

    expect(onDecision).toHaveBeenCalledWith('original');
    expect(onDecision).toHaveBeenCalledTimes(1);
  });

  it('X (cancel) button calls onDecision("cancel") — does NOT submit', () => {
    const onDecision = vi.fn();
    renderCountdown({ onDecision });

    // The cancel (X) button has a title attribute from the i18n key.
    const cancelBtn = screen.getByTitle('activity:refine.cancelTitle');
    fireEvent.click(cancelBtn);

    expect(onDecision).toHaveBeenCalledWith('cancel');
  });
});

describe('RefinePanel — countdown Escape', () => {
  // The countdown is the one face whose text lives ONLY in the panel (the
  // composer was cleared on submit), and it binds no keys of its own. Escape
  // must therefore reach the same cancel path as the header's X so the
  // message goes back into the input instead of being sent or lost.

  it('Escape fires onDecision("cancel") during the countdown', () => {
    const onDecision = vi.fn();
    renderCountdown({ status: 'countdown', onDecision });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onDecision).toHaveBeenCalledWith('cancel');
    expect(onDecision).toHaveBeenCalledTimes(1);
  });

  it('Escape stops the countdown so onStartRefine never fires', () => {
    vi.useFakeTimers();
    const onStartRefine = vi.fn();
    renderCountdown({ status: 'countdown', onStartRefine });

    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(5_000));

    expect(onStartRefine).not.toHaveBeenCalled();
  });

  it('ignores an Escape another handler already consumed', () => {
    const onDecision = vi.fn();
    renderCountdown({ status: 'countdown', onDecision });

    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);

    expect(onDecision).not.toHaveBeenCalled();
  });

  it('does not bind Escape once the refine request is in flight', () => {
    // A late refine_result would re-open a panel dismissed here, so the
    // in-flight face keeps its own "cancel & send original" affordance.
    const onDecision = vi.fn();
    renderCountdown({ status: 'refining', onDecision });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onDecision).not.toHaveBeenCalled();
  });
});

describe('RefinePanel — refining state cancel button', () => {
  it('shows "Cancel & send original" and fires onDecision("original")', () => {
    const onDecision = vi.fn();
    renderCountdown({ status: 'refining', onDecision });

    const cancelBtn = screen.getByText('activity:refine.cancelRefineSendOriginal');
    fireEvent.click(cancelBtn);

    expect(onDecision).toHaveBeenCalledWith('original');
    expect(onDecision).toHaveBeenCalledTimes(1);
  });
});

describe('RefinePanel — copy-to-input icons', () => {
  const COPY_TITLE = 'activity:refine.copyToInputTitle';

  // In the 'ready' comparison state all three versions (original / refined /
  // english) render, each with its own copy icon in field order.
  function renderReadyCopy(onCopyToInput = vi.fn()) {
    const utils = renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      onCopyToInput,
    });
    return { ...utils, onCopyToInput };
  }

  it('renders a copy icon for each of the three versions in ready state', () => {
    renderReadyCopy();
    // original + refined + english = 3 copy buttons.
    expect(screen.getAllByTitle(COPY_TITLE)).toHaveLength(3);
  });

  it('copy icon on ORIGINAL calls onCopyToInput with the original text (no submit)', () => {
    const onDecision = vi.fn();
    const onCopyToInput = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      onDecision,
      onCopyToInput,
    });
    const [originalCopy] = screen.getAllByTitle(COPY_TITLE);
    fireEvent.click(originalCopy!);

    expect(onCopyToInput).toHaveBeenCalledWith('orig text');
    expect(onCopyToInput).toHaveBeenCalledTimes(1);
    // Copy must NOT submit any version.
    expect(onDecision).not.toHaveBeenCalled();
  });

  it('copy icon on REFINED calls onCopyToInput with the refined text', () => {
    const { onCopyToInput } = renderReadyCopy();
    const [, refinedCopy] = screen.getAllByTitle(COPY_TITLE);
    fireEvent.click(refinedCopy!);

    expect(onCopyToInput).toHaveBeenCalledWith('refined text');
    expect(onCopyToInput).toHaveBeenCalledTimes(1);
  });

  it('copy icon on ENGLISH calls onCopyToInput with the english text', () => {
    const { onCopyToInput } = renderReadyCopy();
    const [, , englishCopy] = screen.getAllByTitle(COPY_TITLE);
    fireEvent.click(englishCopy!);

    expect(onCopyToInput).toHaveBeenCalledWith('english text');
    expect(onCopyToInput).toHaveBeenCalledTimes(1);
  });

  it('clicking copy does NOT fire onDecision (never submits)', () => {
    const onDecision = vi.fn();
    const onCopyToInput = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'a',
      refined: 'b',
      english: 'c',
      onDecision,
      onCopyToInput,
    });

    for (const btn of screen.getAllByTitle(COPY_TITLE)) {
      fireEvent.click(btn);
    }
    expect(onDecision).not.toHaveBeenCalled();
    expect(onCopyToInput).toHaveBeenCalledTimes(3);
  });

  it('omits the copy icons entirely when onCopyToInput is not provided', () => {
    renderCountdown({
      status: 'ready',
      original: 'a',
      refined: 'b',
      english: 'c',
      withCopyToInput: false,
    });
    expect(screen.queryAllByTitle(COPY_TITLE)).toHaveLength(0);
  });
});

describe('RefinePanel — default language submission', () => {
  it('sends the default language version on Enter', () => {
    localPrefsState.enhanceLanguage = 'english';
    const onDecision = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      onDecision,
    });

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision).toHaveBeenCalledWith('english');
  });

  it('sends the default language version from the primary button', () => {
    localPrefsState.enhanceLanguage = 'english';
    const onDecision = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      onDecision,
    });

    fireEvent.click(screen.getByText('activity:refine.useRefined'));

    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision).toHaveBeenCalledWith('english');
  });

  it('sends the default language version when auto-send expires', () => {
    vi.useFakeTimers();
    localPrefsState.enhanceLanguage = 'english';
    const onDecision = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      autoSendDelayMs: 1000,
      onDecision,
    });

    act(() => vi.advanceTimersByTime(1000));

    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision).toHaveBeenCalledWith('english');
  });

  it('keeps the original-language refinement as the default when that preference is selected', () => {
    const onDecision = vi.fn();
    renderCountdown({
      status: 'ready',
      original: 'orig text',
      refined: 'refined text',
      english: 'english text',
      onDecision,
    });

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision).toHaveBeenCalledWith('refined');
  });
});

// NOTE: The "restore original on plain cancel" policy (ChatInput's
// onDecision('cancel') handler) is covered against the REAL exported
// `resolveCancelInput` helper and real React input state in
// chat-input-refine-wiring.test.tsx — not with a local mirror here, so the
// assertions can't drift away from production.
