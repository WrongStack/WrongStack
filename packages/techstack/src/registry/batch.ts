/** Bound outstanding promises in addition to the registry per-host semaphore. */
export async function forRegistryBatch(
  names: readonly string[],
  lookup: (name: string) => Promise<void>,
): Promise<void> {
  const unique = [...new Set(names)];
  const limit = 12;
  for (let offset = 0; offset < unique.length; offset += limit)
    await Promise.all(unique.slice(offset, offset + limit).map(lookup));
}
