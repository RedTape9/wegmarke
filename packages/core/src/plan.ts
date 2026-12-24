import { addDays, weekday, type Day } from './days.ts';

export interface PlanDay { day: Day; learning: boolean; reviews: number; conceptId: string | null }
interface PlanInput { today: Day; weekdays: number[]; maxReviews: number; dueDays: Day[]; openConcepts: string[]; doneToday: boolean }

/** Wird immer neu aus dem Ist-Stand berechnet. Dadurch gibt es keine Rückstände, nur einen neuen Plan. */
export function buildWeekPlan({ today, weekdays, maxReviews, dueDays, openConcepts, doneToday }: PlanInput): PlanDay[] {
  const open = [...openConcepts], out: PlanDay[] = [];
  let handled = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    const learning = (!weekdays.length || weekdays.includes(weekday(day))) && !(i === 0 && doneToday);
    if (!learning) { out.push({ day, learning, reviews: 0, conceptId: null }); continue; }
    const waiting = dueDays.filter(d => d <= day).length - handled;
    const reviews = Math.max(0, Math.min(maxReviews, waiting));
    handled += reviews;
    out.push({ day, learning, reviews, conceptId: waiting >= maxReviews ? null : open.shift() ?? null });
  }
  return out;
}

/** Älteste zuerst, Themen gemischt, höchstens `limit`. */
export function buildSession<T extends { conceptId: string; due: Day | null }>(items: T[], today: Day, limit: number): T[] {
  const due = items.filter(i => i.due !== null && i.due <= today).sort((x, y) => x.due!.localeCompare(y.due!)).slice(0, limit);
  const lanes = new Map<string, T[]>();
  for (const i of due) lanes.set(i.conceptId, [...(lanes.get(i.conceptId) ?? []), i]);
  const out: T[] = [];
  while (out.length < due.length) for (const lane of lanes.values()) { const next = lane.shift(); if (next) out.push(next); }
  return out;
}

export const visibleToMentor = <T extends { private: boolean }>(entries: T[]): T[] => entries.filter(e => !e.private);
