import { buildSession, gradeLocally, pickStory, stories } from '@wegmarke/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.ts';
import { Editor } from './diary.tsx';
import { T, dateText, questions } from './i18n.ts';
import type { State } from './local.ts';
import { act, catchUp, getState, sync, today, uid, useStore } from './store.ts';
import { Blaze, Choice, Go, Icon, Prose, Sources, Speak } from './ui.tsx';

type Item = State['items'][number];
export type Mode = 'voll' | 'mini' | 'einstufung' | { concept: string };

function Ask({ item, open }: { item: Item; open: boolean }) {
  const [talk, setTalk] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]), [q, setQ] = useState('');
  return <details className="ask"><summary>{T('Den Mentor fragen')}</summary>
    {talk.map((m, i) => <p key={i} className={`say ${m.role}`}>{m.text}</p>)}
    <textarea rows={2} value={q} aria-label={T('Deine Frage')} placeholder={open ? T('Was ist noch unklar?') : T('Wo hängst du? Die Lösung verrate ich nicht.')} onChange={e => setQ(e.target.value)} />
    <Go disabled={!q.trim()} run={async () => { await sync(); const r = await api('POST', `/items/${item.id}/ask`, { question: q, history: talk.slice(-10) }); setTalk([...talk, { role: 'user', text: q }, { role: 'assistant', text: r.text }]); setQ(''); }}>{T('Fragen')}</Go>
  </details>;
}

