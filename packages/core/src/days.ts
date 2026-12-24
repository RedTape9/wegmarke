/** Ein Tag im Leben des Nutzers, als YYYY-MM-DD. */
export type Day = string;
const MS = 86_400_000;
const toMs = (d: Day) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: Day, n: number): Day => new Date(toMs(d) + n * MS).toISOString().slice(0, 10);
export const diffDays = (from: Day, to: Day): number => Math.round((toMs(to) - toMs(from)) / MS);
/** Montag = 0 */
export const weekday = (d: Day): number => (new Date(toMs(d)).getUTCDay() + 6) % 7;
export const weekStart = (d: Day): Day => addDays(d, -weekday(d));

export function dayInZone(at: Date, zone: string): Day {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}
