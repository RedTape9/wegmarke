import {
  buildWeekPlan, conceptStatus, dayInZone, diffDays, gradeLocally, itemMastery, nextDue, unitsFrom,
  type AttemptFact, type Day, type ItemKind, type Tone, type Unit,
} from '@wegmarke/core';
import { z } from 'zod';
import type { Db, Row } from './db.ts';
import { notFound, UserError } from './errors.ts';

const settingsFields = {
  name: z.string().trim().max(60), tone: z.enum(['ruhig', 'locker', 'fordernd']) satisfies z.ZodType<Tone>, zone: z.string().max(60),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), reminderDevice: z.string().max(80).nullable(), reminderKind: z.enum(['android', 'web']).nullable(),
  mentorReadsDiary: z.boolean(), maxReviews: z.number().int().min(3).max(50),
};
const settingsPatch = z.object(settingsFields).partial(); // ohne Standardwerte, sonst setzt jede Änderung alles andere zurück
const defaults = { name: '', tone: 'locker', zone: 'Europe/Berlin', reminderTime: '18:00', reminderDevice: null, reminderKind: null, mentorReadsDiary: true, maxReviews: 15 } as const;
export const settingsSchema = z.object(settingsFields);
export type Settings = z.infer<typeof settingsSchema>;
export const settingsOf = (raw: unknown): Settings => settingsSchema.parse({ ...defaults, ...JSON.parse(JSON.stringify(raw ?? {})) });

const uuid = z.uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d));
const at = z.iso.datetime();
export const goalFields = {
  title: z.string().trim().min(2).max(120), why: z.string().trim().max(500), deadline: day.nullable(), minutes: z.number().int().min(3).max(240),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7), weeklyTarget: z.number().int().min(1).max(7), obstacle: z.string().trim().max(300), ifThen: z.string().trim().max(300),
};
export const opSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('attempt'), op: uuid, id: uuid, itemId: uuid, at, day, response: z.string().max(8000), helpLevel: z.number().int().min(0).max(3), confidence: z.number().int().min(1).max(3) }),
  z.object({ type: z.literal('dispute'), op: uuid, attemptId: uuid, day }),
  z.object({ type: z.literal('lesson.done'), op: uuid, lessonId: uuid, day }),
  z.object({ type: z.literal('placement.done'), op: uuid, goalId: uuid }),
  z.object({ type: z.literal('diary.put'), op: uuid, id: uuid, base: z.number().int().min(0), day, text: z.string().trim().min(1).max(20000), private: z.boolean(), dictated: z.boolean(), goalId: uuid.nullable() }),
  z.object({ type: z.literal('diary.delete'), op: uuid, id: uuid }),
  z.object({ type: z.literal('comment.add'), op: uuid, id: uuid, entryId: uuid, text: z.string().trim().min(1).max(4000) }),
  z.object({ type: z.literal('comment.edit'), op: uuid, id: uuid, text: z.string().trim().min(1).max(4000) }),
  z.object({ type: z.literal('comment.delete'), op: uuid, id: uuid }),
  z.object({ type: z.literal('story.seen'), op: uuid, storyId: z.string().max(40), day }),
  z.object({ type: z.literal('settings'), op: uuid, patch: settingsPatch }),
  z.object({ type: z.literal('goal.patch'), op: uuid, id: uuid, patch: z.object({ ...goalFields, archived: z.boolean() }).partial() }),
]);
export type Op = z.infer<typeof opSchema>;

const fact = (r: Row): AttemptFact => ({ day: r.day, at: r.at, correct: r.correct, helpLevel: r.help_level, confidence: r.confidence, disputed: r.disputed });

export async function reschedule(db: Db, userId: string, itemId: string, retryOn?: Day) {
  const rows = await db.q('SELECT * FROM attempts WHERE user_id=$1 AND item_id=$2', [userId, itemId]);
  const [i] = await db.q('SELECT i.placement, i.due, EXISTS (SELECT 1 FROM lessons l WHERE l.concept_id=i.concept_id AND l.done_on IS NOT NULL) AS lesson FROM items i WHERE i.user_id=$1 AND i.id=$2', [userId, itemId]);
  await db.q('UPDATE items SET due=$3 WHERE user_id=$1 AND id=$2', [userId, itemId, retryOn ?? nextDue(rows.map(fact), { placement: i!.placement, lessonDone: i!.lesson }) ?? i!.due]);
}