export function Question({ item, next, placement }: { item: Item; next: () => void; placement?: boolean }) {
  const { state } = useStore();
  const options = useMemo(() => item.options.map(o => [Math.random(), o] as const).sort((a, b) => a[0] - b[0]).map(o => o[1]), [item.id]);
  const [answer, setAnswer] = useState(''), [sure, setSure] = useState<number | null>(null), [help, setHelp] = useState(0), [shown, setShown] = useState<string | null>(null);
  const [out, setOut] = useState<{ id: string; ok: boolean | null; feedback: string } | null>(null), [error, setError] = useState('');
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => { top.current?.focus(); }, [item.id]);
  const closed = !!shown || out?.ok === true, live = state!.attempts.find(a => a.id === out?.id);
  const send = async (response: string, helpLevel: number) => {
    const id = uid();
    await act({ type: 'attempt', id, itemId: item.id, at: new Date().toISOString(), day: today(), response, helpLevel, confidence: sure ?? 2 });
    return id;
  };
  const check = async () => {
    setError('');
    const id = await send(answer, help), ok = gradeLocally(item, answer);
    if (placement) return next();
    if (ok !== null) return setOut({ id, ok, feedback: ok ? '' : T('Das passt noch nicht.') });
    try { await sync(); const g = await api('POST', `/attempts/${id}/grade`); setOut({ id, ok: g.correct, feedback: g.feedback }); void sync(); }
    catch (e) { setOut({ id, ok: null, feedback: T('Gespeichert. Bewertet wird die Antwort, sobald es geht.') }); setError((e as Error).message); }
  };
  const again = () => { setOut(null); setHelp(Math.min(2, help + 1)); if (item.kind === 'choice') setAnswer(''); };
  const reveal = async () => { if (out?.ok !== null) await send('', 3); setShown(item.answer.split('|')[0]!); };
  return <article className="question">
    <div className="ask-line"><h2 ref={top} tabIndex={-1}>{item.prompt}</h2><Speak text={item.prompt} /></div>
    {item.kind === 'choice' ? <div className="options" role="radiogroup" aria-label={T('Antworten')}>{options.map(o => <button type="button" role="radio" aria-checked={answer === o} disabled={!!out || closed} key={o} onClick={() => setAnswer(o)}>{o}</button>)}</div>
      : item.kind === 'cloze' ? <input className="answer" value={answer} disabled={!!out || closed} aria-label={T('Deine Antwort')} autoComplete="off" autoCapitalize="none" onChange={e => setAnswer(e.target.value)} />
        : <textarea className="answer" rows={4} value={answer} disabled={!!out || closed} aria-label={T('Deine Antwort')} placeholder={T('In deinen eigenen Worten')} onChange={e => setAnswer(e.target.value)} />}
    {help >= 1 && !closed && <div className="hint"><b>{T('Hinweis')}</b><p>{item.hint}</p></div>}
    {help >= 2 && !closed && <div className="hint"><b>{T('Erster Teilschritt')}</b><p>{item.step}</p></div>}
    {!out && !closed && <>
      <p className="label">{T('Wie sicher bist du?')}</p>
      <Choice label={T('Wie sicher bist du?')} value={sure} set={setSure} options={[[1, T('geraten')], [2, T('ziemlich')], [3, T('sicher')]]} />
      <Go kind="main" disabled={!answer.trim() || sure === null} wait={T('Wird geprüft …')} run={check}>{placement ? T('Weiter') : T('Prüfen')}</Go>
      {placement ? <button type="button" className="btn quiet" onClick={async () => { await send('', 0); next(); }}>{T('Weiß ich noch nicht')}</button> : help === 0 && <button type="button" className="btn quiet" onClick={() => setHelp(1)}>{T('Hinweis zeigen')}</button>}
    </>}
    <div aria-live="polite">
      {out && !shown && <div className={`result ${out.ok ? 'ok' : out.ok === false ? 'no' : ''}`}>
        <h3>{out.ok ? (help ? T('Geschafft, mit Hinweis.') : T('Richtig, ohne Hilfe.')) : out.ok === false ? T('Noch nicht ganz') : T('Antwort gespeichert')}</h3>
        {out.feedback && <p>{out.feedback}</p>}{error && <p className="muted small">{error}</p>}
        {out.ok && item.explanation && <p>{item.explanation}</p>}
        {out.ok === false && (live?.disputed ? <p className="muted">{T('Zählt nicht. Die Frage kommt noch einmal.')}</p> : <button type="button" className="link" onClick={() => act({ type: 'dispute', attemptId: out.id, day: today() })}>{T('Ich sehe das anders: nicht werten')}</button>)}
      </div>}
      {shown && <div className="result"><h3>{T('So geht es')}</h3><p><b>{shown}</b></p><p>{item.explanation}</p><p className="muted small">{T('Die Frage kommt bald wieder, dann ohne Hilfe.')}</p></div>}
    </div>
    {out && !closed && <div className="row">{out.ok === false && help < 2 && <button type="button" className="btn main" onClick={again}>{T('Noch einmal, mit Hinweis')}</button>}
      <button type="button" className={`btn ${out.ok === false && help < 2 ? 'quiet' : 'main'}`} onClick={reveal}>{T('Lösung zeigen')}</button></div>}
    {(closed || out?.ok === null) && <><Sources refs={item.refs} /><button type="button" className="btn main" onClick={next}>{T('Weiter')}</button></>}
    {!placement && state!.ai && <Ask item={item} open={closed} />}
  </article>;
}

function Lesson({ concept, done }: { concept: State['concepts'][number]; done: () => void }) {
  const { state } = useStore(), lesson = state!.lessons.find(l => l.conceptId === concept.id);
  const [guess, setGuess] = useState(''), [open, setOpen] = useState(false), [q, setQ] = useState(''), [reply, setReply] = useState('');
  if (!lesson) return <article className="question"><p className="eyebrow">{T('Neues Thema')}</p><h2>{concept.title}</h2><p>{concept.summary}</p>
    <Go kind="main" wait={T('Der Mentor bereitet die Lektion vor. Das dauert meist unter einer Minute.')} run={async () => { await sync(); await api('POST', `/concepts/${concept.id}/lesson`); await sync(); }}>{T('Lektion vorbereiten')}</Go></article>;
  return <article className="question lesson"><p className="eyebrow">{concept.title}</p>
    <div className="ask-line"><h2>{lesson.curiosityQuestion}</h2><Speak text={lesson.curiosityQuestion} /></div>
    {!open ? <><textarea rows={2} value={guess} aria-label={T('Dein Tipp')} placeholder={T('Tippe einfach. Falsch liegen gehört dazu.')} onChange={e => setGuess(e.target.value)} /><button type="button" className="btn main" disabled={!guess.trim()} onClick={() => setOpen(true)}>{T('Auflösen')}</button></>
      : <><div className="result"><p className="muted small">{T('Dein Tipp: {g}', { g: guess })}</p><p>{lesson.curiosityAnswer}</p></div>
        <div className="ask-line"><h3>{T('Die Idee')}</h3><Speak text={`${lesson.body}\n${lesson.keyPoint}`} /></div><Prose text={lesson.body} />
        <h3>{T('Ein Beispiel')}</h3><div className="example"><Prose text={lesson.example} /></div>
        <p className="keypoint">{lesson.keyPoint}</p><Sources refs={lesson.refs} />
        <details className="ask"><summary>{T('Etwas unklar?')}</summary>{reply && <div className="say assistant"><Prose text={reply} /></div>}<textarea rows={2} value={q} aria-label={T('Deine Frage')} onChange={e => setQ(e.target.value)} /><Go disabled={q.trim().length < 2} run={async () => { setReply((await api('POST', `/concepts/${concept.id}/explain`, { question: q })).text); setQ(''); }}>{T('Fragen')}</Go></details>
        <button type="button" className="btn main" onClick={async () => { await act({ type: 'lesson.done', lessonId: lesson.id, day: today() }); done(); }}>{T('Jetzt selbst üben')}</button></>}
  </article>;
}

