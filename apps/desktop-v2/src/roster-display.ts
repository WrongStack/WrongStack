import { displayLocale } from './display-dates';
export const string = (value: unknown) => (typeof value === 'string' ? value : '');
/** A count for a pluralized phrase: i18next picks `_one` only for a number, never for text. */
export const plural = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
export const date = (value: unknown) => {
  const parsed = new Date(typeof value === 'number' ? value : String(value));
  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleString(displayLocale(), { dateStyle: 'medium', timeStyle: 'short' });
};
