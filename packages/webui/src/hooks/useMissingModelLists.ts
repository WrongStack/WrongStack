import { useEffect, useEffectEvent } from 'react';

/** Request once per saved-provider batch, not once per arriving model list. */
export function useMissingModelLists(
  active: boolean,
  saved: readonly { id: string }[],
  loaded: Record<string, unknown>,
  request: (id: string) => void,
) {
  const requestMissing = useEffectEvent((id: string) => {
    if (!Object.hasOwn(loaded, id)) request(id);
  });
  useEffect(() => {
    if (!active) return;
    for (const id of new Set(saved.map((profile) => profile.id))) requestMissing(id);
  }, [active, saved]);
}