/** Verarbeitet eine Änderung genau einmal, auch wenn das Gerät sie mehrfach schickt. */
export async function applyOp(db: Db, userId: string, o: Op): Promise<void> {
  await db.tx(async t => {
    if (!(await t.q('INSERT INTO ops VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING op_id', [userId, o.op])).length) return;
    const own = async (table: 'items' | 'lessons' | 'goals' | 'diary' | 'attempts', id: string) => {
      const [r] = await t.q(`SELECT * FROM ${table} WHERE id=$1 AND user_id=$2`, [id, userId]);
      if (!r) throw notFound();
      return r;
    };
    switch (o.type) {
      case 'attempt': {
        const item = await own('items', o.itemId);
        if (Math.abs(diffDays(o.at.slice(0, 10), o.day)) > 1 || Date.parse(o.at) > Date.now() + 36 * 3600_000) throw new UserError(400, 'datum', 'Datum oder Uhrzeit des Geräts stimmt nicht.');
        const correct = gradeLocally({ kind: item.kind as ItemKind, answer: item.answer }, o.response);
        await t.q('INSERT INTO attempts (id,user_id,item_id,at,day,response,correct,help_level,confidence,feedback) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING',
          [o.id, userId, o.itemId, new Date(o.at).toISOString(), o.day, o.response, correct, o.helpLevel, o.confidence, '']);
        await reschedule(t, userId, o.itemId);
        break;
      }
      case 'dispute': {
        const a = await own('attempts', o.attemptId);
        await t.q('UPDATE attempts SET disputed=true WHERE id=$1 AND user_id=$2', [o.attemptId, userId]);
        await reschedule(t, userId, a.item_id, o.day);
        break;
      }
      case 'lesson.done': {
        const l = await own('lessons', o.lessonId);
        await t.q('UPDATE lessons SET done_on=coalesce(done_on,$3) WHERE id=$1 AND user_id=$2', [o.lessonId, userId, o.day]);
        await t.q('UPDATE items SET due=coalesce(due,$3) WHERE concept_id=$1 AND user_id=$2', [l.concept_id, userId, o.day]);
        break;
      }
      case 'placement.done': {
        await own('goals', o.goalId);
        await t.q('UPDATE goals SET placement_done=true WHERE id=$1 AND user_id=$2', [o.goalId, userId]);
        await markKnown(t, userId, o.goalId);
        break;
      }
      case 'diary.put': {
        const [e] = await t.q('SELECT * FROM diary WHERE id=$1', [o.id]);
        if (e && e.user_id !== userId) throw notFound();
        if (o.goalId) await own('goals', o.goalId);
        const values = [userId, o.goalId, o.day, o.text, o.private, o.dictated];
        if (!e) await t.q('INSERT INTO diary (id,user_id,goal_id,day,text,private,dictated) VALUES ($7,$1,$2,$3,$4,$5,$6)', [...values, o.id]);
        else if (e.version !== o.base && e.text !== o.text) {
          // Zwei Geräte haben denselben Eintrag geändert: beide Fassungen bleiben. Privat gewinnt.
          const secret = o.private || e.private;
          await t.q('INSERT INTO diary (id,user_id,goal_id,day,text,private,dictated,conflict_of) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7)', [userId, o.goalId, o.day, o.text, secret, o.dictated, o.id]);
          if (secret && !e.private) await t.q('UPDATE diary SET private=true, version=version+1 WHERE id=$1 AND user_id=$2', [o.id, userId]);
        } else await t.q('UPDATE diary SET goal_id=$2, day=$3, text=$4, private=$5, dictated=$6, version=version+1, updated_at=now() WHERE id=$7 AND user_id=$1', [...values, o.id]);
        // Wird ein Eintrag privat, verschwindet auch, was der Mentor daraus gemacht hat.
        await t.q(`DELETE FROM comments c USING diary d WHERE c.entry_id=d.id AND d.id=$1 AND d.user_id=$2 AND d.private AND c.author='mentor'`, [o.id, userId]);
        break;
      }
      case 'diary.delete': await t.q('DELETE FROM diary WHERE id=$1 AND user_id=$2', [o.id, userId]); break;
      case 'comment.add': {
        await own('diary', o.entryId);
        await t.q(`INSERT INTO comments (id,user_id,entry_id,author,audience,text) VALUES ($1,$2,$3,'user','user',$4) ON CONFLICT DO NOTHING`, [o.id, userId, o.entryId, o.text]);
        break;
      }
      case 'comment.edit': await t.q(`UPDATE comments SET text=$3 WHERE id=$1 AND user_id=$2 AND (author='user' OR audience='self')`, [o.id, userId, o.text]); break;
      case 'comment.delete': await t.q('DELETE FROM comments WHERE id=$1 AND user_id=$2', [o.id, userId]); break;
      case 'story.seen': await t.q('INSERT INTO seen_stories VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [userId, o.storyId, o.day]); break;
      case 'settings': {
        const [u] = await t.q('SELECT settings FROM users WHERE id=$1', [userId]);
        await t.q('UPDATE users SET settings=$2 WHERE id=$1', [userId, JSON.stringify(settingsOf({ ...u!.settings, ...o.patch }))]);
        break;
      }
      case 'goal.patch': {
        const g = await own('goals', o.id), p = o.patch;
        await t.q('UPDATE goals SET title=$3, why=$4, deadline=$5, minutes=$6, weekdays=$7, weekly_target=$8, obstacle=$9, if_then=$10, archived=$11 WHERE id=$1 AND user_id=$2',
          [o.id, userId, p.title ?? g.title, p.why ?? g.why, p.deadline === undefined ? g.deadline : p.deadline, p.minutes ?? g.minutes, JSON.stringify(p.weekdays ?? g.weekdays), p.weeklyTarget ?? g.weekly_target, p.obstacle ?? g.obstacle, p.ifThen ?? g.if_then, p.archived ?? g.archived]);
      }
    }
  });
}

/** Themen, deren Einstufungsfragen alle ohne Hilfe richtig waren, brauchen keine Lektion mehr. */
export async function markKnown(db: Db, userId: string, goalId: string) {
  await db.q(`UPDATE concepts c SET known=true WHERE c.user_id=$1 AND c.goal_id=$2
    AND EXISTS (SELECT 1 FROM items i WHERE i.concept_id=c.id AND i.placement)
    AND NOT EXISTS (SELECT 1 FROM items i WHERE i.concept_id=c.id AND i.placement AND NOT EXISTS
      (SELECT 1 FROM attempts a WHERE a.item_id=i.id AND a.correct AND a.help_level=0 AND NOT a.disputed))`, [userId, goalId]);
}

export interface Facts { units: Unit[]; mastery: Map<string, ReturnType<typeof itemMastery>>; today: Day }
export async function loadFacts(db: Db, userId: string, zone: string): Promise<Facts> {
  const attempts = await db.q('SELECT * FROM attempts WHERE user_id=$1', [userId]);
  const lessonDays = new Set((await db.q('SELECT DISTINCT done_on FROM lessons WHERE user_id=$1 AND done_on IS NOT NULL', [userId])).map(r => r.done_on as Day));
  const placement = new Set((await db.q('SELECT id FROM items WHERE user_id=$1 AND placement', [userId])).map(r => r.id as string));
  const perItem = new Map<string, AttemptFact[]>();
  for (const a of attempts) perItem.set(a.item_id, [...(perItem.get(a.item_id) ?? []), fact(a)]);
  const units = unitsFrom(attempts.map(a => ({ itemId: a.item_id, day: a.day, at: a.at })), lessonDays, placement);
  return { units, mastery: new Map([...perItem].map(([id, f]) => [id, itemMastery(f)])), today: dayInZone(new Date(), zone) };
}

/** Der vollständige Stand eines Nutzers. Geräte ersetzen damit ihre lokale Kopie. */
export async function snapshot(db: Db, userId: string) {
  const all = (table: string, order = '') => db.q(`SELECT * FROM ${table} WHERE user_id=$1 ${order}`, [userId]);
  const [u] = await db.q('SELECT * FROM users WHERE id=$1', [userId]);
  if (!u) throw notFound();
  const settings = settingsOf(u.settings), { units, mastery, today } = await loadFacts(db, userId, settings.zone);
  const goals = await all('goals', 'ORDER BY created_at'), concepts = await all('concepts', 'ORDER BY ord'), items = await all('items', 'ORDER BY ord'), lessons = await all('lessons');
  const attempts = await all('attempts', 'ORDER BY at'), diary = await all('diary', 'ORDER BY day DESC, updated_at DESC'), comments = await all('comments', 'ORDER BY seq');
  const [cfg] = await all('ai_config');
  const status = (id: string) => mastery.get(id)?.status ?? 'neu';
  const doneToday = units.some(x => x.day === today);
  return {
    today,
    user: { id: u.id as string, email: u.email as string, isAdmin: u.is_admin as boolean, settings },
    ai: cfg ? { provider: cfg.provider as string, model: cfg.model as string, limitUsd: Number(cfg.limit_usd) } : null,
    goals: goals.map(g => {
      const mine = concepts.filter(c => c.goal_id === g.id), ids = new Set(mine.map(c => c.id));
      const due = items.filter(i => ids.has(i.concept_id) && i.due).map(i => i.due as Day);
      const open = mine.filter(c => !c.known && !lessons.find(l => l.concept_id === c.id)?.done_on).map(c => c.id as string);
      return {
        id: g.id as string, title: g.title as string, why: g.why as string, deadline: g.deadline as Day | null, minutes: g.minutes as number, weekdays: g.weekdays as number[], weeklyTarget: g.weekly_target as number,
        obstacle: g.obstacle as string, ifThen: g.if_then as string, archived: g.archived as boolean, placementDone: g.placement_done as boolean,
        plan: buildWeekPlan({ today, weekdays: g.weekdays, maxReviews: settings.maxReviews, dueDays: due, openConcepts: open, doneToday }),
      };
    }),
    concepts: concepts.map(c => ({ id: c.id as string, goalId: c.goal_id as string, title: c.title as string, summary: c.summary as string, known: c.known as boolean, status: conceptStatus(items.filter(i => i.concept_id === c.id).map(i => status(i.id))) })),
    lessons: lessons.map(l => ({ id: l.id as string, conceptId: l.concept_id as string, curiosityQuestion: l.curiosity_question as string, curiosityAnswer: l.curiosity_answer as string, body: l.body as string, example: l.example as string, keyPoint: l.key_point as string, refs: l.refs as Ref[], doneOn: l.done_on as Day | null })),
    items: items.map(i => ({ id: i.id as string, conceptId: i.concept_id as string, kind: i.kind as ItemKind, prompt: i.prompt as string, options: i.options as string[], answer: i.answer as string, explanation: i.explanation as string, hint: i.hint as string, step: i.step as string, refs: i.refs as Ref[], placement: i.placement as boolean, due: i.due as Day | null, status: status(i.id), masteredOn: mastery.get(i.id)?.masteredOn ?? null })),
    attempts: attempts.map(a => ({ id: a.id as string, itemId: a.item_id as string, at: a.at as string, day: a.day as Day, response: a.response as string, correct: a.correct as boolean | null, helpLevel: a.help_level as number, confidence: a.confidence as number, disputed: a.disputed as boolean, feedback: a.feedback as string })),
    units,
    diary: diary.map(d => ({ id: d.id as string, goalId: d.goal_id as string | null, day: d.day as Day, text: d.text as string, private: d.private as boolean, dictated: d.dictated as boolean, version: d.version as number, conflictOf: d.conflict_of as string | null })),
    comments: comments.map(c => ({ id: c.id as string, entryId: c.entry_id as string, author: c.author as 'mentor' | 'user', audience: c.audience as 'user' | 'self', text: c.text as string, storyId: c.story_id as string | null })),
    sources: (await all('sources', 'ORDER BY created_at')).map(s => ({ id: s.id as string, goalId: s.goal_id as string, title: s.title as string, kind: s.kind as string, status: s.status as string })),
    seenStories: (await all('seen_stories', 'ORDER BY day')).map(s => ({ id: s.story_id as string, day: s.day as Day })),
  };
}
export interface Ref { title: string; excerpt: string }
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
