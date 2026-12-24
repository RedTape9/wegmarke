import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource-variable/bricolage-grotesque';
import './styles.css';
import { App as Native } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { auth, native } from './api.ts';
import { Auth } from './auth.tsx';
import { Diary } from './diary.tsx';
import { T } from './i18n.ts';
import { planReminders } from './platform.ts';
import { Calendar, Skills } from './progress.tsx';
import { Settings } from './settings.tsx';
import { setNotice, start, useStore } from './store.ts';
import { Today } from './today.tsx';
import { Icon } from './ui.tsx';
import { Unit, type Mode } from './unit.tsx';

type Tab = 'heute' | 'tagebuch' | 'kalender' | 'koennen' | 'mehr';
const tabs: [Tab, string][] = [['heute', 'Heute'], ['tagebuch', 'Tagebuch'], ['kalender', 'Kalender'], ['koennen', 'Können'], ['mehr', 'Mehr']];

function App() {
  const v = useStore(), s = v.state, [tab, setTabRaw] = useState<Tab>('heute'), [unit, setUnit] = useState<{ goal: string; mode: Mode } | null>(null);
  const setTab = (t: Tab) => { setTabRaw(t); scrollTo(0, 0); };
  const reminderKey = s && JSON.stringify([s.today, s.user.settings, s.goals.map(g => [g.title, g.weekdays, g.archived]), s.items.filter(i => i.due).length]);
  useEffect(() => { if (s) void planReminders(s); }, [reminderKey]);
  useEffect(() => {
    if (!native) return;
    const l = Native.addListener('backButton', () => { if (unit) setUnit(null); else if (tab !== 'heute') setTab('heute'); else void Native.minimizeApp(); });
    return () => { void l.then(x => x.remove()); };
  }, [unit, tab]);
  useEffect(() => { // Tipp auf die Erinnerung führt direkt in die Mini-Einheit
    if (!s || new URLSearchParams(location.search).get('start') !== 'mini') return;
    history.replaceState(null, '', '/');
    const g = s.goals.find(x => !x.archived && x.placementDone); if (g) setUnit({ goal: g.id, mode: 'mini' });
  }, [!!s]);
  if (!v.ready) return null;
  if (!auth.token) return <Auth />;
  if (!s) return <main className="auth"><p>{T('Dein Stand wird geladen …')}</p>{!v.online && <p className="error">{T('Keine Verbindung zum Server.')}</p>}</main>;
  const start = (goal: string, mode: Mode) => { setUnit({ goal, mode }); scrollTo(0, 0); };
  return <>
    {v.notice && <div className="notice" role="status"><p>{v.notice}</p><button type="button" className="link" onClick={() => setNotice('')}>{T('Verstanden')}</button></div>}
    {(!v.online || v.pending > 0) && <p className="offline" role="status">{v.online ? T('Wird übertragen …') : v.pending ? (v.pending === 1 ? T('Offline. 1 Änderung wartet auf diesem Gerät.') : T('Offline. {n} Änderungen warten auf diesem Gerät.', { n: v.pending })) : T('Offline. Üben und Tagebuch gehen weiter.')}</p>}
    {unit && s.goals.some(g => g.id === unit.goal) ? <Unit key={`${unit.goal}${JSON.stringify(unit.mode)}`} goalId={unit.goal} mode={unit.mode} close={() => { setUnit(null); setTab('heute'); }} /> : <>
      <main className="page">{tab === 'heute' ? <Today start={start} go={setTab} /> : tab === 'tagebuch' ? <Diary /> : tab === 'kalender' ? <Calendar /> : tab === 'koennen' ? <Skills start={start} /> : <Settings />}</main>
      <nav className="tabs" aria-label={T('Bereiche')}>{tabs.map(([t, l]) => <button type="button" key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}><Icon n={t} /><span>{T(l)}</span></button>)}</nav></>}
  </>;
}
if (native) void LocalNotifications.addListener('localNotificationActionPerformed', () => { location.href = '/?start=mini'; });
else if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
void start();
createRoot(document.getElementById('root')!).render(<App />);
