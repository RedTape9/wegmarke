import type { Tone } from '@wegmarke/core';
import { useState } from 'react';
import { api, auth, native } from './api.ts';
import { EditGoal, SourceList } from './goal.tsx';
import { T } from './i18n.ts';
import { deviceId, enableReminders, saveFile } from './platform.ts';
import { act, signOut, sync, useStore } from './store.ts';
import { Choice, Field, Go, Switch } from './ui.tsx';

const help = { openrouter: ['https://openrouter.ai/keys', 'Viele Modelle über ein Konto. Meldet die genauen Kosten.'], gemini: ['https://aistudio.google.com/apikey', 'Direkt bei Google. In der EU bitte einen Schlüssel mit aktivierter Abrechnung nutzen, dann verwendet Google deine Texte nicht zur Produktverbesserung.'] } as const;
function AiSettings() {
  const s = useStore().state!, [p, setP] = useState<'openrouter' | 'gemini'>((s.ai?.provider as 'gemini') ?? 'openrouter'), [key, setKey] = useState(''), [model, setModel] = useState(s.ai?.model ?? ''), [limit, setLimit] = useState(String(s.ai?.limitUsd ?? 5)), [models, setModels] = useState<string[]>([]), [ok, setOk] = useState(false);
  const same = s.ai?.provider === p, save = async () => { await api('PUT', '/ai', { provider: p, ...(key ? { key } : {}), model: same ? model : '', limitUsd: Number(limit.replace(',', '.')) || 0 }); setKey(''); await sync(); const m = (await api('GET', '/ai/models')).models; setModels(m); if (!same) setModel(''); setOk(true); };
  return <div className="stack"><Choice label={T('KI-Anbieter')} value={p} set={v => { setP(v); setOk(false); setModels([]); }} options={[['openrouter', 'OpenRouter'], ['gemini', 'Gemini']]} />
    <p className="muted small">{T(help[p][1])} <a href={help[p][0]} target="_blank" rel="noreferrer">{T('Schlüssel holen')}</a></p>
    <Field label={T('Schlüssel')} hint={T('Wird verschlüsselt auf deinem Server gespeichert.')}><input type="password" autoComplete="off" value={key} placeholder={same ? T('gespeichert') : ''} onChange={e => setKey(e.target.value)} /></Field>
    {same && <Field label={T('Modell')} hint={T('Leer lassen für die Empfehlung. Zum Diktieren im Browser muss das Modell Audio verstehen.')}><input list="modelle" value={model} placeholder={s.ai?.model} autoCapitalize="none" onChange={e => setModel(e.target.value)} /><datalist id="modelle">{models.map(m => <option key={m} value={m} />)}</datalist></Field>}
    <Field label={T('Monatsgrenze in US-Dollar')} hint={T('Diesen Monat: {u} $', { u: s.usage.usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }) + (s.usage.estimated ? T(' (geschätzt)') : '')}><input inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} /></Field>
    <Go kind="main" disabled={!key && !same} wait={T('Verbindung wird geprüft …')} run={save}>{T('Speichern und prüfen')}</Go>{ok && <p className="fine" role="status">{T('Verbunden.')}</p>}
    {s.ai && <button type="button" className="link" onClick={() => confirm(T('KI-Schlüssel entfernen?')) && api('DELETE', '/ai').then(() => sync()).catch(e => alert(e.message))}>{T('KI trennen')}</button>}</div>;
}

