/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Receiver = (sessionId: string, text: string, images: unknown[]) => void;
const delivery = vi.hoisted(() => ({ receiver: null as Receiver | null }));
vi.mock('@/lib/message-delivery', () => ({
  onTextReturned: (receiver: Receiver) => {
    delivery.receiver = receiver;
    return () => undefined;
  },
}));

import type { ImageAttachment } from '../../src/components/ChatInput/image-attachments';
import { sessionDraftMap, useSessionDraft } from '../../src/components/ChatInput/session-draft';
import { useUIStore } from '../../src/stores';

const image = (id: string): ImageAttachment => ({
  id,
  dataUrl: 'data:image/png;base64,aGk=',
  mediaType: 'image/png',
  bytes: 2,
});

function useComposer(sessionId: string | null) {
  const [input, setInput] = useState('typed since');
  const [images, setImages] = useState<ImageAttachment[]>([image('new')]);
  const ref = <T,>(current: T) => ({ current });
  useSessionDraft({
    sessionId,
    input,
    setInput,
    pendingImages: images,
    setPendingImages: (next) => {
      setImages(next);
      useUIStore.getState().setDraftImages(next);
    },
    clearPendingImages: () => setImages([]),
    fileRefs: [],
    clearRefs: () => undefined,
    setHistoryIdx: () => undefined,
    stickyDraftRef: ref(null),
    setAtMention: () => undefined,
    setPasteHint: () => undefined,
    stopSpeech: () => undefined,
    topicCheckAbortRef: ref(null),
    topicCheckBusyRef: ref(false),
    setTopicCheckBusy: () => undefined,
    refineBackstopTimerRef: ref(null),
    textareaRef: ref(null),
  });
  return { input, images: images.map((i) => i.id) };
}

describe('a composer whose conversation is not there yet', () => {
  it('keeps what was typed and attached when the conversation arrives', () => {
    sessionDraftMap.clear();
    const { result, rerender } = renderHook(({ id }) => useComposer(id), {
      initialProps: { id: null as string | null },
    });
    // The store switches to the draft of the new conversation, which is empty.
    act(() => useUIStore.setState({ draftInput: '', draftImages: [] }));
    rerender({ id: 's1' });
    expect(result.current).toEqual({ input: 'typed since', images: ['new'] });
    rerender({ id: 's2' });
    expect(result.current).toEqual({ input: '', images: [] });
    rerender({ id: 's1' });
    expect(result.current).toEqual({ input: 'typed since', images: ['new'] });
  });
});

describe('a message that comes back to the composer', () => {
  beforeEach(() => {
    sessionDraftMap.clear();
    useUIStore.getState().setDraftImages([image('new')]);
  });

  it('is added after the text and images that are there now', () => {
    const { result } = renderHook(() => useComposer('s1'));
    act(() => delivery.receiver?.('s1', 'lost', [image('lost')]));
    expect(result.current).toEqual({ input: 'typed since\n\nlost', images: ['new', 'lost'] });
  });

  it('waits in the draft of its own tab', () => {
    const { result } = renderHook(() => useComposer('s1'));
    act(() => delivery.receiver?.('s2', 'lost', [image('lost')]));
    expect(result.current).toEqual({ input: 'typed since', images: ['new'] });
    expect(sessionDraftMap.get('s2')).toMatchObject({ input: 'lost', images: [{ id: 'lost' }] });
  });
});
