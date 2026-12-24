/**
 * Alle sichtbaren Texte laufen durch T(). Der deutsche Text ist zugleich der Schlüssel.
 * Eine weitere Sprache ist ein weiterer Eintrag in `languages`.
 */
const languages: Record<string, Record<string, string>> = { de: {} };
export const language = 'de';
export const T = (text: string, vars: Record<string, string | number> = {}): string =>
  (languages[language]?.[text] ?? text).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
export const dateText = (day: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat(language, { ...o, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
export const questions = (n: number) => n === 1 ? T('1 Frage') : T('{n} Fragen', { n });
export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
