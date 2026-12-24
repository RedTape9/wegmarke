import { buildWeekPlan, conceptStatus, dayInZone, gradeLocally, itemMastery, nextDue, unitsFrom, type AttemptFact, type Day } from '@wegmarke/core';
import type { Op, Snapshot } from '../../server/src/data.ts';

export type State = Snapshot & { usage: { usd: number; estimated: boolean }; features: { notebook: boolean; pushKey: string | null } };
export type { Op };

const facts = (s: State, itemId: string): AttemptFact[] => s.attempts.filter(a => a.itemId === itemId);
const mark = (s: State, itemId: string, dueNow?: Day): State => ({
  ...s, items: s.items.map(i => {
    if (i.id !== itemId) return i;
    const f = facts(s, itemId);
    return { ...i, ...itemMastery(f), due: dueNow ?? nextDue(f, { placement: i.placement, lessonDone: s.lessons.some(l => l.conceptId === i.conceptId && !!l.doneOn) }) ?? i.due };
  }),
});

/** Wendet eine noch nicht übertragene Änderung auf die lokale Kopie an. Der Server entscheidet beim Abgleich endgültig. */
export function applyLocal(s: State, o: Op): State {
  switch (o.type) {
    case 'attempt': {
      const item = s.items.find(i => i.id === o.itemId);
      if (!item || s.attempts.some(a => a.id === o.id)) return s;
      const { type: _t, op: _o, ...rest } = o;
      return mark({ ...s, attempts: [...s.attempts, { ...rest, correct: gradeLocally(item, o.response), disputed: false, feedback: '' }] }, o.itemId);
    }
    case 'dispute': {
      const a = s.attempts.find(x => x.id === o.attemptId);
      return a ? mark({ ...s, attempts: s.attempts.map(x => x.id === a.id ? { ...x, disputed: true } : x) }, a.itemId, o.day) : s;
    }
    case 'lesson.done': {
      const l = s.lessons.find(x => x.id === o.lessonId);
      return l ? { ...s, lessons: s.lessons.map(x => x.id === l.id ? { ...x, doneOn: x.doneOn ?? o.day } : x), items: s.items.map(i => i.conceptId === l.conceptId && !i.due ? { ...i, due: o.day } : i) } : s;
    }
    case 'placement.done': {
      const right = (id: string) => s.attempts.some(a => a.itemId === id && a.correct && !a.helpLevel && !a.disputed);
      return { ...s, goals: s.goals.map(g => g.id === o.goalId ? { ...g, placementDone: true } : g), concepts: s.concepts.map(c => {
        const p = s.items.filter(i => i.conceptId === c.id && i.placement);
        return c.goalId === o.goalId && p.length && p.every(i => right(i.id)) ? { ...c, known: true } : c;
      }) };
    }
    case 'diary.put': {
      const old = s.diary.find(d => d.id === o.id);
      const entry = { id: o.id, goalId: o.goalId, day: o.day, text: o.text, private: o.private, dictated: o.dictated, version: o.base + 1, conflictOf: old?.conflictOf ?? null };
      return { ...s, diary: old ? s.diary.map(d => d.id === o.id ? entry : d) : [entry, ...s.diary].sort((a, b) => b.day.localeCompare(a.day)), comments: o.private ? s.comments.filter(c => c.entryId !== o.id || c.author === 'user') : s.comments };
    }
    case 'diary.delete': return { ...s, diary: s.diary.filter(d => d.id !== o.id), comments: s.comments.filter(c => c.entryId !== o.id) };
    case 'comment.add': return s.comments.some(c => c.id === o.id) ? s : { ...s, comments: [...s.comments, { id: o.id, entryId: o.entryId, author: 'user', audience: 'user', text: o.text, storyId: null }] };
    case 'comment.edit': return { ...s, comments: s.comments.map(c => c.id === o.id ? { ...c, text: o.text } : c) };
    case 'comment.delete': return { ...s, comments: s.comments.filter(c => c.id !== o.id) };
    case 'story.seen': return { ...s, seenStories: [...s.seenStories.filter(x => x.id !== o.storyId), { id: o.storyId, day: o.day }] };
    case 'settings': return { ...s, user: { ...s.user, settings: { ...s.user.settings, ...o.patch } } };
    case 'goal.patch': return { ...s, goals: s.goals.map(g => g.id === o.id ? { ...g, ...o.patch } as typeof g : g) };
  }
}

/** Rechnet alles Abgeleitete neu, damit Kalender und Plan auch ohne Netz und nach Mitternacht stimmen. */
export function derive(s: State, now = new Date()): State {
  const today = dayInZone(now, s.user.settings.zone);
  const units = unitsFrom(s.attempts, new Set(s.lessons.map(l => l.doneOn)), new Set(s.items.filter(i => i.placement).map(i => i.id)));
  const concepts = s.concepts.map(c => ({ ...c, status: conceptStatus(s.items.filter(i => i.conceptId === c.id).map(i => i.status)) }));
  return { ...s, today, units, concepts, goals: s.goals.map(g => {
    const mine = concepts.filter(c => c.goalId === g.id), ids = new Set(mine.map(c => c.id));
    return { ...g, plan: buildWeekPlan({ today, weekdays: g.weekdays, maxReviews: s.user.settings.maxReviews, doneToday: units.some(u => u.day === today),
      dueDays: s.items.filter(i => ids.has(i.conceptId) && i.due).map(i => i.due!), openConcepts: mine.filter(c => !c.known && !s.lessons.find(l => l.conceptId === c.id)?.doneOn).map(c => c.id) }) };
  }) };
}
export const project = (base: State, ops: Op[], now?: Date) => derive(ops.reduce(applyLocal, base), now);

/** Kennzahlen für echtes Lernen: nur Antworten ohne Hilfe nach mindestens einem Tag Abstand. */
export function learningStats(s: State, itemIds: Set<string>) {
  const seen = new Map<string, Day>(), late: State['attempts'] = [];
  for (const a of [...s.attempts].sort((x, y) => x.at.localeCompare(y.at))) {
    if (!itemIds.has(a.itemId) || a.correct === null || a.disputed) continue;
    const before = seen.get(a.itemId);
    if (before && before < a.day && a.helpLevel === 0) late.push(a);
    seen.set(a.itemId, a.day);
  }
  const rate = (l: State['attempts']) => l.length ? Math.round(100 * l.filter(a => a.correct).length / l.length) : null;
  return { late: late.length, lateRate: rate(late), byConfidence: [1, 2, 3].map(c => { const l = late.filter(a => a.confidence === c); return { confidence: c, n: l.length, rate: rate(l) }; }) };
}
