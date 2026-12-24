#!/usr/bin/env node
/**
 * Vorabtest: Lässt sich ein ChatGPT-Abo mit „Sign in with ChatGPT“ für Anfragen nutzen?
 * Grundlage: https://developers.openai.com/siwc/token-sharing-open-source/sign-in (Stand Dezember 2026)
 *
 *   node scripts/chatgpt-plus-test.mjs [modell]
 *
 * Auf einem Server ohne Bildschirm vorher vom eigenen PC aus: ssh -L 1455:127.0.0.1:1455 nutzer@server
 * Zugangsdaten werden nicht gespeichert und nicht ausgegeben, nur eine zufällige Gerätekennung bleibt liegen.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

const redirect = 'http://127.0.0.1:1455/auth/callback', resource = 'https://api.openai.com/v1', need = 'chatgpt.tokens.use.direct';
const dir = join(homedir(), '.config', 'wegmarke'), file = join(dir, 'host-id');
let host;
try { host = readFileSync(file, 'utf8').trim(); } catch { mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(file, host = `urn:uuid:${randomUUID()}`, { mode: 0o600 }); }
const rnd = () => randomBytes(32).toString('base64url'), verifier = rnd(), state = rnd();
const url = `https://auth.openai.com/api/accounts/authorize?${new URLSearchParams({
  client_id: 'dynamic_agent_client', agent_name_hint: 'Wegmarke', ext_agent_host_id: host, response_type: 'code', redirect_uri: redirect,
  scope: `openid profile email offline_access resource.invoke ${need}`, resource, state, nonce: rnd(), code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
})}`;
const fail = m => { console.error(`\nNicht geklappt: ${m}`); process.exit(1); };
const params = await new Promise(ok => {
  const s = createServer((q, r) => {
    const u = new URL(q.url, redirect);
    if (u.pathname !== '/auth/callback') { r.statusCode = 404; return r.end(); }
    if (u.searchParams.get('state') !== state) { r.statusCode = 400; return r.end('Falscher Vorgang'); }
    r.setHeader('content-type', 'text/plain; charset=utf-8'); r.end('Fertig. Du kannst dieses Fenster schließen.'); s.close(); ok(u.searchParams);
  });
  s.on('error', e => fail(`Port 1455 ist nicht frei (${e.code}).`));
  s.listen(1455, '127.0.0.1', () => console.log(`Öffne diese Adresse im Browser und melde dich an:\n\n${url}\n`));
});
if (params.get('error')) fail(`Anmeldung abgelehnt (${params.get('error')}).`);
if (!params.get('client_id')) fail('OpenAI hat keine Kennung für die App ausgestellt.');
const t = await fetch('https://auth.openai.com/api/accounts/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', client_id: params.get('client_id'), code: params.get('code'), code_verifier: verifier, redirect_uri: redirect, resource }) });
const tok = await t.json().catch(() => ({}));
if (!t.ok || !tok.access_token) fail(`Token-Tausch: HTTP ${t.status} ${tok.error ?? ''}`);
const scopes = tok.scope ?? params.get('scope') ?? '';
if (!scopes.split(' ').includes(need)) fail('Das Abo wurde nicht für Anfragen freigegeben.');
console.log('Anmeldung und Freigabe haben geklappt.');
const headers = { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' };
let model = process.argv[2];
if (!model) {
  const m = await fetch(`${resource}/models`, { headers }), ids = m.ok ? ((await m.json()).data ?? []).map(x => x.id) : [];
  if (!ids.length) fail(`Keine Modellliste (HTTP ${m.status}). Starte den Test noch einmal mit einem Modellnamen.`);
  console.log(`Verfügbare Modelle: ${ids.join(', ')}`); model = ids.find(x => /^gpt/.test(x)) ?? ids[0];
}
const a = await fetch(`${resource}/responses`, { method: 'POST', headers, body: JSON.stringify({ model, input: 'Antworte nur mit: Es klappt.' }) });
const d = await a.json().catch(() => ({}));
if (!a.ok) fail(`Anfrage mit ${model}: HTTP ${a.status} ${d.error?.message ?? ''}`);
console.log(`Antwort von ${model}: ${d.output?.flatMap(o => o.content ?? []).map(c => c.text).filter(Boolean).join(' ')}\n\nDas Abo lässt sich auf diesem Rechner nutzen.`);
