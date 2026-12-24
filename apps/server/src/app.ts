import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { dayInZone } from '@wegmarke/core';
import Fastify, { type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { Ai, providers, type Provider } from './ai.ts';
import { checkPassword, encrypt, hashPassword, safeEqual, sha, token } from './crypto.ts';
import { applyOp, goalFields, opSchema, settingsOf, snapshot } from './data.ts';
import type { Db } from './db.ts';
import { notFound, UserError } from './errors.ts';
import { Mentor } from './mentor.ts';
import { assertPublicUrl, reachable } from './net.ts';
import type { NewSource, Notebook } from './notebook.ts';

export interface Deps { db: Db; secret: string; setupCode: string; notebook: Notebook | null; http?: typeof fetch; pushKey?: string; webRoot?: string; log?: boolean; loginLimit?: number; trustProxy?: boolean }
declare module 'fastify' { interface FastifyRequest { userId: string; admin: boolean } }

const id = z.object({ id: z.uuid() });
const credentials = z.object({ email: z.email('Bitte gib eine gültige E-Mail-Adresse ein.').max(200).transform(e => e.toLowerCase()), password: z.string().min(10, 'Das Passwort braucht mindestens 10 Zeichen.').max(200) });
const MAX_FILE = 30 * 1024 * 1024;

export async function buildApp(d: Deps) {
  const { db, notebook } = d;
  const app = Fastify({ logger: d.log ? { redact: ['req.headers.authorization'] } : false, bodyLimit: 12 * 1024 * 1024, trustProxy: d.trustProxy ?? false });
  const ai = new Ai(db, d.secret, d.http), mentor = new Mentor(db, ai, notebook);
  const dummy = await hashPassword(token());

  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], upgradeInsecureRequests: null } }, crossOriginResourcePolicy: { policy: 'cross-origin' } });
  // Nur die Android-App ruft den Server von einer anderen Adresse aus auf. Anmeldung läuft über Token, nicht über Cookies.
  await app.register(cors, { origin: ['https://localhost', 'http://localhost', 'capacitor://localhost'], methods: ['GET', 'POST', 'PUT', 'DELETE'] });
  await app.register(rateLimit, { max: 400, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: MAX_FILE, files: 1 } });

  app.setErrorHandler((e: any, _req, reply) => {
    if (e instanceof UserError) return reply.code(e.status).send({ code: e.code, message: e.message });
    if (e instanceof z.ZodError) return reply.code(400).send({ code: 'eingabe', message: e.issues[0]?.message ?? 'Die Eingabe ist unvollständig.' });
    if (e.statusCode === 429) return reply.code(429).send({ code: 'zu_oft', message: 'Zu viele Versuche. Warte bitte eine Minute.' });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ code: 'anfrage', message: e.statusCode === 413 ? 'Die Datei ist zu groß (höchstens 30 MB).' : 'Die Anfrage war ungültig.' });
    app.log.error(e);
    return reply.code(500).send({ code: 'server', message: 'Auf dem Server ist etwas schiefgelaufen.' });
  });

  const session = async (userId: string) => {
    const t = token();
    await db.q(`INSERT INTO sessions VALUES ($1,$2, now() + interval '180 days')`, [sha(t), userId]);
    return { token: t };
  };
  const strict = { config: { rateLimit: { max: d.loginLimit ?? 10, timeWindow: '1 minute' } } };

  app.get('/api/health', async () => { await db.q('SELECT 1'); return { ok: true, app: 'wegmarke', setup: !(await db.q('SELECT 1 FROM users LIMIT 1')).length }; });

  app.post('/api/register', strict, async req => {
    const b = credentials.extend({ name: z.string().trim().max(60), code: z.string().min(1, 'Der Einladungscode fehlt.').max(200), zone: z.string().max(60).optional() }).parse(req.body);
    const hash = await hashPassword(b.password);
    return db.tx(async t => {
      await t.exec('LOCK TABLE users IN EXCLUSIVE MODE');
      const first = !(await t.q('SELECT 1 FROM users LIMIT 1')).length;
      const ok = first ? safeEqual(b.code, d.setupCode) : (await t.q('UPDATE invites SET used=true WHERE code_hash=$1 AND NOT used AND expires_at>now() RETURNING 1', [sha(b.code)])).length > 0;
      if (!ok) throw new UserError(403, 'code', first ? 'Der Einrichtungscode stimmt nicht.' : 'Der Einladungscode ist ungültig oder abgelaufen.');
      if ((await t.q('SELECT 1 FROM users WHERE email=$1', [b.email])).length) throw new UserError(409, 'vergeben', 'Mit dieser E-Mail-Adresse gibt es schon ein Konto.');
      const [u] = await t.q('INSERT INTO users (email,password_hash,is_admin,settings) VALUES ($1,$2,$3,$4) RETURNING id', [b.email, hash, first, JSON.stringify(settingsOf({ name: b.name, zone: b.zone }))]);
      const s = token();
      await t.q(`INSERT INTO sessions VALUES ($1,$2, now() + interval '180 days')`, [sha(s), u!.id]);
      return { token: s };
    });
  });

  app.post('/api/login', strict, async req => {
    const b = z.object({ email: z.string().max(200).transform(e => e.trim().toLowerCase()), password: z.string().max(200) }).parse(req.body);
    const [u] = await db.q('SELECT id,password_hash FROM users WHERE email=$1', [b.email]);
    // Auch ohne Treffer rechnen, damit die Antwortzeit nicht verrät, ob es das Konto gibt.
    if (!(await checkPassword(b.password, u?.password_hash ?? dummy)) || !u) throw new UserError(401, 'anmeldung', 'E-Mail-Adresse oder Passwort stimmt nicht.');
    return session(u.id);
  });

  await app.register(async api => {
    api.addHook('onRequest', async req => {
      const t = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const [u] = t ? await db.q('SELECT u.id, u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()', [sha(t)]) : [];
      if (!u) throw new UserError(401, 'abgemeldet', 'Bitte melde dich an.');
      req.userId = u.id; req.admin = u.is_admin;
    });
    const ownGoal = async (req: FastifyRequest) => {
      const [g] = await db.q('SELECT * FROM goals WHERE id=$1 AND user_id=$2', [id.parse(req.params).id, req.userId]);
      if (!g) throw notFound();
      return g;
    };
    const state = async (userId: string) => ({ ...(await snapshot(db, userId)), usage: await ai.usage(userId), features: { notebook: !!notebook, pushKey: d.pushKey ?? null } });

    /** Gerät schickt Änderungen und bekommt den gültigen Stand. Unzustellbares wird gemeldet, blockiert aber nichts. */
    api.post('/sync', async req => {
      const b = z.object({ ops: z.array(z.unknown()).max(500), active: z.boolean().default(false) }).parse(req.body);
      const rejected: { op: unknown; message: string }[] = [];
      for (const raw of b.ops) {
        const op = opSchema.safeParse(raw), opId = (raw as any)?.op;
        if (!op.success) { rejected.push({ op: opId, message: 'Ungültige Änderung' }); continue; }
        try { await applyOp(db, req.userId, op.data); }
        catch (e) { if (!(e instanceof UserError)) throw e; rejected.push({ op: opId, message: e.message }); }
      }
      if (b.active) {
        const [u] = await db.q('SELECT settings FROM users WHERE id=$1', [req.userId]);
        await db.q('UPDATE users SET last_active=$2 WHERE id=$1', [req.userId, dayInZone(new Date(), settingsOf(u!.settings).zone)]);
      }
      return { state: await state(req.userId), rejected };
    });

    api.post('/goals', async req => {
      const b = z.object({ id: z.uuid(), ...goalFields }).parse(req.body);
      const made = await db.q('INSERT INTO goals (id,user_id,title,why,deadline,minutes,weekdays,weekly_target,obstacle,if_then) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id',
        [b.id, req.userId, b.title, b.why, b.deadline, b.minutes, JSON.stringify(b.weekdays), b.weeklyTarget, b.obstacle, b.ifThen]);
      if (!made.length && !(await db.q('SELECT 1 FROM goals WHERE id=$1 AND user_id=$2', [b.id, req.userId])).length) throw notFound();
      return { id: b.id };
    });
    api.delete('/goals/:id', async req => {
      const g = await ownGoal(req);
      if (notebook && g.notebook_id) await notebook.deleteNotebook(g.notebook_id);
      await db.q('DELETE FROM goals WHERE id=$1 AND user_id=$2', [g.id, req.userId]);
      return { ok: true };
    });
    api.post('/goals/:id/plan', async req => { await mentor.plan(req.userId, id.parse(req.params).id); return { ok: true }; });

    const needNotebook = () => { if (!notebook) throw new UserError(409, 'quellen_aus', 'Auf diesem Server ist Open Notebook nicht eingerichtet.'); return notebook; };
    const addSource = async (req: FastifyRequest, s: NewSource) => {
      const nb = needNotebook(), g = await ownGoal(req);
      if (s.kind === 'link') await assertPublicUrl(s.url);
      let nbId = g.notebook_id as string | null;
      if (!nbId) {
        nbId = await nb.createNotebook(`Wegmarke ${g.id}`);
        const [won] = await db.q('UPDATE goals SET notebook_id=coalesce(notebook_id,$3) WHERE id=$1 AND user_id=$2 RETURNING notebook_id', [g.id, req.userId, nbId]);
        if (won!.notebook_id !== nbId) { await nb.deleteNotebook(nbId); nbId = won!.notebook_id as string; }
      }
      const remote = await nb.addSource(nbId, s);
      const [row] = await db.q('INSERT INTO sources (user_id,goal_id,remote_id,title,kind) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.userId, g.id, remote, s.title, s.kind]);
      return { id: row!.id };
    };
    api.post('/goals/:id/sources', async req => {
      const title = z.string().trim().min(1, 'Gib der Quelle einen Titel.').max(200);
      return addSource(req, z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('text'), title, text: z.string().trim().min(20, 'Der Text ist zu kurz.').max(500_000) }),
        z.object({ kind: z.literal('link'), title, url: z.string().trim().max(2000) }),
      ]).parse(req.body));
    });
    api.post('/goals/:id/files', async req => {
      const f = await req.file();
      if (!f) throw new UserError(400, 'datei', 'Es wurde keine Datei übertragen.');
      const buf = await f.toBuffer(), name = f.filename.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120) || 'datei';
      return addSource(req, { kind: 'datei', title: name, name, file: new Blob([new Uint8Array(buf)], { type: f.mimetype }) });
    });
    api.post('/goals/:id/sources/suggest', async req => {
      const g = await ownGoal(req), list = await mentor.suggestSources(req.userId, g.id);
      const live = await Promise.all(list.map(s => reachable(s.url, d.http)));
      return { sources: list.filter((_, i) => live[i]) };
    });
    api.post('/goals/:id/sources/refresh', async req => {
      const nb = needNotebook(), g = await ownGoal(req);
      for (const s of await db.q(`SELECT * FROM sources WHERE goal_id=$1 AND user_id=$2 AND status='laeuft'`, [g.id, req.userId])) await db.q('UPDATE sources SET status=$2 WHERE id=$1', [s.id, await nb.status(s.remote_id)]);
      return { sources: await db.q('SELECT id,title,kind,status FROM sources WHERE goal_id=$1 AND user_id=$2 ORDER BY created_at', [g.id, req.userId]) };
    });
    api.delete('/sources/:id', async req => {
      const [s] = await db.q('SELECT * FROM sources WHERE id=$1 AND user_id=$2', [id.parse(req.params).id, req.userId]);
      if (!s) throw notFound();
      await needNotebook().deleteSource(s.remote_id);
      await db.q('DELETE FROM sources WHERE id=$1 AND user_id=$2', [s.id, req.userId]);
      return { ok: true };
    });

    api.post('/concepts/:id/lesson', async req => { await mentor.lesson(req.userId, id.parse(req.params).id); return { ok: true }; });
    api.post('/concepts/:id/explain', async req => mentor.explain(req.userId, id.parse(req.params).id, z.object({ question: z.string().trim().min(2).max(1000) }).parse(req.body).question));
    api.post('/attempts/:id/grade', async req => mentor.grade(req.userId, id.parse(req.params).id));
    api.post('/items/:id/ask', async req => {
      const b = z.object({ question: z.string().trim().min(1).max(2000), history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(20) }).parse(req.body);
      return mentor.ask(req.userId, id.parse(req.params).id, b.question, b.history);
    });
    api.post('/diary/:id/comment', async req => { await mentor.comment(req.userId, id.parse(req.params).id); return { ok: true }; });
    api.post('/transcribe', async req => ({ text: await mentor.transcribe(req.userId, z.object({ wav: z.base64().min(100).max(11_000_000) }).parse(req.body).wav) }));

    api.put('/ai', async req => {
      const b = z.object({ provider: z.enum(Object.keys(providers) as [Provider, ...Provider[]]), key: z.string().trim().min(8).max(500).optional(), model: z.string().trim().max(120).default(''), limitUsd: z.number().min(0).max(1000) }).parse(req.body);
      const [old] = await db.q('SELECT * FROM ai_config WHERE user_id=$1', [req.userId]);
      const enc = b.key ? encrypt(b.key, d.secret) : old?.provider === b.provider ? old.key_enc : null;
      if (!enc) throw new UserError(400, 'schluessel', 'Bitte gib den Schlüssel für diesen Anbieter ein.');
      await db.q('INSERT INTO ai_config VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET provider=$2, key_enc=$3, model=$4, limit_usd=$5', [req.userId, b.provider, enc, b.model || providers[b.provider].model, b.limitUsd]);
      return { ok: true };
    });
    api.get('/ai/models', async req => ({ models: await ai.models(req.userId) }));
    api.delete('/ai', async req => { await db.q('DELETE FROM ai_config WHERE user_id=$1', [req.userId]); return { ok: true }; });

    api.put('/push', async req => {
      const sub = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(req.body);
      await assertPublicUrl(sub.endpoint);
      await db.q('INSERT INTO push_subs VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET sub=$2', [req.userId, JSON.stringify(sub)]);
      return { ok: true };
    });

    api.post('/invites', async req => {
      if (!req.admin) throw new UserError(403, 'recht', 'Nur der Betreiber kann einladen.');
      const code = token().slice(0, 16);
      await db.q(`INSERT INTO invites VALUES ($1,$2, now() + interval '14 days')`, [sha(code), req.userId]);
      return { code };
    });
    api.post('/logout', async req => { await db.q('DELETE FROM sessions WHERE token_hash=$1', [sha(req.headers.authorization!.slice(7))]); return { ok: true }; });
    api.get('/export', async req => ({ exportedAt: new Date().toISOString(), ...(await state(req.userId)) }));
    api.post('/account/password', strict, async req => {
      const b = z.object({ old: z.string().max(200), password: credentials.shape.password }).parse(req.body);
      const [u] = await db.q('SELECT password_hash FROM users WHERE id=$1', [req.userId]);
      if (!(await checkPassword(b.old, u!.password_hash))) throw new UserError(403, 'passwort', 'Das bisherige Passwort stimmt nicht.');
      await db.q('UPDATE users SET password_hash=$2 WHERE id=$1', [req.userId, await hashPassword(b.password)]);
      await db.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.userId, sha(req.headers.authorization!.slice(7))]);
      return { ok: true };
    });
    api.post('/account/delete', strict, async req => {
      const [u] = await db.q('SELECT password_hash FROM users WHERE id=$1', [req.userId]);
      if (!(await checkPassword(z.object({ password: z.string().max(200) }).parse(req.body).password, u!.password_hash))) throw new UserError(403, 'passwort', 'Das Passwort stimmt nicht.');
      // Erst die Notizbücher. Scheitert das, bleibt das Konto bestehen, damit nichts verwaist.
      if (notebook) for (const g of await db.q('SELECT notebook_id FROM goals WHERE user_id=$1 AND notebook_id IS NOT NULL', [req.userId])) await notebook.deleteNotebook(g.notebook_id);
      await db.q('DELETE FROM users WHERE id=$1', [req.userId]);
      return { ok: true };
    });
  }, { prefix: '/api' });

  if (d.webRoot && existsSync(d.webRoot)) {
    await app.register(fastifyStatic, { root: d.webRoot });
    app.setNotFoundHandler((req, reply) => req.method === 'GET' && !req.url.startsWith('/api/') ? reply.sendFile('index.html') : reply.code(404).send({ code: 'nicht_gefunden', message: 'Das wurde nicht gefunden.' }));
  }
  return app;
}
