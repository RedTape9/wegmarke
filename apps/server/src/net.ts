import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { UserError } from './errors.ts';

const blocked = new BlockList();
for (const [n, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(n, p, 'ipv4');
for (const [n, p] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(n, p, 'ipv6');
export function isPrivateIp(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return isPrivateIp(mapped);
  const v = isIP(ip);
  return v === 0 || /^::ffff:/i.test(ip) || blocked.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}

const bad = () => new UserError(400, 'link', 'Dieser Link kann nicht als Quelle verwendet werden.');
/** Verhindert, dass über Quellen-Links interne Dienste abgefragt werden. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw bad(); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw bad();
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => { throw bad(); });
  if (!ips.length || ips.some(i => isPrivateIp(i.address))) throw bad();
  return u;
}

export async function reachable(raw: string, get: typeof fetch = fetch): Promise<boolean> {
  try {
    let url = (await assertPublicUrl(raw)).href;
    for (let hop = 0; hop < 4; hop++) {
      const r = await get(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Wegmarke/0.1 (Quellenpruefung)' } });
      void r.body?.cancel();
      if (r.status < 300 || r.status >= 400) return r.ok;
      url = (await assertPublicUrl(new URL(r.headers.get('location') ?? '', url).href)).href;
    }
  } catch { /* nicht erreichbar */ }
  return false;
}
