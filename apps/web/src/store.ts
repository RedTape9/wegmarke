import { dayInZone } from '@wegmarke/core';
import Dexie, { type Table } from 'dexie';
import { useSyncExternalStore } from 'react';
import { api, ApiError, auth } from './api.ts';
import { project, type Op, type State } from './local.ts';

class Local extends Dexie {
  kv!: Table<{ key: string; value: unknown }, string>;
  outbox!: Table<{ seq?: number; op: Op }, number>;
  constructor() { super('wegmarke'); this.version(1).stores({ kv: 'key', outbox: '++seq' }); }
}
const local = new Local();
interface View { ready: boolean; state: State | null; pending: number; online: boolean; notice: string }
let base: State | null = null, queue: { seq?: number; op: Op }[] = [], view: View = { ready: false, state: null, pending: 0, online: true, notice: '' };
const listeners = new Set<() => void>();
const publish = (patch: Partial<View> = {}) => {
  view = { ...view, ...patch, pending: queue.length, state: base ? project(base, queue.map(q => q.op)) : null };
  listeners.forEach(l => l());
};
export const useStore = () => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => view);
export const getState = () => view.state!;
export const setNotice = (notice: string) => publish({ notice });
export const uid = () => crypto.randomUUID();
export const today = () => dayInZone(new Date(), view.state?.user.settings.zone ?? 'Europe/Berlin');

type Bare<T> = T extends unknown ? Omit<T, 'op'> : never;
/** Merkt Änderungen dauerhaft auf dem Gerät vor und überträgt sie, sobald es geht. */
export async function act(...ops: Bare<Op>[]) {
  for (const o of ops) {
    const row = { op: { ...o, op: uid() } as Op };
    const seq = await local.outbox.add(row);
    queue = [...queue, { ...row, seq }];
  }
  publish();
  void sync().catch(() => {});
}

let running: Promise<void> | null = null, again = false;
export function sync(active = false): Promise<void> {
  if (running) { again = true; return running; }
  return running = (async () => {
    try {
      do {
        again = false;
        const batch = queue.slice(0, 500);
        const r = await api<{ state: State; rejected: { message: string }[] }>('POST', '/sync', { ops: batch.map(b => b.op), active });
        await local.transaction('rw', local.kv, local.outbox, async () => { await local.kv.put({ key: 'state', value: r.state }); await local.outbox.bulkDelete(batch.map(b => b.seq!)); });
        const done = new Set(batch.map(b => b.seq));
        queue = queue.filter(q => !done.has(q.seq)); base = r.state;
        publish({ online: true, ...(r.rejected.length ? { notice: r.rejected[0]!.message } : {}) });
      } while (again || queue.length);
    } catch (e) {
      // Anmeldung abgelaufen: Daten und vorgemerkte Änderungen bleiben auf dem Gerät.
      if (e instanceof ApiError && e.status === 401) { localStorage.removeItem('token'); publish({ notice: '' }); }
      else publish({ online: !(e instanceof ApiError && e.status === 0) });
      throw e;
    } finally { running = null; }
  })();
}

const busy = new Set<string>();
/** Was die KI nachträglich erledigen kann: offene Bewertungen und Kommentare zu frischen Einträgen. */
export async function catchUp() {
  const s = view.state;
  if (!s?.ai || !view.online || queue.length) return;
  const since = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10), jobs: string[] = [];
  for (const a of s.attempts) if (a.correct === null && !a.disputed) jobs.push(`/attempts/${a.id}/grade`);
  if (s.user.settings.mentorReadsDiary) for (const d of s.diary) {
    const talk = s.comments.filter(c => c.entryId === d.id && c.audience === 'user');
    if (!d.private && d.day >= since && talk.at(-1)?.author !== 'mentor') jobs.push(`/diary/${d.id}/comment`);
  }
  const key = (j: string) => `${j}:${s.comments.length}`, todo = jobs.filter(j => !busy.has(key(j)));
  todo.forEach(j => busy.add(key(j)));
  let changed = false;
  for (const j of todo) try { await api('POST', j); changed = true; } catch (e) { if (e instanceof ApiError && e.status === 0) busy.delete(key(j)); else if (e instanceof ApiError && e.code.startsWith('ki_')) { publish({ notice: e.message }); break; } }
  if (changed) await sync();
}

export async function start() {
  base = ((await local.kv.get('state'))?.value as State) ?? null;
  queue = await local.outbox.orderBy('seq').toArray();
  publish({ ready: true });
  if (auth.token) await refresh();
}
export const refresh = () => sync(true).then(catchUp).catch(() => {});
export async function signIn(token: string, email: string) {
  // Ein anderes Konto darf nie die Einträge des vorigen übertragen bekommen.
  if (base ? base.user.email !== email.trim().toLowerCase() : queue.length) await signOut();
  auth.set(token);
  await sync(true);
}
export async function signOut() {
  localStorage.removeItem('token');
  base = null; queue = [];
  await Promise.all([local.kv.clear(), local.outbox.clear()]);
  publish();
}
addEventListener('online', () => void refresh());
document.addEventListener('visibilitychange', () => { if (!document.hidden && auth.token) void refresh(); });
