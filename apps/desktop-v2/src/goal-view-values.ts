export const label = (value: unknown, fallback = '—') =>
  typeof value === 'string' && value ? value : fallback;
export const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
export const reportedCount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : '—';
/** An engine value without a catalog label, readable as one ("not_run" → "Not run"). */
export const statusText = (value: unknown) => {
  const text = label(value).replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export type RequestKind =
  | 'refresh'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'addTask'
  | 'statusChange'
  | 'retry'
  | 'assignment'
  | 'moveTask';
