import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from './api.ts';
import { T, WEEKDAYS } from './i18n.ts';
import type { State } from './local.ts';
import { sync, uid } from './store.ts';
import { Choice, Field, Go, Icon, Switch } from './ui.tsx';

type Goal = State['goals'][number];
export const Days = ({ value, set }: { value: number[]; set: (v: number[]) => void }) => <div className="days" role="group" aria-label={T('Lerntage')}>
  {WEEKDAYS.map((d, i) => <button type="button" key={d} aria-pressed={value.includes(i)} onClick={() => set(value.includes(i) ? value.filter(x => x !== i) : [...value, i].sort())}>{T(d)}</button>)}</div>;

/** Das Einstiegsgespräch: eine Frage nach der anderen. */
export function NewGoal({ done, cancel }: { done: (id: string) => void; cancel?: () => void }) {
  const [id] = useState(uid), [step, setStep] = useState(0);
  const [g, set] = useState({ title: '', why: '', deadline: '', weekdays: [0, 1, 3, 5], minutes: 20, weeklyTarget: 4, obstacle: '', ifThen: '' });
  const up = (p: Partial<typeof g>) => set({ ...g, ...p });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>('input,textarea')?.focus(); }, [step]);
  const steps: { ask: string; note?: string; body: ReactNode; ok: boolean; skip?: boolean }[] = [
    { ask: T('Was möchtest du können?'), note: T('Je konkreter, desto besser kann ich planen. Zum Beispiel: „Statistik 1 so gut, dass ich die Klausur bestehe“.'), body: <input value={g.title} maxLength={120} aria-label={T('Lernziel')} onChange={e => up({ title: e.target.value })} />, ok: g.title.trim().length > 1 },
    { ask: T('Warum ist dir das wichtig?'), note: T('Daran erinnere ich dich an zähen Tagen.'), body: <textarea rows={3} value={g.why} maxLength={500} aria-label={T('Grund')} onChange={e => up({ why: e.target.value })} />, ok: true, skip: !g.why },
    { ask: T('Gibt es einen Termin?'), body: <input type="date" aria-label={T('Termin')} value={g.deadline} onChange={e => up({ deadline: e.target.value })} />, ok: true, skip: !g.deadline },
    { ask: T('Wann passt es in deine Woche?'), body: <><Days value={g.weekdays} set={weekdays => up({ weekdays, weeklyTarget: Math.min(g.weeklyTarget, weekdays.length || 7) })} />
      <Field label={T('Minuten pro Lerntag')}><Choice label={T('Minuten pro Lerntag')} value={g.minutes} set={minutes => up({ minutes })} options={[[10, '10'], [20, '20'], [30, '30'], [45, '45']]} /></Field>
      <Field label={T('Wochenziel in Lerntagen')} hint={T('Freie Tage zählen nie als Lücke. Eine Mini-Einheit mit drei Fragen zählt voll.')}><input type="number" min={1} max={7} value={g.weeklyTarget} onChange={e => up({ weeklyTarget: Math.max(1, Math.min(7, Number(e.target.value) || 1)) })} /></Field></>, ok: g.weekdays.length > 0 },
    { ask: T('Was könnte dazwischenkommen?'), note: T('Wer ein Hindernis vorher durchdenkt, bleibt eher dran.'), body: <input value={g.obstacle} maxLength={300} aria-label={T('Hindernis')} placeholder={T('Zum Beispiel: Abends bin ich zu müde')} onChange={e => up({ obstacle: e.target.value })} />, ok: true, skip: !g.obstacle },
    { ask: T('Und was machst du dann?'), note: g.obstacle ? T('Dein Hindernis: {o}', { o: g.obstacle }) : T('Ein fester Auslöser hilft beim Anfangen.'), body: <input value={g.ifThen} maxLength={300} aria-label={T('Wenn-dann-Plan')} placeholder={T('Wenn der Kaffee läuft, mache ich drei Fragen')} onChange={e => up({ ifThen: e.target.value })} />, ok: true, skip: !g.ifThen },
  ];
  const s = steps[step]!, last = step === steps.length - 1;
  const next = async () => {
    if (!last) return setStep(step + 1);
    await api('POST', '/goals', { id, ...g, deadline: g.deadline || null });
    await sync(); done(id);
  };
  return <section className="wizard" ref={box}>
    <div className="bar">{step > 0 || cancel ? <button className="round" type="button" aria-label={T('Zurück')} onClick={() => step ? setStep(step - 1) : cancel!()}><Icon n="zurueck" /></button> : <span />}<div className="steps" aria-label={T('Schritt {a} von {b}', { a: step + 1, b: steps.length })}>{steps.map((_, i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div></div>
    <h1>{s.ask}</h1>{s.note && <p className="muted">{s.note}</p>}
    <form onSubmit={e => { e.preventDefault(); if (s.ok && !last) setStep(step + 1); }}>{s.body}<Go key={step} kind="main" disabled={!s.ok} run={next}>{last ? T('Ziel festhalten') : s.skip ? T('Überspringen') : T('Weiter')}</Go></form>
  </section>;
}

export function SourceList({ goal, s }: { goal: Goal; s: State }) {
  const mine = s.sources.filter(x => x.goalId === goal.id), waiting = mine.some(x => x.status === 'laeuft');
  const [kind, setKind] = useState<'datei' | 'link' | 'text' | 'idee' | null>(null), [title, setTitle] = useState(''), [text, setText] = useState('');
  const [ideas, setIdeas] = useState<{ title: string; url: string; why: string }[] | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => api('POST', `/goals/${goal.id}/sources/refresh`).then(r => { if (!r.sources.some((x: any) => x.status === 'laeuft')) return sync(); }).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [waiting, goal.id]);
  if (!s.features.notebook) return <p className="muted">{T('Auf diesem Server ist keine Quellenverwaltung eingerichtet. Der Mentor arbeitet dann mit Allgemeinwissen und sagt das dazu.')}</p>;
  const add = async (body: object) => { await api('POST', `/goals/${goal.id}/sources`, body); setTitle(''); setText(''); setKind(null); await sync(); };
  const names: Record<string, string> = { laeuft: 'wird eingelesen', bereit: 'bereit', fehler: 'nicht lesbar' };
  return <div className="stack">
    {mine.length > 0 && <ul className="list">{mine.map(x => <li key={x.id}><span><b>{x.title}</b><small className={x.status === 'fehler' ? 'error' : ''}>{T(names[x.status] ?? x.status)}</small></span>
      <button className="round" type="button" aria-label={T('{t} entfernen', { t: x.title })} onClick={() => { if (confirm(T('Quelle „{t}“ entfernen?', { t: x.title }))) api('DELETE', `/sources/${x.id}`).then(() => sync()).catch(e => alert(e.message)); }}><Icon n="weg" /></button></li>)}</ul>}
    <Choice label={T('Quelle hinzufügen')} value={kind} set={setKind} options={[['datei', T('Datei')], ['link', T('Link')], ['text', T('Text')], ['idee', T('Vorschläge')]]} />
    {kind === 'datei' && <Field label={T('PDF, Text oder Dokument, bis 30 MB')}><input type="file" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; const form = new FormData(); form.set('file', f); try { await api('POST', `/goals/${goal.id}/files`, form); setKind(null); await sync(); } catch (x) { alert((x as Error).message); } }} /></Field>}
    {kind === 'link' && <><Field label={T('Adresse')}><input type="url" value={text} placeholder="https://" onChange={e => setText(e.target.value)} /></Field><Go run={() => add({ kind, title: text.replace(/^https?:\/\/(www\.)?/, '').slice(0, 200), url: text })}>{T('Link hinzufügen')}</Go></>}
    {kind === 'text' && <><Field label={T('Titel')}><input value={title} onChange={e => setTitle(e.target.value)} /></Field><Field label={T('Text')}><textarea rows={6} value={text} onChange={e => setText(e.target.value)} /></Field><Go run={() => add({ kind, title, text })}>{T('Text hinzufügen')}</Go></>}
    {kind === 'idee' && (ideas ? (ideas.length ? <ul className="list">{ideas.map(i => <li key={i.url}><span><a href={i.url} target="_blank" rel="noreferrer"><b>{i.title}</b></a><small>{i.why}</small></span><Go run={async () => { await add({ kind: 'link', title: i.title, url: i.url }); setIdeas(ideas.filter(x => x !== i)); }}>{T('Übernehmen')}</Go></li>)}</ul> : <p className="muted">{T('Keine erreichbaren Vorschläge gefunden.')}</p>)
      : <Go wait={T('Suche und prüfe Adressen …')} run={async () => setIdeas((await api('POST', `/goals/${goal.id}/sources/suggest`)).sources)}>{T('Mentor nach Quellen fragen')}</Go>)}
  </div>;
}

