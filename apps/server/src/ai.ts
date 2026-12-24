import type { z } from 'zod';
import type { Db } from './db.ts';
import { decrypt } from './crypto.ts';
import { UserError } from './errors.ts';

export const providers = {
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto' },
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest' },
} as const;
export type Provider = keyof typeof providers;
/** Vorsichtige Schätzung in US-$ je Million Tokens, falls der Anbieter keine Kosten meldet. */
const FALLBACK_PRICE = { in: 2, out: 12 };

export type Content = string | ({ type: 'text'; text: string } | { type: 'input_audio'; input_audio: { data: string; format: 'wav' } })[];
export interface Message { role: 'system' | 'user' | 'assistant'; content: Content }

export class Ai {
  constructor(private db: Db, private secret: string, private http: typeof fetch = fetch) {}

  async usage(userId: string) {
    const [u] = await this.db.q<{ usd: string; est: boolean | null }>(`SELECT coalesce(sum(cost_usd),0) AS usd, bool_or(estimated) AS est FROM ai_usage WHERE user_id=$1 AND at >= date_trunc('month', now())`, [userId]);
    return { usd: Number(u!.usd), estimated: !!u!.est };
  }

  private async config(userId: string) {
    const [c] = await this.db.q('SELECT * FROM ai_config WHERE user_id=$1', [userId]);
    if (!c) throw new UserError(409, 'ki_fehlt', 'Hinterlege zuerst in den Einstellungen einen KI-Schlüssel.');
    return { base: providers[c.provider as Provider].base, model: c.model as string, limit: Number(c.limit_usd), key: decrypt(c.key_enc, this.secret) };
  }

  async models(userId: string): Promise<string[]> {
    const c = await this.config(userId);
    const r = await this.call(`${c.base}/models`, { headers: { authorization: `Bearer ${c.key}` } });
    return ((await r.json()) as { data?: { id: string }[] }).data?.map(m => m.id.replace(/^models\//, '')).sort() ?? [];
  }

  private async call(url: string, init: RequestInit): Promise<Response> {
    let r: Response;
    try { r = await this.http(url, { ...init, signal: AbortSignal.timeout(120_000) }); }
    catch { throw new UserError(502, 'ki_weg', 'Der KI-Anbieter antwortet gerade nicht. Versuch es gleich noch einmal.'); }
    if (r.ok) return r;
    void r.body?.cancel();
    if (r.status === 401 || r.status === 403) throw new UserError(409, 'ki_schluessel', 'Der KI-Schlüssel wurde abgelehnt. Prüfe ihn in den Einstellungen.');
    if (r.status === 402) throw new UserError(409, 'ki_guthaben', 'Das Guthaben beim KI-Anbieter ist aufgebraucht.');
    if (r.status === 429) throw new UserError(429, 'ki_voll', 'Der KI-Anbieter ist gerade ausgelastet. Versuch es in einer Minute noch einmal.');
    throw new UserError(502, 'ki_fehler', `Der KI-Anbieter meldet einen Fehler (${r.status}). Vielleicht passt das gewählte Modell nicht.`);
  }

  async text(userId: string, purpose: string, messages: Message[], json = false): Promise<string> {
    const c = await this.config(userId);
    if ((await this.usage(userId)).usd >= c.limit) throw new UserError(409, 'ki_limit', 'Deine Monatsgrenze für KI-Kosten ist erreicht. Üben und Tagebuch gehen weiter.');
    const r = await this.call(`${c.base}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${c.key}`, 'content-type': 'application/json', 'x-title': 'Wegmarke' },
      body: JSON.stringify({ model: c.model, messages, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
    });
    const d = (await r.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; cost?: number } };
    const tin = d.usage?.prompt_tokens ?? 0, tout = Math.max(d.usage?.completion_tokens ?? 0, (d.usage?.total_tokens ?? 0) - tin);
    const reported = typeof d.usage?.cost === 'number';
    await this.db.q('INSERT INTO ai_usage (user_id,purpose,tokens_in,tokens_out,cost_usd,estimated) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, purpose, tin, tout, reported ? d.usage!.cost : (tin * FALLBACK_PRICE.in + tout * FALLBACK_PRICE.out) / 1e6, !reported]);
    const text = d.choices?.[0]?.message?.content?.trim();
    if (!text) throw new UserError(502, 'ki_leer', 'Die KI hat keine Antwort geliefert. Versuch es noch einmal.');
    return text;
  }

  /** Antwort muss zum Schema passen. Ein zweiter Versuch, danach eine klare Meldung und keine halben Daten. */
  async json<T>(userId: string, purpose: string, messages: Message[], schema: z.ZodType<T>): Promise<T> {
    let history = messages;
    for (let i = 0; i < 2; i++) {
      const raw = await this.text(userId, purpose, history, true);
      let problem: string;
      try {
        const parsed = schema.safeParse(JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)));
        if (parsed.success) return parsed.data;
        problem = parsed.error.issues.slice(0, 5).map(x => `${x.path.join('.')}: ${x.message}`).join('; ');
      } catch { problem = 'kein gültiges JSON'; }
      history = [...messages, { role: 'assistant', content: raw.slice(0, 8000) }, { role: 'user', content: `Das passt nicht zum verlangten Format (${problem}). Antworte noch einmal vollständig, nur mit dem JSON-Objekt.` }];
    }
    throw new UserError(502, 'ki_format', 'Die Antwort der KI war unbrauchbar. Versuch es noch einmal oder wähle ein anderes Modell.');
  }
}
