import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.ts';
import { migrate, type Db } from '../src/db.ts';
import { Notebook } from '../src/notebook.ts';

export async function testDb(): Promise<Db> {
  const pg = new PGlite();
  const wrap = (c: { query: PGlite['query']; exec: PGlite['exec'] }): Db => {
    const self: Db = { q: async (s, p = []) => (await c.query(s, p as any[])).rows as any, exec: s => c.exec(s), tx: f => f(self) };
    return self;
  };
  const db: Db = { ...wrap(pg), tx: f => pg.transaction(t => f(wrap(t as any))) as any };
  await migrate(db);
  return db;
}

/** Stellt KI-Anbieter und Open Notebook dar und merkt sich jede Anfrage. */
export class FakeWorld {
  ai: string[] = [];
  answers: (string | object)[] = [];
  reply: ((body: any) => string | object) | null = null;
  cost: number | undefined = 0.001;
  status = 200;
  notebooks = new Map<string, string[]>();
  sources = new Map<string, { title: string; text: string }>();
  searches: any[] = [];
  notebookDown = false;
  http = (async (url: any, init: any = {}) => {
    const u = String(url), json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    if (u.endsWith('/chat/completions')) {
      this.ai.push(String(init.body));
      if (this.status !== 200) return json({}, this.status);
      const next = this.reply ? this.reply(JSON.parse(init.body)) : this.answers.shift() ?? '';
      return json({ choices: [{ message: { content: typeof next === 'string' ? next : JSON.stringify(next) } }], usage: { prompt_tokens: 1000, completion_tokens: 100, cost: this.cost } });
    }
    if (!u.startsWith('http://notebook')) return new Response('', { status: 200 });
    if (this.notebookDown) throw new Error('weg');
    const path = decodeURIComponent(new URL(u).pathname.replace('/api', '')), m = init.method ?? 'GET';
    if (path === '/models/defaults') return json({ default_embedding_model: null });
    if (path === '/notebooks' && m === 'POST') { const id = `notebook:${this.notebooks.size + 1}`; this.notebooks.set(id, []); return json({ id }); }
    if (path.startsWith('/notebooks/') && m === 'DELETE') { this.notebooks.delete(path.slice(11)); return json({}); }
    if (path === '/sources' && m === 'POST') { const f = init.body as FormData, id = `source:${this.sources.size + 1}`; this.sources.set(id, { title: String(f.get('title')), text: String(f.get('content') ?? f.get('url') ?? '') }); this.notebooks.get(JSON.parse(String(f.get('notebooks')))[0])!.push(id); return json({ id }); }
    if (path.endsWith('/status')) return json({ status: 'completed' });
    if (path.startsWith('/sources/') && m === 'DELETE') { this.sources.delete(path.slice(9)); return json({}); }
    if (path.startsWith('/sources/')) { const s = this.sources.get(path.slice(9)); return s ? json({ title: s.title, full_text: s.text }) : json({}, 404); }
    if (path === '/search') { this.searches.push(JSON.parse(init.body)); return json({ detail: 'kein Embedding' }, 400); }
    return json({}, 404);
  }) as typeof fetch;
}

export async function setup(withNotebook = true) {
  const db = await testDb(), world = new FakeWorld();
  const app = await buildApp({ db, secret: 'x'.repeat(40), setupCode: 'START', notebook: withNotebook ? new Notebook('http://notebook', 'geheim', world.http) : null, http: world.http, loginLimit: 1000 });
  const client = (token = '') => async (method: string, url: string, payload?: object) => {
    const r = await app.inject({ method: method as any, url: `/api${url}`, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() };
  };
  const register = async (email: string, code: string) => {
    const r = await client()('POST', '/register', { email, password: 'sehr-geheim-1', name: 'Test', code });
    if (r.status !== 200) throw new Error(r.body.message);
    return client(r.body.token);
  };
  const anna = await register('anna@example.org', 'START');
  await anna('PUT', '/ai', { provider: 'openrouter', key: 'sk-test-123456', limitUsd: 5 });
  return { db, world, app, client, register, anna };
}
export type Client = Awaited<ReturnType<typeof setup>>['anna'];

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
export const op = (type: string, rest: object) => ({ type, op: randomUUID(), ...rest });
export const item = (o: object = {}) => ({ kind: 'cloze', prompt: 'Wie heißt das Kraftwerk der Zelle?', options: [], answer: 'Mitochondrium', rubric: '', explanation: 'Es liefert ATP.', hint: 'Denk an Energie.', step: 'Es ist ein Organell.', quelle: 'Q1', ...o });
export const planReply = { concepts: ['Zelle', 'Kern', 'Membran'].map((title, i) => ({ title, summary: `${title} erklären`, question: item({ prompt: `Einstufung ${i}`, answer: `Loesung${i}` }) })) };
export const lessonReply = { curiosityQuestion: 'Was treibt dich an?', curiosityAnswer: 'ATP', body: 'Text', example: 'Beispiel', keyPoint: 'Merke', quellen: ['Q1', 'Q9'], items: [item(), item({ kind: 'choice', prompt: 'Welche?', options: ['A1', 'B1', 'C1', 'D1'], answer: 'B1' }), item({ kind: 'free', prompt: 'Erkläre die Aufgabe der Zellmembran in deinen Worten', answer: 'Die Membran grenzt die Zelle ab und steuert den Stoffaustausch', hint: 'Sie grenzt die Zelle ab und steuert Stoffaustausch der Membran' })] };
export const goalInput = (id: string) => ({ id, title: 'Biologie', why: 'Prüfung', deadline: null, minutes: 20, weekdays: [0, 1, 2, 3, 4, 5, 6], weeklyTarget: 4, obstacle: 'müde', ifThen: 'Wenn Kaffee, dann drei Fragen' });

export async function withLesson(s: Awaited<ReturnType<typeof setup>>) {
  const goalId = randomUUID();
  await s.anna('POST', '/goals', goalInput(goalId));
  s.world.answers.push(planReply);
  await s.anna('POST', `/goals/${goalId}/plan`);
  let st = (await s.anna('POST', '/sync', { ops: [] })).body.state;
  s.world.answers.push(lessonReply);
  await s.anna('POST', `/concepts/${st.concepts[0].id}/lesson`);
  st = (await s.anna('POST', '/sync', { ops: [] })).body.state;
  const items = st.items.filter((i: any) => i.conceptId === st.concepts[0].id && !i.placement);
  return { goalId, conceptId: st.concepts[0].id as string, items, state: st };
}
export const attempt = (itemId: string, response: string, o: object = {}) => op('attempt', { id: randomUUID(), itemId, at: new Date().toISOString(), day: today(), response, helpLevel: 0, confidence: 2, ...o });
