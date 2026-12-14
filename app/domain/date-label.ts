/**
 * Formats record timestamps for people. Always UTC with a fixed locale, so
 * the server-rendered HTML and the hydrated client render the same text.
 */
export class DateLabel {
  static readonly #format = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

  /** "Dec 13, 2026" for an RFC 3339 timestamp; the input itself when it is not a date. */
  static of(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : DateLabel.#format.format(date);
  }
}
