/** Pause safety polls offscreen; refresh once on return instead of replaying ticks. */
export function visiblePoll(refresh: () => void, period: number): () => void {
  let timer: number | undefined;
  const sync = () => {
    window.clearInterval(timer);
    if (document.visibilityState === 'hidden') return;
    timer = window.setInterval(refresh, period);
    refresh();
  };
  // Initial loads are owned by the caller.
  if (document.visibilityState !== 'hidden') timer = window.setInterval(refresh, period);
  document.addEventListener('visibilitychange', sync);
  return () => {
    document.removeEventListener('visibilitychange', sync);
    window.clearInterval(timer);
  };
}
