import { addDays } from '@wegmarke/core';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { attempt, op, setup, today, withLesson } from '../../server/test/helfer.ts';
import { buildIcs } from '../src/ics.ts';
import { learningStats, project, type Op, type State } from '../src/local.ts';
import { encodeWav, toBase64 } from '../src/wav.ts';

describe('Offline-Kopie', () => {
  it('sagt denselben Stand voraus, den der Server nach dem Abgleich liefert', async () => {
    const s = await setup(), { goalId, items, state } = await withLesson(s), e = randomUUID(), old = addDays(today(), -4);
    const placement = state.items.filter((i: any) => i.placement), a = attempt(items[1].id, 'A1') as any;
    const ops = [
      attempt(placement[1].id, placement[1].answer), attempt(placement[2].id, 'falsch'), op('placement.done', { goalId }), op('lesson.done', { lessonId: state.lessons[0].id, day: today() }),
      attempt(items[0].id, 'Mitochondrium', { day: old, at: `${old}T10:00:00.000Z` }), attempt(items[0].id, 'mitochondrium', { confidence: 1 }), a, op('dispute', { attemptId: a.id, day: today() }),
      op('diary.put', { id: e, base: 0, day: today(), text: 'Eins', private: false, dictated: true, goalId }), op('diary.put', { id: e, base: 1, day: today(), text: 'Zwei', private: true, dictated: true, goalId }),
      op('comment.add', { id: randomUUID(), entryId: e, text: 'Nachtrag' }), op('story.seen', { storyId: 'curie', day: today() }), op('settings', { patch: { tone: 'ruhig' } }), op('goal.patch', { id: goalId, patch: { minutes: 45, weekdays: [1, 3] } }),
    ] as Op[];
    const base = (await s.anna('POST', '/sync', { ops: [] })).body.state as State;
    const local = project(base, ops);
    const { state: server, rejected } = (await s.anna('POST', '/sync', { ops })).body;
    expect(rejected).toEqual([]);
    const byId = (x: any[]) => [...x].sort((p, q) => (p.id ?? p.day).localeCompare(q.id ?? q.day));
    for (const k of ['goals', 'concepts', 'lessons', 'items', 'attempts', 'units', 'diary', 'comments', 'seenStories'] as const) expect({ [k]: byId(local[k]) }).toEqual({ [k]: byId(server[k]) });
    expect(local.user.settings).toEqual(server.user.settings);
    expect(local.items.find(i => i.id === items[0].id)!.status).toBe('gekonnt');
  });
});

describe('Kennzahlen', () => {
  it('zählen nur spätere Antworten ohne Hilfe', () => {
    const f = (day: string, correct: boolean, helpLevel = 0) => ({ id: day, itemId: 'i', at: `${day}T1`, day, response: '', correct, helpLevel, confidence: 3, disputed: false, feedback: '' });
    const s = { attempts: [f('2026-01-01', true), f('2026-01-04', false), f('2026-01-05', true, 1), f('2026-01-09', true)] } as unknown as State;
    expect(learningStats(s, new Set(['i']))).toMatchObject({ late: 2, lateRate: 50 });
    expect(learningStats(s, new Set())).toMatchObject({ late: 0, lateRate: null });
  });
});

describe('Dateien', () => {
  it('schreibt gültiges WAV', () => {
    const w = encodeWav(new Float32Array([0, 1, -1, 2]), 16000), v = new DataView(w.buffer);
    expect(w).toHaveLength(52);
    expect([v.getUint32(24, true), v.getInt16(46, true), v.getInt16(50, true)]).toEqual([16000, 32767, 32767]);
    expect(Buffer.from(toBase64(w), 'base64')).toEqual(Buffer.from(w));
  });
  it('schreibt einen Kalendertermin ab dem nächsten Lerntag', () => {
    const x = buildIcs({ id: 'g', title: 'Lernen: Bio, Teil 1', note: 'Wenn Kaffee,\ndann los', today: '2026-12-24', weekdays: [0, 2], time: '18:30', minutes: 20, until: '2027-01-31' });
    expect(x).toContain('DTSTART:20261228T183000\r\n');
    expect(x).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270131T235959\r\n');
    expect(x).toContain('SUMMARY:Lernen: Bio\\, Teil 1');
  });
});
