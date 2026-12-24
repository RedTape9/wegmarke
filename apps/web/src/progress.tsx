import { buildMonth, weekday } from '@wegmarke/core';
import { useState } from 'react';
import { EntryCard } from './diary.tsx';
import { T, WEEKDAYS, dateText } from './i18n.ts';
import { buildIcs } from './ics.ts';
import { learningStats } from './local.ts';
import { saveFile } from './platform.ts';
import { useStore } from './store.ts';
import { Blaze, Choice, Go, Icon, Legend, StatusTag } from './ui.tsx';
import type { Mode } from './unit.tsx';

const shift = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
export function Calendar() {
  const s = useStore().state!, [month, setMonth] = useState(s.today.slice(0, 7)), [day, setDay] = useState(s.today);
  const cells = buildMonth(month, s.units, s.items.flatMap(i => i.masteredOn ? [i.masteredOn] : [])), entries = s.diary.filter(d => d.day === day), mastered = s.items.filter(i => i.masteredOn === day);
  const answers = s.attempts.filter(a => a.day === day), goals = s.goals.filter(g => !g.archived), learned = cells.filter(c => c.marks.some(m => m === 'gelernt' || m === 'mini')).length;
  return <><h1>{T('Kalender')}</h1><section className="card month">
    <div className="bar"><button type="button" className="round" aria-label={T('Voriger Monat')} onClick={() => setMonth(shift(month, -1))}><Icon n="zurueck" /></button><h2>{dateText(`${month}-01`, { month: 'long', year: 'numeric' })}</h2><button type="button" className="round flip" aria-label={T('Nächster Monat')} onClick={() => setMonth(shift(month, 1))}><Icon n="zurueck" /></button></div>
    <div className="grid" role="grid">{WEEKDAYS.map(d => <span key={d} className="head">{T(d)}</span>)}{Array.from({ length: weekday(cells[0]!.day) }, (_, i) => <span key={i} />)}
      {cells.map(c => <button type="button" key={c.day} className={`${c.day === day ? 'sel' : ''} ${c.day === s.today ? 'now' : ''}`} aria-pressed={c.day === day} onClick={() => setDay(c.day)}><small>{Number(c.day.slice(8))}</small><Blaze marks={c.marks} size={26} />{s.diary.some(d => d.day === c.day) && <i className="dot" aria-label={T('Tagebucheintrag')} />}</button>)}</div>
    <p>{T('{n} Lerntage in diesem Monat', { n: learned })}</p><Legend /></section>
    <section><h2>{dateText(day)}</h2>{answers.length ? <p>{T('{a} Antworten, davon {r} richtig ohne Hilfe.', { a: answers.length, r: answers.filter(a => a.correct && !a.helpLevel).length })}</p> : <p className="muted">{day > s.today ? T('Liegt noch vor dir.') : T('Ein freier Tag. Auch die gehören dazu.')}</p>}
      {mastered.length > 0 && <><h3>{T('Neu gekonnt')}</h3><ul className="bullets">{mastered.map(i => <li key={i.id}>{i.prompt}</li>)}</ul></>}{entries.map(e => <EntryCard key={e.id} e={e} s={s} />)}</section>
    {goals.length > 0 && <section><h2>{T('Lernzeiten im eigenen Kalender')}</h2><p className="muted">{T('Erstellt einen wiederkehrenden Termin, den du mit deiner Kalender-App öffnest.')}</p>{goals.map(g => <Go key={g.id} run={() => saveFile('lernzeiten.ics', buildIcs({ id: g.id, title: T('Lernen: {t}', { t: g.title }), note: g.ifThen || g.why, today: s.today, weekdays: g.weekdays, time: s.user.settings.reminderTime, minutes: g.minutes, until: g.deadline }), 'text/calendar')}>{g.title}</Go>)}</section>}</>;
}

export function Skills({ start }: { start: (goalId: string, m: Mode) => void }) {
  const s = useStore().state!, goals = s.goals.filter(g => s.concepts.some(c => c.goalId === g.id)), [pick, setPick] = useState<string | null>(null), goal = goals.find(g => g.id === pick) ?? goals[0];
  if (!goal) return <><h1>{T('Können')}</h1><p className="muted">{T('Sobald dein Plan steht, siehst du hier, was du nachweislich kannst.')}</p></>;
  const concepts = s.concepts.filter(c => c.goalId === goal.id), items = s.items.filter(i => concepts.some(c => c.id === i.conceptId)), st = learningStats(s, new Set(items.map(i => i.id)));
  const can = items.filter(i => i.status === 'gekonnt').length, sure = st.byConfidence[2]!;
  return <><h1>{T('Können')}</h1>{goals.length > 1 && <Choice label={T('Lernziel')} value={goal.id} set={setPick} options={goals.map(g => [g.id, g.title])} />}
    <section className="figures"><div><b>{can}</b><span>{T('von {n} Fragen gekonnt', { n: items.length })}</span></div><div><b>{st.lateRate === null ? '–' : `${st.lateRate} %`}</b><span>{T('später noch gewusst, ohne Hilfe')}</span></div></section>
    <p className="muted">{T('Gekonnt heißt: zweimal richtig ohne Hilfe, mit mindestens drei Tagen Abstand.')}</p>
    {sure.n >= 5 && <p>{T('Wenn du „sicher“ sagst, liegst du in {r} % der Fälle richtig.', { r: sure.rate! })} {sure.rate! < 75 ? T('Da lohnt ein zweiter Blick, bevor du weitergehst.') : T('Dein Gefühl trägt.')}</p>}
    <ol className="path">{concepts.map(c => { const mine = items.filter(i => i.conceptId === c.id), lesson = s.lessons.find(l => l.conceptId === c.id); return <li key={c.id} className={`s-${!c.known && !lesson?.doneOn ? 'neu' : c.status}`}><details><summary><span><b>{c.title}</b><small>{c.summary}</small></span><StatusTag s={!c.known && !lesson?.doneOn ? 'neu' : c.status} /></summary>
      <ul className="evidence">{mine.map(i => { const a = s.attempts.filter(x => x.itemId === i.id && x.correct !== null && !x.disputed); return <li key={i.id}><p>{i.prompt}</p><small className="muted">{a.length ? a.slice(-6).map(x => `${dateText(x.day, { day: 'numeric', month: 'numeric' })} ${x.correct ? (x.helpLevel ? T('mit Hilfe') : T('richtig')) : T('falsch')}`).join(' · ') : T('noch nicht beantwortet')}{i.due ? ` · ${T('wieder am {d}', { d: dateText(i.due, { day: 'numeric', month: 'numeric' }) })}` : ''}</small></li>; })}</ul>
      {!lesson?.doneOn && <button type="button" className="btn" onClick={() => start(goal.id, { concept: c.id })}>{T('Dieses Thema als Nächstes')}</button>}</details></li>; })}</ol></>;
}