/** Bearbeiten eines bestehenden Ziels in den Einstellungen. */
export function EditGoal({ g, save }: { g: Goal; save: (p: Partial<Goal>) => void }) {
  return <div className="stack">
    <Field label={T('Lernziel')}><input defaultValue={g.title} maxLength={120} onBlur={e => e.target.value.trim().length > 1 && save({ title: e.target.value.trim() })} /></Field>
    <Field label={T('Warum?')}><textarea rows={2} defaultValue={g.why} maxLength={500} onBlur={e => save({ why: e.target.value })} /></Field>
    <Field label={T('Termin')}><input type="date" defaultValue={g.deadline ?? ''} onBlur={e => save({ deadline: e.target.value || null })} /></Field>
    <Field label={T('Lerntage')}><Days value={g.weekdays} set={weekdays => weekdays.length && save({ weekdays })} /></Field>
    <div className="two"><Field label={T('Minuten')}><input type="number" min={3} max={240} defaultValue={g.minutes} onBlur={e => save({ minutes: Math.max(3, Math.min(240, Number(e.target.value) || 20)) })} /></Field>
      <Field label={T('Wochenziel')}><input type="number" min={1} max={7} defaultValue={g.weeklyTarget} onBlur={e => save({ weeklyTarget: Math.max(1, Math.min(7, Number(e.target.value) || 4)) })} /></Field></div>
    <Field label={T('Wenn-dann-Plan')}><input defaultValue={g.ifThen} maxLength={300} onBlur={e => save({ ifThen: e.target.value })} /></Field>
    <Switch on={g.archived} set={archived => save({ archived })} label={T('Ziel ruhen lassen')} hint={T('Bleibt gespeichert, wird aber nicht mehr geplant')} />
  </div>;
}
