import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';
import { diffDays, type Day } from './days.ts';

export interface AttemptFact {
  day: Day;
  at: string;
  /** null = noch nicht bewertet */
  correct: boolean | null;
  /** 0 = ohne Hilfe, 1 = Hinweis, 2 = Teilschritt, 3 = Lösung gesehen */
  helpLevel: number;
  /** 1 = unsicher, 2 = ziemlich sicher, 3 = sicher */
  confidence: number;
  disputed: boolean;
}
export type Status = 'neu' | 'angefangen' | 'gekonnt' | 'auffrischen';
export const MASTERY_GAP_DAYS = 3;

/** Einzige Stelle, an der "gekonnt" entsteht: nur aus gespeicherten Antworten. */
export function itemMastery(attempts: AttemptFact[]): { status: Status; masteredOn: Day | null } {
  let first: Day | null = null, mastered = false, masteredOn: Day | null = null;
  const counted = attempts.filter(x => x.correct !== null && !x.disputed).sort((x, y) => x.at.localeCompare(y.at));
  for (const x of counted) {
    if (!x.correct) { first = null; mastered = false; continue; }
    if (x.helpLevel > 0) continue;
    if (first === null) first = x.day;
    else if (diffDays(first, x.day) >= MASTERY_GAP_DAYS) { mastered = true; masteredOn ??= x.day; }
  }
  const status: Status = mastered ? 'gekonnt' : masteredOn ? 'auffrischen' : attempts.length ? 'angefangen' : 'neu';
  return { status, masteredOn };
}

export function conceptStatus(items: Status[]): Status {
  if (!items.length || items.every(s => s === 'neu')) return 'neu';
  if (items.includes('auffrischen')) return 'auffrischen';
  return items.every(s => s === 'gekonnt') ? 'gekonnt' : 'angefangen';
}

const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: false, enable_short_term: false });
export interface ReviewState { due: Day; card: Card }

/** Plant die nächste Wiederholung. Unbewertete und angefochtene Antworten ändern nichts. */
export function bookAttempt(state: ReviewState | null, x: AttemptFact): ReviewState | null {
  if (x.correct === null || x.disputed) return state;
  const now = new Date(`${x.day}T12:00:00Z`);
  const rating = !x.correct ? Rating.Again : x.helpLevel > 0 || x.confidence === 1 ? Rating.Hard : Rating.Good;
  const card = scheduler.next(state?.card ?? createEmptyCard(now), now, rating).card;
  return { due: new Date(card.due).toISOString().slice(0, 10), card };
}
/** Nächster Termin. Wer eine Einstufungsfrage noch nicht wusste, sieht sie erst nach der Lektion wieder. */
export function nextDue(attempts: AttemptFact[], o: { placement: boolean; lessonDone: boolean }): Day | null {
  if (o.placement && !o.lessonDone && !attempts.some(a => a.correct && a.helpLevel === 0 && !a.disputed)) return null;
  return replay(attempts)?.due ?? null;
}
export const replay = (attempts: AttemptFact[]): ReviewState | null =>
  [...attempts].sort((x, y) => x.at.localeCompare(y.at)).reduce<ReviewState | null>(bookAttempt, null);