export function Settings() {
  const s = useStore().state!, x = s.user.settings, patch = (p: Partial<typeof x>) => void act({ type: 'settings', patch: p }), here = x.reminderDevice === deviceId;
  const [invite, setInvite] = useState(''), [pw, setPw] = useState(''), [np, setNp] = useState({ old: '', password: '', ok: false });
  return <><h1>{T('Einstellungen')}</h1>
    <section className="card"><h2>{T('Mentor')}</h2><div className="stack"><Field label={T('Dein Name')}><input defaultValue={x.name} maxLength={60} onBlur={e => patch({ name: e.target.value })} /></Field>
      <Field label={T('Ton')}><Choice<Tone> label={T('Ton')} value={x.tone} set={tone => patch({ tone })} options={[['ruhig', T('ruhig')], ['locker', T('locker')], ['fordernd', T('fordernd')]]} /></Field>
      <Switch on={x.mentorReadsDiary} set={mentorReadsDiary => patch({ mentorReadsDiary })} label={T('Mentor darf das Tagebuch lesen')} hint={T('Einträge „Nur für mich“ sind immer ausgenommen.')} />
      <Field label={T('Höchstens so viele Wiederholungen am Tag')}><input type="number" min={3} max={50} defaultValue={x.maxReviews} onBlur={e => patch({ maxReviews: Math.max(3, Math.min(50, Number(e.target.value) || 15)) })} /></Field></div></section>
    <section className="card"><h2>{T('Künstliche Intelligenz')}</h2><AiSettings /></section>
    <section className="card"><h2>{T('Erinnerungen')}</h2><p className="muted">{T('Höchstens eine am Tag. Wenn du nicht reagierst, werden es weniger, nicht mehr.')}</p>
      <Field label={T('Uhrzeit')}><input type="time" defaultValue={x.reminderTime} onBlur={e => /^\d\d:\d\d$/.test(e.target.value) && patch({ reminderTime: e.target.value })} /></Field>
      {here ? <><p className="fine">{T('Dieses Gerät erinnert dich.')}</p><button type="button" className="btn quiet" onClick={() => patch({ reminderDevice: null, reminderKind: null })}>{T('Ausschalten')}</button></> : <><p>{x.reminderDevice ? T('Zurzeit erinnert dich ein anderes Gerät.') : T('Erinnerungen sind aus.')}</p><Go run={async () => { const reminderKind = await enableReminders(s); patch({ reminderKind, reminderDevice: deviceId }); }}>{T('Dieses Gerät erinnern lassen')}</Go></>}</section>
    <section className="card"><h2>{T('Lernziele')}</h2>{s.goals.map(g => <details key={g.id} className="edit"><summary>{g.title}{g.archived ? ` (${T('ruht')})` : ''}</summary><EditGoal g={g} save={p => void act({ type: 'goal.patch', id: g.id, patch: p })} /><h3>{T('Quellen')}</h3><SourceList goal={g} s={s} />
      <button type="button" className="link danger" onClick={() => confirm(T('„{t}“ mit allen Lektionen, Antworten und Quellen endgültig löschen?', { t: g.title })) && api('DELETE', `/goals/${g.id}`).then(() => sync()).catch(e => alert(e.message))}>{T('Ziel löschen')}</button></details>)}</section>
    {s.user.isAdmin && <section className="card"><h2>{T('Jemanden einladen')}</h2><p className="muted">{T('Der Link gilt einmal und 14 Tage lang.')}</p>{invite && <p className="code">{invite}</p>}<Go run={async () => setInvite(`${native ? auth.server : location.origin}/?einladung=${(await api('POST', '/invites')).code}`)}>{T('Einladungslink erstellen')}</Go></section>}
    <section className="card"><h2>{T('Deine Daten')}</h2><p className="muted">{s.user.email}</p><Go run={async () => saveFile('wegmarke-daten.json', JSON.stringify(await api('GET', '/export'), null, 2), 'application/json')}>{T('Alle Daten herunterladen')}</Go>
      <Go run={async () => { await sync().catch(() => { throw new Error(T('Gerade offline. Melde dich später ab, sonst gehen Änderungen verloren.')); }); await api('POST', '/logout').catch(() => {}); await signOut(); }}>{T('Abmelden')}</Go>
      <details className="edit"><summary>{T('Passwort ändern')}</summary><Field label={T('Bisheriges Passwort')}><input type="password" autoComplete="current-password" value={np.old} onChange={e => setNp({ ...np, old: e.target.value })} /></Field><Field label={T('Neues Passwort')} hint={T('Mindestens 10 Zeichen. Andere Geräte werden abgemeldet.')}><input type="password" autoComplete="new-password" value={np.password} onChange={e => setNp({ ...np, password: e.target.value })} /></Field><Go disabled={!np.old || np.password.length < 10} run={async () => { await api('POST', '/account/password', { old: np.old, password: np.password }); setNp({ old: '', password: '', ok: true }); }}>{T('Passwort ändern')}</Go>{np.ok && <p className="fine" role="status">{T('Geändert.')}</p>}</details>
      <details className="edit"><summary>{T('Konto löschen')}</summary><p>{T('Löscht alles endgültig: Ziele, Antworten, Tagebuch und Quellen.')}</p><Field label={T('Passwort zur Bestätigung')}><input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field><Go kind="danger" disabled={!pw} run={async () => { await api('POST', '/account/delete', { password: pw }); await signOut(); }}>{T('Konto endgültig löschen')}</Go></details></section>
    <p className="muted small">{T('Wegmarke ist freie Software (MIT-Lizenz). KI-Antworten können falsch sein. Kein Ersatz für ärztliche, rechtliche oder psychologische Beratung.')}</p></>;
}