type Step = { t: 'item'; id: string } | { t: 'lesson'; id: string } | { t: 'buch' } | { t: 'ende' };
export function Unit({ goalId, mode, close }: { goalId: string; mode: Mode; close: () => void }) {
  const { state } = useStore(), s = state!, goal = s.goals.find(g => g.id === goalId)!;
  const [startDay] = useState(s.today), [before] = useState(() => new Set(s.items.filter(i => i.status === 'gekonnt').map(i => i.id)));
  const [steps, setSteps] = useState<Step[]>(() => {
    const ids = new Set(s.concepts.filter(c => c.goalId === goalId).map(c => c.id)), mine = s.items.filter(i => ids.has(i.conceptId));
    if (mode === 'einstufung') return [...mine.filter(i => i.placement && !s.attempts.some(a => a.itemId === i.id)).map(i => ({ t: 'item' as const, id: i.id })), { t: 'ende' }];
    const due = buildSession(mine, s.today, mode === 'mini' ? 3 : s.user.settings.maxReviews).map(i => ({ t: 'item' as const, id: i.id }));
    const planned = typeof mode === 'object' ? mode.concept : mode === 'voll' ? s.concepts.find(c => ids.has(c.id) && !c.known && !s.lessons.find(l => l.conceptId === c.id)?.doneOn)?.id : undefined;
    if (mode === 'mini') {
      // Zu wenig fällig? Dann früher wiederholen, damit die Mini-Einheit immer möglich ist.
      const extra = mine.filter(i => i.due && i.due > s.today && !s.attempts.some(a => a.itemId === i.id && a.day === s.today)).sort((a, b) => a.due!.localeCompare(b.due!)).slice(0, 3 - due.length);
      return [...due, ...extra.map(i => ({ t: 'item' as const, id: i.id })), { t: 'buch' }, { t: 'ende' }];
    }
    return [...due, ...(planned && due.length < s.user.settings.maxReviews ? [{ t: 'lesson' as const, id: planned }] : []), { t: 'buch' }, { t: 'ende' }];
  });
  const [at, setAt] = useState(0), step = steps[at]!, count = steps.length - 1;
  const next = () => { setAt(a => a + 1); scrollTo(0, 0); };
  useEffect(() => { if (step.t === 'ende' && mode === 'einstufung' && !goal.placementDone) void act({ type: 'placement.done', goalId }); if (step.t === 'ende') void sync().then(catchUp).catch(() => {}); }, [step.t]);
  useEffect(() => { document.body.classList.add('focus'); return () => document.body.classList.remove('focus'); }, []);
  const body = () => {
    if (step.t === 'item') { const i = s.items.find(x => x.id === step.id); return i ? <Question key={`${i.id}${at}`} item={i} next={next} placement={mode === 'einstufung'} /> : <button className="btn main" onClick={next}>{T('Weiter')}</button>; }
    if (step.t === 'lesson') { const c = s.concepts.find(x => x.id === step.id)!; return <Lesson key={c.id} concept={c} done={() => { const fresh = getState().items.filter(i => i.conceptId === c.id && !i.placement && !getState().attempts.some(a => a.itemId === i.id)); setSteps(l => [...l.slice(0, at + 1), ...fresh.map(i => ({ t: 'item' as const, id: i.id })), ...l.slice(at + 1)]); next(); }} />; }
    if (step.t === 'buch') return <article className="question"><p className="eyebrow">{T('Tagebuch')}</p><h2>{T('Was kannst du jetzt, und wo hängt es noch?')}</h2><p className="muted">{T('Ein Satz reicht.')}</p><Editor goalId={goalId} saved={next} /><button type="button" className="btn quiet" onClick={next}>{T('Heute ohne Eintrag')}</button></article>;
    const unit = s.units.find(u => u.day === startDay), fresh = s.items.filter(i => i.status === 'gekonnt' && !before.has(i.id));
    const tomorrow = goal.plan.find(p => p.day > s.today && p.learning), known = s.concepts.filter(c => c.goalId === goalId && c.known).length;
    if (mode === 'einstufung') return <article className="question end"><h2>{T('Danke, jetzt weiß ich, wo wir anfangen.')}</h2><p>{known ? T('{n} Themen sitzen schon. Sie kommen nur noch zur Wiederholung.', { n: known }) : T('Wir beginnen von vorn, Schritt für Schritt.')}</p><button type="button" className="btn main" onClick={close}>{T('Zum Plan')}</button></article>;
    const lastEntry = s.diary.find(d => d.day === startDay && !d.private), comment = s.comments.filter(c => c.entryId === lastEntry?.id && c.author === 'mentor' && c.audience === 'user').at(-1);
    return <article className="question end"><Blaze size={84} marks={[...(unit ? [unit.kind === 'full' ? 'gelernt' as const : 'mini' as const] : []), ...(fresh.length ? ['gekonnt' as const] : [])]} />
      <h2>{unit ? T('Zeichen gesetzt für heute.') : T('Ein Anfang ist gemacht.')}</h2>
      {fresh.length > 0 && <p>{T('Neu gekonnt: {n}. Du wusstest es Tage später ohne Hilfe.', { n: fresh.length })}</p>}
      {!unit && <p className="muted">{T('Ab drei beantworteten Fragen zählt der Tag für dein Wochenziel.')}</p>}
      {comment && <p className="say assistant">{comment.text}</p>}
      <p>{tomorrow ? T('Nächster Schritt am {d}: {w}.', { d: dateText(tomorrow.day), w: [tomorrow.reviews ? questions(tomorrow.reviews) : '', tomorrow.conceptId ? T('ein neues Thema') : ''].filter(Boolean).join(T(' und ')) || T('Zeit für Vertiefung') }) : ''}</p>
      <button type="button" className="btn main" onClick={close}>{T('Fertig')}</button></article>;
  };
  return <main className="unit"><div className="bar"><button className="round" type="button" aria-label={T('Einheit unterbrechen')} onClick={close}><Icon n="zurueck" /></button>
    <progress max={count} value={at} aria-label={T('Fortschritt')} /><span className="muted small">{Math.min(at + 1, count)}/{count}</span></div>{body()}</main>;
}

export function StoryCard({ id, tag }: { id?: string; tag?: Parameters<typeof pickStory>[0] }) {
  const { state } = useStore();
  const [x] = useState(() => id ? stories.find(y => y.id === id) : pickStory(tag ?? 'plateau', state!.seenStories.map(y => y.id)));
  useEffect(() => { if (x && !state!.seenStories.some(y => y.id === x.id)) void act({ type: 'story.seen', storyId: x.id, day: today() }); }, [x?.id]);
  if (!x) return null;
  return <article className="story"><p className="eyebrow">{T('Wahre Geschichte')}: {x.person}</p><h3>{x.title}</h3><p>{x.text}</p><div className="row"><a href={x.source} target="_blank" rel="noreferrer">{T('Quelle')}</a><Speak text={`${x.title}. ${x.text}`} /></div></article>;
}
