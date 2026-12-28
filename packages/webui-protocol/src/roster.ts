/** Additive fields: older engines may not report placement or requirements. */
export interface RosterMetadata {
  placement?: 'essential' | 'specialist' | 'redesigned' | 'system' | 'custom';
  dispatchMode?: 'automatic' | 'explicit' | 'system';
  requiredSkills?: readonly string[];
}

export const rosterGroups = ['permanent', 'specialists', 'custom', 'system', 'unknown'] as const;
export function rosterGroup(placement: unknown) {
  switch (placement) {
    case 'essential':
      return 'permanent';
    case 'specialist':
    case 'redesigned':
      return 'specialists';
    case 'custom':
      return 'custom';
    case 'system':
      return 'system';
    default:
      return 'unknown';
  }
}

export function rosterRequirements(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string' && name.length > 0)
    : [];
}
