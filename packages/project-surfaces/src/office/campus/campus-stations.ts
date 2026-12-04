/** Project panels reached from the campus toolbar. */
export const CAMPUS_STATION_IDS = [
  'files',
  'kanban',
  'memory',
  'github',
  'tools',
  'providers',
] as const;
export type CampusStation = (typeof CAMPUS_STATION_IDS)[number];

export type CampusDestination = CampusStation | 'mailbox';

/** Host-native navigation keeps edits and authorization on the owning surface. */
export interface CampusNavigation {
  openWorkspace(destination: CampusDestination): void;
  openFile(path: string, line?: number, endLine?: number): void;
}
