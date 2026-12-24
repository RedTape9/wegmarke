import { useEffect, useState } from 'react';
import { api, auth, native } from './api.ts';
import { T } from './i18n.ts';
import { signIn, useStore } from './store.ts';
import { Blaze, Choice, Field, Go } from './ui.tsx';

export function Auth() {
  const invite = new URLSearchParams(location.search).get('einladung') ?? '';
  const [mode, setMode] = useState<'login' | 'neu'>(invite ? 'neu' : 'login'), [setup, setSetup] = useState(false);
  const [f, set] = useState({ server: auth.server, email: '', password: '', name: '', code: invite });
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  useEffect(() => { if (!native || auth.server) api('GET', '/health').then(h => { if (h.setup) { setSetup(true); setMode('neu'); } }).catch(() => {}); }, []);
  const { pending } = useStore();
  const go = async () => {
    if (native) {
      if (!/^https:\/\//.test(f.server.trim())) throw new Error(T('Die Serveradresse muss mit https:// beginnen.'));
      auth.setServer(f.server);
    }
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const { token } = await api('POST', mode === 'neu' ? '/register' : '/login', mode === 'neu' ? { email: f.email.trim(), password: f.password, name: f.name, code: f.code.trim(), zone } : { email: f.email, password: f.password });
    history.replaceState(null, '', '/');
    await signIn(token, f.email);
  };
  return <main className="auth">
    <header><div className="trail"><Blaze marks={['gelernt']} size={44} /><Blaze marks={['mini']} size={44} /><Blaze marks={['gelernt', 'gekonnt']} size={44} /></div>
      <h1>Wegmarke</h1><p>{T('Ein Mentor, der mit dir plant, erklärt und prüft. Schritt für Schritt, in deinem Tempo.')}</p></header>
    {pending > 0 && <p className="notice">{T('Deine Anmeldung ist abgelaufen. {n} Änderungen liegen noch auf diesem Gerät und werden nach dem Anmelden übertragen.', { n: pending })}</p>}
    <form className="card" onSubmit={e => e.preventDefault()}>
      {!setup && <Choice label={T('Anmelden oder Konto anlegen')} value={mode} set={setMode} options={[['login', T('Anmelden')], ['neu', T('Konto anlegen')]]} />}
      {setup && <p><b>{T('Willkommen auf deinem eigenen Server.')}</b> {T('Das erste Konto gehört dem Betreiber. Den Einrichtungscode hast du bei der Installation festgelegt.')}</p>}
      {native && <Field label={T('Serveradresse')} hint={T('Die Adresse, unter der auch die Web-App läuft')}><input type="url" inputMode="url" placeholder="https://lernen.example.org" autoCapitalize="none" {...on('server')} /></Field>}
      {mode === 'neu' && <Field label={T('Wie soll der Mentor dich nennen?')}><input autoComplete="given-name" {...on('name')} /></Field>}
      <Field label={T('E-Mail-Adresse')}><input type="email" autoComplete="email" autoCapitalize="none" {...on('email')} /></Field>
      <Field label={T('Passwort')} hint={mode === 'neu' ? T('Mindestens 10 Zeichen') : undefined}><input type="password" autoComplete={mode === 'neu' ? 'new-password' : 'current-password'} {...on('password')} /></Field>
      {mode === 'neu' && <Field label={setup ? T('Einrichtungscode') : T('Einladungscode')}><input autoCapitalize="none" autoComplete="off" {...on('code')} /></Field>}
      <Go run={go} kind="main">{mode === 'neu' ? T('Konto anlegen') : T('Anmelden')}</Go>
    </form>
  </main>;
}
