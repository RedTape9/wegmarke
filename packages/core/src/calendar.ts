import { addDays, diffDays, weekStart, type Day } from './days.ts';

export type Mark = 'gelernt' | 'mini' | 'gekonnt' | 'zurueck';
export type UnitKind = 'full' | 'mini';
export interface Unit { day: Day; kind: UnitKind }
/** Ab so vielen Tagen Abstand gilt eine Einheit als Rückkehr. */
export const RETURN_GAP_DAYS = 4;

export function unitKind(answered: number, lessonDone: boolean): UnitKind | null {
  if (answered < 3) return null;
  return lessonDone || answered >= 8 ? 'full' : 'mini';
}

export const isReturn = (previous: Day | null, day: Day) => previous !== null && diffDays(previous, day) >= RETURN_GAP_DAYS;

export function buildMonth(month: string, units: Unit[], masteredDays: Day[]): { day: Day; marks: Mark[] }[] {
  const byDay = new Map<Day, UnitKind>();
  for (const u of units) if (byDay.get(u.day) !== 'full') byDay.set(u.day, u.kind);
  const days = [...byDay.keys()].sort(), mastered = new Set(masteredDays), out: { day: Day; marks: Mark[] }[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) {
    const marks: Mark[] = [], kind = byDay.get(d);
    if (kind) marks.push(kind === 'full' ? 'gelernt' : 'mini');
    if (mastered.has(d)) marks.push('gekonnt');
    if (kind && isReturn(days[days.indexOf(d) - 1] ?? null, d)) marks.push('zurueck');
    out.push({ day: d, marks });
  }
  return out;
}

export function weekProgress(units: Unit[], today: Day, target: number) {
  const from = weekStart(today), to = addDays(from, 6);
  const done = new Set(units.filter(u => u.day >= from && u.day <= to).map(u => u.day)).size;
  return { done, target, reached: done >= target };
}
