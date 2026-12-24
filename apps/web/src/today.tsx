import { addDays, buildMonth, diffDays, isReturn, weekProgress, weekStart } from '@wegmarke/core';
import { useState } from 'react';
import { api } from './api.ts';
import { NewGoal, SourceList } from './goal.tsx';
import { T, WEEKDAYS, dateText, questions } from './i18n.ts';
import type { State } from './local.ts';
import { sync, useStore } from './store.ts';
import { Blaze, Choice, Go } from './ui.tsx';
import { StoryCard, type Mode } from './unit.tsx';

export const marksOn = (s: State, day: string) => buildMonth(day.slice(0, 7), s.units, s.items.flatMap(i => i.masteredOn ? [i.masteredOn] : [])).find(c => c.day === day)!.marks;
export function Week({ s, target }: { s: State; target: number }) {
  const from = weekStart(s.today), p = weekProgress(s.units, s.today, target);
  return <section className="week" aria-label={T('Diese Woche')}><ol>{WEEKDAYS.map((d, i) => { const day = addDays(from, i); return <li key={d} className={day === s.today ? 'now' : ''}><Blaze marks={marksOn(s, day)} size={34} /><span>{T(d)}</span></li>; })}</ol>
    <p><b>{p.done}</b> {T('von {t} Lerntagen', { t: p.target })}{p.reached && <> · <b>{T('Wochenziel erreicht')}</b></>}</p></section>;
}

export function Today({ start, go }: { start: (goalId: string, m: Mode) => void; go: (tab: 'mehr') => void }) {
  const s = useStore().state!, active = s.goals.filter(g => !g.archived);
  const [pick, setPick] = useState<string | null>(null), [creating, setCreating] = useState(false);
  const goal = active.find(g => g.id === pick) ?? active[0];
  if (!goal || creating) return <NewGoal done={id => { setPick(id); setCreating(false); }} cancel={goal ? () => setCreating(false) : undefined} />;
  const concepts = s.concepts.filter(c => c.goalId === goal.id), ids = new Set(concepts.map(c => c.id)), items = s.items.filter(i => ids.has(i.conceptId));
  const due = Math.min(s.user.settings.maxReviews, items.filter(i => i.due && i.due <= s.today).length), nextC = concepts.find(c => !c.known && !s.lessons.find(l => l.conceptId === c.id)?.doneOn);
  const last = s.units.map(u => u.day).sort().at(-1) ?? null, done = last === s.today, back = !done && isReturn(last, s.today);
  const placement = items.filter(i => i.placement && !s.attempts.some(a => a.itemId === i.id)).length, practised = items.some(i => i.due);
  const memory = s.diary.find(d => !d.private && diffDays(d.day, s.today) >= 28), hello = s.user.settings.name ? T('Hallo {n}', { n: s.user.settings.name }) : T('Hallo');
  const main = () => {
    if (!concepts.length) return <section className="card"><h2>{T('Womit lernen wir?')}</h2><p className="muted">{T('Eigenes Material ist freiwillig. Mit Quellen belegt der Mentor, was er erklärt.')}</p><SourceList goal={goal} s={s} />
      {s.ai ? <Go kind="main" wait={T('Der Mentor plant deinen Weg …')} disabled={s.sources.some(x => x.goalId === goal.id && x.status === 'laeuft')} run={async () => { await api('POST', `/goals/${goal.id}/plan`); await sync(); }}>{T('Plan erstellen')}</Go>
        : <><p>{T('Damit der Mentor planen und erklären kann, braucht er deinen Schlüssel für OpenRouter oder Gemini.')}</p><button type="button" className="btn main" onClick={() => go('mehr')}>{T('KI verbinden')}</button></>}</section>;
    if (!goal.placementDone) return <section className="card"><h2>{T('Kurze Einstufung')}</h2><p>{T('{q}, damit wir nichts üben, was du schon kannst. Raten ist nicht nötig, „Weiß ich noch nicht“ ist eine gute Antwort.', { q: questions(placement) })}</p><button type="button" className="btn main" onClick={() => start(goal.id, 'einstufung')}>{T('Einstufung starten')}</button></section>;
    if (back) return <section className="card"><h2>{T('Schön, dass du wieder da bist.')}</h2><p>{T('Kein Rückstand, nur ein neuer Plan. Drei Fragen genügen für dein Rückkehrzeichen.')}</p><button type="button" className="btn main" onClick={() => start(goal.id, practised ? 'mini' : 'voll')}>{T('Mit drei Fragen anfangen')}</button><button type="button" className="btn quiet" onClick={() => start(goal.id, 'voll')}>{T('Gleich eine ganze Einheit')}</button></section>;
    const nothing = !due && !nextC;
    return <section className="card"><h2>{done ? T('Für heute hast du dein Zeichen.') : nothing ? T('Heute ist nichts fällig.') : T('Heute')}</h2>
      {!nothing && <ul className="todo">{due > 0 && <li>{T('{q} zum Aufwärmen', { q: questions(due) })}</li>}{nextC && due < s.user.settings.maxReviews && <li>{T('Neues Thema: {t}', { t: nextC.title })}</li>}<li>{T('Ein Satz ins Tagebuch')}</li></ul>}
      {!nothing && <button type="button" className={`btn ${done ? '' : 'main'}`} onClick={() => start(goal.id, 'voll')}>{done ? T('Noch etwas weitermachen') : T('Einheit starten')}</button>}
      {!done && practised && <button type="button" className="btn quiet" onClick={() => start(goal.id, 'mini')}>{T('Voller Tag: nur drei Fragen')}</button>}</section>;
  };
  return <><header className="hello"><h1>{hello}</h1><p className="muted">{dateText(s.today)}</p></header>
    {active.length > 1 && <Choice label={T('Lernziel')} value={goal.id} set={setPick} options={active.map(g => [g.id, g.title])} />}
    <div className="goal"><h2>{goal.title}</h2>{goal.deadline && goal.deadline >= s.today && <p className="muted">{T('noch {n} Tage bis zum Termin', { n: diffDays(s.today, goal.deadline) })}</p>}{goal.why && <p>{goal.why}</p>}</div>
    <Week s={s} target={goal.weeklyTarget} />{main()}
    {back && <StoryCard tag="neustart" />}
    {goal.placementDone && concepts.length > 0 && <section><h2>{T('Dein Plan')}</h2><ol className="plan">{goal.plan.filter(p => p.learning && p.day !== s.today).map(p => <li key={p.day}><b>{dateText(p.day, { weekday: 'short', day: 'numeric', month: 'short' })}</b><span>{[p.reviews ? questions(p.reviews) : '', concepts.find(c => c.id === p.conceptId)?.title ?? ''].filter(Boolean).join(', ') || T('Zeit für Vertiefung')}</span></li>)}</ol>{goal.ifThen && <p className="muted">{goal.ifThen}</p>}</section>}
    {memory && <section className="memory"><p className="eyebrow">{T('Vor {n} Wochen schriebst du', { n: Math.floor(diffDays(memory.day, s.today) / 7) })}</p><blockquote>{memory.text.slice(0, 280)}{memory.text.length > 280 ? ' …' : ''}</blockquote></section>}
    <button type="button" className="link" onClick={() => setCreating(true)}>{T('Weiteres Lernziel anlegen')}</button></>;
}
