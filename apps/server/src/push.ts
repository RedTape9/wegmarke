import { dayInZone, reminderDays, reminderText } from '@wegmarke/core';
import * as webpush from 'web-push';
import { settingsOf } from './data.ts';
import type { Db } from './db.ts';

export type Send = (sub: any, payload: string) => Promise<unknown>;

export async function setupPush(db: Db, contact: string): Promise<{ publicKey: string; send: Send }> {
  await db.q(`INSERT INTO server_config VALUES ('vapid',$1) ON CONFLICT DO NOTHING`, [JSON.stringify(webpush.generateVAPIDKeys())]);
  const keys = (await db.q(`SELECT value FROM server_config WHERE key='vapid'`))[0]!.value;
  return { publicKey: keys.publicKey, send: (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600, vapidDetails: { subject: contact, publicKey: keys.publicKey, privateKey: keys.privateKey } }) };
}

/** Schickt fällige Browser-Erinnerungen. Handy-Erinnerungen plant das Gerät selbst. */
export async function remind(db: Db, send: Send, now = new Date()): Promise<number> {
  let sent = 0;
  for (const u of await db.q(`SELECT u.*, p.sub FROM users u JOIN push_subs p ON p.user_id=u.id WHERE u.settings->>'reminderKind'='web' AND u.last_active IS NOT NULL`)) {
    const s = settingsOf(u.settings), today = dayInZone(now, s.zone);
    const time = new Intl.DateTimeFormat('de-DE', { timeZone: s.zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const goals = await db.q('SELECT * FROM goals WHERE user_id=$1 AND NOT archived ORDER BY created_at', [u.id]);
    if (!goals.length || time < s.reminderTime) continue;
    const index = reminderDays(u.last_active, [...new Set(goals.flatMap(g => g.weekdays as number[]))]).indexOf(today);
    if (index < 0 || !(await db.q('INSERT INTO push_log VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING day', [u.id, today])).length) continue;
    const [n] = await db.q('SELECT count(*)::int AS n FROM items WHERE user_id=$1 AND due<=$2', [u.id, today]);
    try { await send(u.sub, JSON.stringify(reminderText(s.tone, index, { goal: goals[0]!.title, due: Math.min(n!.n, s.maxReviews) }))); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await db.q('DELETE FROM push_subs WHERE user_id=$1', [u.id]); }
  }
  return sent;
}
