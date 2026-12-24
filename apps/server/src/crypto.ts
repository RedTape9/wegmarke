import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { Db } from './db.ts';

const COST: ScryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const scrypt = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scryptCb(pw.normalize('NFKC'), salt, 32, COST, (e, k) => e ? no(e) : ok(k)));

export const token = () => randomBytes(32).toString('base64url');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const safeEqual = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await scrypt(pw, salt)).toString('base64')}`;
}
export async function checkPassword(pw: string, stored: string) {
  const [salt, key] = stored.split(':').map(x => Buffer.from(x, 'base64'));
  return timingSafeEqual(await scrypt(pw, salt!), key!);
}

/** Notausgang für vergessene Passwörter, nur über die Befehlszeile des Betreibers. */
export async function resetPassword(db: Db, email: string): Promise<string | null> {
  const password = token().slice(0, 16), [u] = await db.q('UPDATE users SET password_hash=$2 WHERE email=$1 RETURNING id', [email.trim().toLowerCase(), await hashPassword(password)]);
  if (!u) return null;
  await db.q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  return password;
}

const keyOf = (secret: string) => createHash('sha256').update(`wegmarke:${secret}`).digest();
export function encrypt(text: string, secret: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map(b => b.toString('base64')).join('.');
}
export function decrypt(enc: string, secret: string) {
  const [iv, tag, data] = enc.split('.').map(x => Buffer.from(x, 'base64'));
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), iv!);
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(data!), d.final()]).toString('utf8');
}
