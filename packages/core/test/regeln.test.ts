import { describe, expect, it } from 'vitest';
import {
  addDays, bookAttempt, buildMonth, buildSession, buildWeekPlan, conceptStatus, nextDue, unitsFrom, dayInZone, diffDays, gradeLocally, itemMastery,
  leaksAnswer, pickStory, reminderDays, reminderText, stories, unitKind, visibleToMentor, weekProgress, weekStart,
  type AttemptFact,
} from '../src/index.ts';

const a = (day: string, correct: boolean | null, helpLevel = 0, disputed = false): AttemptFact => ({ day, at: `${day}T10:00:00Z`, correct, helpLevel, disputed, confidence: 2 });

describe('Tage', () => {
  it('rechnet über Monats- und Zeitumstellungsgrenzen', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(weekStart('2026-12-27')).toBe('2026-12-21');
  });
  it('nimmt den Tag des Nutzers, nicht den des Servers', () => {
    const late = new Date('2026-12-24T23:30:00Z');
    expect(dayInZone(late, 'Europe/Berlin')).toBe('2026-12-25');
    expect(dayInZone(late, 'America/New_York')).toBe('2026-12-24');
    expect(dayInZone(late, 'Quatsch/Zone')).toBe('2026-12-24');
  });
});

describe('Gekonnt', () => {
  it('braucht zwei richtige Antworten ohne Hilfe mit drei Tagen Abstand', () => {
    expect(itemMastery([]).status).toBe('neu');
    expect(itemMastery([a('2026-01-01', true)]).status).toBe('angefangen');
    expect(itemMastery([a('2026-01-01', true), a('2026-01-03', true)]).status).toBe('angefangen');
    expect(itemMastery([a('2026-01-01', true), a('2026-01-04', true)])).toEqual({ status: 'gekonnt', masteredOn: '2026-01-04' });
  });
  it('zählt Antworten mit Hilfe, unbewertete und angefochtene nicht', () => {
    expect(itemMastery([a('2026-01-01', true, 1), a('2026-01-09', true)]).status).toBe('angefangen');
    expect(itemMastery([a('2026-01-01', null), a('2026-01-09', true)]).status).toBe('angefangen');
    expect(itemMastery([a('2026-01-01', true, 0, true), a('2026-01-09', true)]).status).toBe('angefangen');
  });
  it('verlangt nach einem Fehler neue Belege', () => {
    const f = [a('2026-01-01', true), a('2026-01-04', true), a('2026-01-20', false)];
    expect(itemMastery(f)).toEqual({ status: 'auffrischen', masteredOn: '2026-01-04' });
    expect(itemMastery([...f, a('2026-01-21', true), a('2026-01-24', true)]).status).toBe('gekonnt');
    expect(itemMastery([a('2026-01-01', true), a('2026-01-02', false), a('2026-01-05', true)]).status).toBe('angefangen');
  });
  it('ist unabhängig von der Reihenfolge der Eingabe', () => {
    expect(itemMastery([a('2026-01-04', true), a('2026-01-01', true)]).status).toBe('gekonnt');
  });
  it('fasst Fragen zum Thema zusammen', () => {
    expect(conceptStatus([])).toBe('neu');
    expect(conceptStatus(['gekonnt', 'angefangen'])).toBe('angefangen');
    expect(conceptStatus(['gekonnt', 'gekonnt'])).toBe('gekonnt');
    expect(conceptStatus(['gekonnt', 'auffrischen'])).toBe('auffrischen');
  });
});

describe('Wiederholung', () => {
  it('legt die erste Wiederholung mindestens drei Tage später', () => {
    const s = bookAttempt(null, a('2026-01-01', true))!;
    expect(diffDays('2026-01-01', s.due)).toBeGreaterThanOrEqual(3);
  });
  it('holt falsche Antworten früher zurück und ignoriert unbewertete', () => {
    const good = bookAttempt(null, a('2026-01-01', true))!, bad = bookAttempt(null, a('2026-01-01', false))!;
    expect(diffDays(bad.due, good.due)).toBeGreaterThan(0);
    expect(bookAttempt(good, a('2026-01-02', null))).toEqual(good);
    expect(bookAttempt(null, a('2026-01-02', true, 0, true))).toBeNull();
  });
});

