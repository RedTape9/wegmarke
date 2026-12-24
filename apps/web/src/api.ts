import { Capacitor } from '@capacitor/core';
import { T } from './i18n.ts';

export const native = Capacitor.isNativePlatform();
export const auth = {
  get token() { return localStorage.getItem('token') ?? ''; },
  get server() { return native ? localStorage.getItem('server') ?? '' : ''; },
  set(token: string) { localStorage.setItem('token', token); },
  setServer(url: string) { localStorage.setItem('server', url.trim().replace(/\/+$/, '')); },
};
export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    const form = body instanceof FormData;
    r = await fetch(`${auth.server}/api${path}`, { method, headers: { ...(auth.token ? { authorization: `Bearer ${auth.token}` } : {}), ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, 'offline', T('Keine Verbindung zum Server.')); }
  const d = await r.json().catch(() => null);
  if (!d) throw new ApiError(r.status, 'server', T('Unter dieser Adresse antwortet kein Wegmarke-Server.'));
  if (!r.ok) throw new ApiError(r.status, d.code, d.message);
  return d;
}
