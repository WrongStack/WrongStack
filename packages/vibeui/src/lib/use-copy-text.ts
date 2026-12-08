'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export function useCopyText(identity: string) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    generation.current++;
    setStatus('idle');
    return () => {
      generation.current++;
      clearTimeout(timer.current);
    };
  }, [identity]);
  const copy = useCallback(async (value: string, fallback?: () => boolean) => {
    const owner = ++generation.current;
    clearTimeout(timer.current);
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      if (owner !== generation.current) return;
      try {
        copied = fallback?.() === true;
      } catch {
        // The user can still copy the selected text manually.
      }
    }
    if (owner !== generation.current) return;
    setStatus(copied ? 'copied' : 'error');
    timer.current = setTimeout(() => {
      if (owner === generation.current) setStatus('idle');
    }, 4000);
  }, []);
  return { status, copy };
}