describe('Bewertung ohne KI', () => {
  it('prüft Auswahl und Lücke, freie Antworten bleiben offen', () => {
    expect(gradeLocally({ kind: 'choice', answer: 'Paris' }, 'Paris')).toBe(true);
    expect(gradeLocally({ kind: 'cloze', answer: 'Größe|Ausmaß' }, ' groesse ')).toBe(true);
    expect(gradeLocally({ kind: 'cloze', answer: '3,5' }, '3.5')).toBe(true);
    expect(gradeLocally({ kind: 'cloze', answer: '-3' }, '3')).toBe(false);
    expect(gradeLocally({ kind: 'cloze', answer: 'x' }, '')).toBe(false);
    expect(gradeLocally({ kind: 'free', answer: 'x' }, 'x')).toBeNull();
  });
});

describe('Lösung nicht verraten', () => {
  it('erkennt wörtliche und umschriebene Lösungen', () => {
    expect(leaksAnswer('Die Antwort lautet Mitochondrium.', 'das Mitochondrium')).toBe(true);
    expect(leaksAnswer('Es sind 42 Stück', '42')).toBe(true);
    expect(leaksAnswer('Es sind 142 Stück', '42')).toBe(false);
    expect(leaksAnswer('Pflanzen wandeln mit Chlorophyll das Licht in chemische Energie um.', 'Pflanzen wandeln Licht mit Chlorophyll in chemische Energie um')).toBe(true);
    for (const t of ['**Mitochondrium**', '_mitochondrium_', '- Mitochondrium', 'Mitochondrium-', '"MITOCHONDRIUM"']) expect([t, leaksAnswer(t, 'Mitochondrium')]).toEqual([t, true]);
    expect(leaksAnswer('also x=3', '3')).toBe(true);
    expect(leaksAnswer('es sind 3/4 davon', '3/4')).toBe(true);
    expect(leaksAnswer('rechne mit 3', '-3')).toBe(false);
    expect(leaksAnswer('Welcher Teil der Zelle liefert Energie?', 'das Mitochondrium')).toBe(false);
  });
});

describe('Kalender', () => {
  const units = [{ day: '2026-12-14', kind: 'full' as const }, { day: '2026-12-15', kind: 'mini' as const }, { day: '2026-12-20', kind: 'mini' as const }];
  it('setzt die vier Zeichen', () => {
    const m = buildMonth('2026-12', units, ['2026-12-15']);
    const at = (d: string) => m.find(c => c.day === d)!.marks;
    expect(m).toHaveLength(31);
    expect(at('2026-12-14')).toEqual(['gelernt']);
    expect(at('2026-12-15')).toEqual(['mini', 'gekonnt']);
    expect(at('2026-12-20')).toEqual(['mini', 'zurueck']);
    expect(at('2026-12-16')).toEqual([]);
  });
  it('zählt Lerntage pro Woche, Mini voll, denselben Tag einmal', () => {
    expect(weekProgress([...units, { day: '2026-12-14', kind: 'mini' }], '2026-12-16', 4)).toEqual({ done: 3, target: 4, reached: false });
    expect(weekProgress(units, '2026-12-24', 4).done).toBe(0);
  });
  it('unterscheidet volle Einheit und Mini-Einheit', () => {
    expect(unitKind(2, false)).toBeNull();
    expect(unitKind(3, false)).toBe('mini');
    expect(unitKind(3, true)).toBe('full');
    expect(unitKind(8, false)).toBe('full');
  });
});

describe('Einstufung', () => {
  it('zählt nicht als Lerntag, spätere Antworten schon', () => {
    const f = (itemId: string, day: string, n = 0) => ({ itemId, day, at: `${day}T10:0${n}:00Z` }), p = new Set(['a', 'b', 'c']);
    const first = ['a', 'b', 'c'].map((i, n) => f(i, '2026-01-01', n));
    expect(unitsFrom(first, new Set(), p)).toEqual([]);
    expect(unitsFrom([...first, ...['a', 'b', 'c'].map(i => f(i, '2026-01-05'))], new Set(), p)).toEqual([{ day: '2026-01-05', kind: 'mini' }]);
  });
  it('stellt nicht gewusste Fragen erst nach der Lektion wieder', () => {
    expect(nextDue([a('2026-01-01', false)], { placement: true, lessonDone: false })).toBeNull();
    expect(nextDue([a('2026-01-01', false)], { placement: true, lessonDone: true })).toBe('2026-01-02');
    expect(nextDue([a('2026-01-01', true)], { placement: true, lessonDone: false })).toBe('2026-01-04');
  });
});

