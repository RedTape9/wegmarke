import { useEffect, useRef, useState } from 'react';
import { T, dateText } from './i18n.ts';
import type { State } from './local.ts';
import { dictate, type Dictation } from './platform.ts';
import { act, catchUp, sync, today, uid, useStore } from './store.ts';
import { Icon, Speak, Switch } from './ui.tsx';
import { StoryCard } from './unit.tsx';

type Entry = State['diary'][number];
const DRAFT = 'entwurf';
export function Editor({ entry, goalId, saved }: { entry?: Entry; goalId?: string | null; saved: () => void }) {
  const [text, setText] = useState(entry?.text ?? localStorage.getItem(DRAFT) ?? ''), [secret, setSecret] = useState(entry?.private ?? false), [dictated, setDictated] = useState(entry?.dictated ?? false);
  const [rec, setRec] = useState<Dictation | 'warten' | null>(null), [error, setError] = useState('');
  const recRef = useRef<Dictation | null>(null);
  useEffect(() => { if (!entry) localStorage.setItem(DRAFT, secret ? '' : text); }, [text, secret]);
  useEffect(() => () => recRef.current?.stop(), []);
  const toggle = async () => {
    setError('');
    if (rec && rec !== 'warten') { rec.stop(); setRec('warten'); return; }
    try {
      const d = await dictate(secret); recRef.current = d; setRec(d);
      const t = await d.text;
      if (t) { setText(old => old.trim() ? `${old.trim()} ${t}` : t); setDictated(true); } else setError(T('Ich habe nichts verstanden. Versuch es noch einmal.'));
    } catch (e) { setError((e as Error).message); }
    recRef.current = null; setRec(null);
  };
  const save = async () => {
    await act({ type: 'diary.put', id: entry?.id ?? uid(), base: entry?.version ?? 0, day: entry?.day ?? today(), text: text.trim(), private: secret, dictated, goalId: entry ? entry.goalId : goalId ?? null });
    localStorage.removeItem(DRAFT); setText(''); saved();
    void sync().then(catchUp).catch(() => {});
  };
  return <div className="editor">
    <textarea rows={5} value={text} maxLength={20000} aria-label={T('Tagebucheintrag')} placeholder={T('Schreib oder diktiere, was heute war')} onChange={e => setText(e.target.value)} />
    <div className="row"><button type="button" className={`btn quiet ${rec && rec !== 'warten' ? 'rec' : ''}`} disabled={rec === 'warten'} onClick={toggle}><Icon n="mikro" />{rec === 'warten' ? T('Schreibe auf …') : rec ? T('Aufnahme beenden') : T('Diktieren')}</button>
      <button type="button" className="btn main" disabled={!text.trim() || !!rec} onClick={save}>{T('Speichern')}</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    <Switch on={secret} set={v => { if (!rec) setSecret(v); }} label={T('Nur für mich')} hint={T('Der Mentor und die KI sehen diesen Eintrag nie.')} />
  </div>;
}

function Talk({ e, s }: { e: Entry; s: State }) {
  const [text, setText] = useState(''), all = s.comments.filter(c => c.entryId === e.id), notes = all.filter(c => c.audience === 'self');
  const [open, setOpen] = useState(false);
  return <>
    {all.filter(c => c.audience === 'user').map(c => <div key={c.id} className={`say ${c.author === 'mentor' ? 'assistant' : 'user'}`}><p>{c.text}</p>{c.author === 'mentor' && <Speak text={c.text} />}{c.storyId && <StoryCard id={c.storyId} />}</div>)}
    {notes.length > 0 && <details className="notes"><summary>{T('Notizen des Mentors für sich ({n})', { n: notes.length })}</summary>{notes.map(n => <div key={n.id} className="note"><textarea rows={2} defaultValue={n.text} aria-label={T('Notiz korrigieren')} onBlur={x => x.target.value.trim() && x.target.value !== n.text && act({ type: 'comment.edit', id: n.id, text: x.target.value })} /><button type="button" className="round" aria-label={T('Notiz löschen')} onClick={() => act({ type: 'comment.delete', id: n.id })}><Icon n="weg" /></button></div>)}</details>}
    {!e.private && (open ? <form className="reply" onSubmit={async x => { x.preventDefault(); if (!text.trim()) return; await act({ type: 'comment.add', id: uid(), entryId: e.id, text }); setText(''); setOpen(false); void sync().then(catchUp).catch(() => {}); }}><textarea rows={2} autoFocus value={text} aria-label={T('Antwort')} onChange={x => setText(x.target.value)} /><button className="btn">{T('Senden')}</button></form> : <button type="button" className="link" onClick={() => setOpen(true)}>{T('Antworten')}</button>)}
  </>;
}

export function EntryCard({ e, s }: { e: Entry; s: State }) {
  const [edit, setEdit] = useState(false);
  return <article className="entry">
    <header><h3>{dateText(e.day)}</h3>{e.private && <span className="tag"><Icon n="schloss" />{T('Nur für mich')}</span>}{e.dictated && <span className="tag"><Icon n="mikro" />{T('diktiert')}</span>}
      <span className="grow" /><button type="button" className="round" aria-label={T('Bearbeiten')} onClick={() => setEdit(!edit)}><Icon n="stift" /></button><button type="button" className="round" aria-label={T('Löschen')} onClick={() => confirm(T('Eintrag und Kommentare löschen?')) && act({ type: 'diary.delete', id: e.id })}><Icon n="weg" /></button></header>
    {e.conflictOf && <p className="warn">{T('Zweite Fassung: Dieser Eintrag wurde auf zwei Geräten geändert. Behalte, was du brauchst.')}</p>}
    {edit ? <Editor entry={e} saved={() => setEdit(false)} /> : <p className="body">{e.text}</p>}
    <Talk e={e} s={s} />
  </article>;
}

export function Diary() {
  const s = useStore().state!, [n, setN] = useState(20);
  return <><h1>{T('Tagebuch')}</h1><section className="card"><Editor goalId={s.goals.find(g => !g.archived)?.id} saved={() => {}} /></section>
    {!s.diary.length && <p className="muted">{T('Hier sammelt sich dein Weg. Der Mentor liest mit und antwortet, außer bei Einträgen „Nur für mich“.')}</p>}
    {s.diary.slice(0, n).map(e => <EntryCard key={e.id} e={e} s={s} />)}{s.diary.length > n && <button type="button" className="btn quiet" onClick={() => setN(n + 20)}>{T('Ältere zeigen')}</button>}</>;
}
