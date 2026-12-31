import { langLocale, moshlyLang } from '@emptytown/moshly-lang';
import type { AuditEntry } from './db';
import { PT } from './pt';

/**
 * The language of the interface, chosen in Moshly and read once, as MerchPad opens. Texts are written in English
 * where they are used, as t('Move {name}', { name }), and their Portuguese is in lib/pt.ts under the same English.
 * Both languages are in the main bundle, so the offline copy (public/sw.js) always has them.
 * What the user wrote is never translated.
 */
export const lang = moshlyLang();
export const locale = langLocale(lang);
const texts: Record<string, string> = lang === 'pt' ? PT : {};
document.documentElement.lang = locale;

type Values = Record<string, string | number | undefined | null>;

export const t = (english: string, values: Values = {}): string =>
  (texts[english] ?? english).replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name] ?? '') : whole));

export const timeText = (when: string | Date): string =>
  new Date(when).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

type DateParts = Pick<Intl.DateTimeFormatOptions, 'weekday' | 'day' | 'month' | 'year' | 'timeZone'>;

/** "Fri 26 Feb", or "sex 26 fev": the browser's own Portuguese would write the month as a number. */
export function dateText(when: string | Date, parts: DateParts): string {
  const date = new Date(when);
  if (lang === 'en' || Number.isNaN(date.getTime())) return date.toLocaleDateString('en-GB', parts);
  const { timeZone, ...wanted } = parts;
  return (Object.keys({ weekday: 0, day: 0, month: 0, year: 0 }) as Array<keyof typeof wanted>)
    .filter((part) => wanted[part])
    .map((part) => date.toLocaleDateString('pt-PT', { [part]: wanted[part], timeZone }).replace(/\.$/, '').replace('-feira', ''))
    .join(wanted.month === 'long' ? ' de ' : ' ');
}

// ── What is saved in the activity log ──────────────────────────────────────
// It is kept in English, so that phones in either language can read it, and translated when shown.

/** Why the stock changed, as saved. */
const REASONS: Record<string, string> = {
  damaged: 'damaged', theft: 'stolen', counting_error: 'miscounted', restock: 'restock', other: 'other',
};
/** The notes MerchPad writes by itself. Any other note is the user's. */
const OWN_NOTES = ['Recount', 'Refill', 'Restock during sale'];

export function savedReason(reason: string): string {
  return reason in REASONS ? t(REASONS[reason]) : OWN_NOTES.includes(reason) ? t(reason) : reason;
}

const SAVED = [
  'Sale session started by {name} at {stand}', 'Sale session started by {name}', 'Sale session started',
  'OneOff Sale started by {name}', 'OneOff Sale started',
  'Sale session ended by {name}', 'Sale session ended',
  'Sale confirmed: {n} items · {total} by {name}', 'Sale confirmed: {n} items · {total}',
  'Sale confirmed: {n} items by {name}', 'Sale confirmed: {n} items',
  'Sale undone: {n} items · {total} by {name}', 'Sale undone: {n} items · {total}',
  'Sale restored (redo): {n} items · {total}',
  'Discount applied: {total} shortfall — {why}', 'Discount applied: {total} shortfall',
  'Seller debt: {total} owed by {name} — {why}', 'Seller debt: {total} owed by {name}',
  'Stock adjusted ({place}): {what} ({reason}) — {note}', 'Stock adjusted ({place}): {what} ({reason})',
  'Stock transfer: {what} — WH→Road +{n} | Note: {note}', 'Stock transfer: {what} — WH→Road +{n}',
  'Stock transfer: {what} — Road→WH +{n} | Note: {note}', 'Stock transfer: {what} — Road→WH +{n}',
].map((english) => ({
  english,
  pattern: new RegExp(`^${english.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(n|place|reason)\}/g, '(?<$1>\\w+)').replace(/\{(\w+)\}/g, '(?<$1>.+?)')}$`),
}));

export function savedText(description: AuditEntry['description']): string {
  if (lang === 'en') return description;
  for (const { english, pattern } of SAVED) {
    const found = pattern.exec(description)?.groups;
    if (!found) continue;
    return t(found.n === '1' ? english.replace('{n} items', '1 item') : english, {
      ...found,
      ...(found.place && { place: t(found.place === 'warehouse' ? 'warehouse' : 'road') }),
      ...(found.reason && { reason: savedReason(found.reason) }),
      ...(found.note && { note: savedReason(found.note) }),
    });
  }
  return description;
}

/** Whoever did it: 'Unknown' is what is saved when nobody set a name. */
export const actorText = (name: string): string => (name === 'Unknown' ? t('Unknown') : name);