describe('Erinnerungen', () => {
  it('kommt dreimal an Lerntagen, dann dreimal wöchentlich, dann Ruhe', () => {
    expect(reminderDays('2026-12-21', [0, 2, 4, 5])).toEqual(['2026-12-23', '2026-12-25', '2026-12-26', '2027-01-02', '2027-01-09', '2027-01-16']);
  });
  it('kommt nie zweimal am selben Tag und nie sofort', () => {
    const d = reminderDays('2026-12-21', []);
    expect(new Set(d).size).toBe(6);
    expect(d[0]).toBe('2026-12-22');
  });
  it('formuliert je nach Ton, ohne Vorwurf', () => {
    for (const tone of ['ruhig', 'locker', 'fordernd'] as const) for (let i = 0; i < 6; i++) {
      const t = reminderText(tone, i, { goal: 'Statistik', due: 4 });
      expect(t.body.length).toBeGreaterThan(10);
      expect(t.body).not.toMatch(/verpasst|versäumt|enttäuscht|schon wieder/i);
    }
  });
});

describe('Plan', () => {
  it('verteilt neu statt aufzustauen und hält die Obergrenze ein', () => {
    const p = buildWeekPlan({ today: '2026-12-21', weekdays: [0, 2], maxReviews: 10, dueDays: Array(25).fill('2026-12-01'), openConcepts: ['k1', 'k2'], doneToday: false });
    expect(p).toHaveLength(7);
    expect(p.map(d => d.reviews)).toEqual([10, 0, 10, 0, 0, 0, 0]);
    expect(p[0]!.conceptId).toBeNull();
  });
  it('plant je Lerntag ein neues Thema, wenn wenig fällig ist', () => {
    const p = buildWeekPlan({ today: '2026-12-21', weekdays: [0, 2], maxReviews: 10, dueDays: ['2026-12-21'], openConcepts: ['k1', 'k2'], doneToday: false });
    expect([p[0]!.conceptId, p[1]!.conceptId, p[2]!.conceptId]).toEqual(['k1', null, 'k2']);
  });
  it('mischt Themen und nimmt in der Mini-Einheit drei Fragen', () => {
    const items = ['a', 'a', 'a', 'b', 'b'].map((c, i) => ({ id: String(i), conceptId: c, due: '2026-12-01' }));
    expect(buildSession(items, '2026-12-21', 15).map(i => i.conceptId)).toEqual(['a', 'b', 'a', 'b', 'a']);
    expect(buildSession(items, '2026-12-21', 3)).toHaveLength(3);
    expect(buildSession(items, '2026-11-01', 15)).toHaveLength(0);
  });
});

describe('Tagebuch', () => {
  it('gibt private Einträge nie an den Mentor', () => {
    expect(visibleToMentor([{ id: 1, private: true }, { id: 2, private: false }])).toEqual([{ id: 2, private: false }]);
  });
});

describe('Geschichten', () => {
  it('sind 20 verschiedene, jede mit Quelle', () => {
    expect(stories).toHaveLength(20);
    expect(new Set(stories.map(s => s.id)).size).toBe(20);
    for (const s of stories) { expect(s.source).toMatch(/^https:\/\//); expect(s.tags.length).toBeGreaterThan(0); expect(s.text.length).toBeGreaterThan(120); }
  });
  it('wählt passend und zuerst Ungesehenes', () => {
    const first = pickStory('neustart', [])!;
    expect(first.tags).toContain('neustart');
    expect(pickStory('neustart', [first.id])!.id).not.toBe(first.id);
    expect(pickStory('neustart', stories.map(s => s.id))).toBeTruthy();
  });
});
