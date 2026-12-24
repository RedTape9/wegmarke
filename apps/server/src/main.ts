import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { resetPassword, token } from './crypto.ts';
import { connect, migrate } from './db.ts';
import { Notebook } from './notebook.ts';
import { remind, setupPush } from './push.ts';

const env = process.env;
const need = (k: string) => { const v = env[k]; if (!v) { console.error(`Die Einstellung ${k} fehlt. Siehe .env.example.`); process.exit(1); } return v; };
const secret = need('APP_SECRET');
if (secret.length < 32) { console.error('APP_SECRET muss mindestens 32 Zeichen lang sein.'); process.exit(1); }

const db = await connect(need('DATABASE_URL'));
for (let i = 1; ; i++) try { await migrate(db); break; } catch (e) { if (i === 15) throw e; await new Promise(r => setTimeout(r, 2000)); }
if (process.argv[2] === 'passwort') {
  const p = await resetPassword(db, process.argv[3] ?? '');
  console.log(p ? `Neues Passwort: ${p}\nBitte nach dem Anmelden in den Einstellungen ändern.` : 'Dieses Konto gibt es nicht.');
  process.exit(p ? 0 : 1);
}
const push = await setupPush(db, env.PUSH_CONTACT || 'mailto:admin@example.com');
const setupCode = env.SETUP_CODE || token().slice(0, 12);
if (!env.SETUP_CODE && !(await db.q('SELECT 1 FROM users LIMIT 1')).length) console.log(`\nEinrichtungscode für das erste Konto: ${setupCode}\n`);

const app = await buildApp({
  db, secret, setupCode, pushKey: push.publicKey, log: true, trustProxy: env.TRUST_PROXY === 'true',
  notebook: env.OPEN_NOTEBOOK_URL ? new Notebook(env.OPEN_NOTEBOOK_URL.replace(/\/$/, ''), env.OPEN_NOTEBOOK_PASSWORD ?? '') : null,
  webRoot: env.WEB_ROOT || fileURLToPath(new URL('../../web/dist', import.meta.url)),
});
await app.listen({ port: Number(env.PORT || 3000), host: env.HOST || '0.0.0.0' });
const timer = setInterval(() => remind(db, push.send).catch(e => app.log.error(e)), 60_000);
const cleanup = setInterval(() => db.q('DELETE FROM sessions WHERE expires_at<now()').catch(() => {}), 3600_000);
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, async () => { clearInterval(timer); clearInterval(cleanup); await app.close(); process.exit(0); });
