import { normalize } from '@wegmarke/core';
import { UserError } from './errors.ts';

export interface Passage { id: string; title: string; excerpt: string }
export type NewSource = { kind: 'text'; title: string; text: string } | { kind: 'link'; title: string; url: string } | { kind: 'datei'; title: string; file: Blob; name: string };

/** Einziger Zugang zu Open Notebook. Jede Suche braucht zwingend ein Notizbuch. */
export class Notebook {
  constructor(private base: string, private password: string, private http: typeof fetch = fetch) {}

  private async call(path: string, init: RequestInit = {}, okMissing = false): Promise<any> {
    let r: Response;
    try { r = await this.http(`${this.base}/api${path}`, { ...init, signal: AbortSignal.timeout(60_000), headers: { ...init.headers, ...(this.password ? { authorization: `Bearer ${this.password}` } : {}) } }); }
    catch { throw new UserError(502, 'quellen_weg', 'Die Quellenverwaltung ist gerade nicht erreichbar. Üben und Tagebuch gehen weiter.'); }
    if (r.status === 404 && okMissing) return null;
    if (!r.ok) throw Object.assign(new UserError(502, 'quellen_fehler', 'Die Quelle konnte nicht verarbeitet werden.'), { remote: r.status, detail: (await r.text()).slice(0, 300) });
    return r.json();
  }
  private post = (path: string, body: unknown) => this.call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async createNotebook(name: string): Promise<string> { return (await this.post('/notebooks', { name, description: 'Angelegt von Wegmarke' })).id; }
  deleteNotebook = (id: string) => this.call(`/notebooks/${encodeURIComponent(id)}?delete_exclusive_sources=true`, { method: 'DELETE' }, true);
  deleteSource = (id: string) => this.call(`/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);

  private async canEmbed(): Promise<boolean> {
    const d = await this.call('/models/defaults').catch(() => null);
    return !!d?.default_embedding_model;
  }

  async addSource(notebookId: string, s: NewSource): Promise<string> {
    const form = new FormData();
    const type = { text: 'text', link: 'link', datei: 'upload' }[s.kind];
    for (const [k, v] of Object.entries({ type, notebooks: JSON.stringify([notebookId]), title: s.title, embed: String(await this.canEmbed()), async_processing: 'true' })) form.set(k, v);
    if (s.kind === 'text') form.set('content', s.text);
    if (s.kind === 'link') form.set('url', s.url);
    if (s.kind === 'datei') { form.set('file', s.file, s.name); form.set('delete_source', 'true'); }
    return (await this.call('/sources', { method: 'POST', body: form })).id;
  }

  async status(sourceId: string): Promise<'laeuft' | 'bereit' | 'fehler'> {
    const s = (await this.call(`/sources/${encodeURIComponent(sourceId)}/status`, {}, true))?.status;
    return s === 'completed' ? 'bereit' : s === 'failed' || s === undefined ? 'fehler' : 'laeuft';
  }

  /** Erst Bedeutungssuche, sonst eigene Wortsuche im Volltext. So klappt es auch ohne Embedding-Modell. */
  async search(notebookId: string, sourceIds: string[], query: string, limit = 6): Promise<Passage[]> {
    if (!notebookId) throw new Error('Suche ohne Notizbuch ist nicht erlaubt');
    const d = await this.post('/search', { query, limit, notebook_id: notebookId, search_sources: true, search_notes: false, type: 'vector' }).catch(() => null);
    const found = ((d?.results ?? []) as any[]).map(x => ({ title: String(x.title ?? 'Quelle'), excerpt: [x.matches, x.content].flat().filter(v => typeof v === 'string' && v).join('\n') })).filter(p => p.excerpt);
    if (found.length) return number(found, limit);
    const docs: { title: string; text: string }[] = [];
    for (const id of sourceIds.slice(0, 20)) { const s = await this.call(`/sources/${encodeURIComponent(id)}`, {}, true); if (s?.full_text) docs.push({ title: s.title ?? 'Quelle', text: s.full_text }); }
    return rankPassages(docs, query, limit);
  }
}

const number = (p: { title: string; excerpt: string }[], limit: number): Passage[] => p.slice(0, limit).map((x, i) => ({ id: `Q${i + 1}`, title: x.title, excerpt: x.excerpt.slice(0, 1800) }));

export function rankPassages(docs: { title: string; text: string }[], query: string, limit: number): Passage[] {
  const terms = [...new Set(normalize(query).split(' ').filter(w => w.length > 3))];
  const parts = docs.flatMap(d => {
    const out: { title: string; excerpt: string }[] = [];
    let cur = '';
    for (const para of d.text.split(/\n\s*\n|(?<=[.!?])\s+(?=\p{Lu})/u)) {
      if (cur && cur.length + para.length > 1100) { out.push({ title: d.title, excerpt: cur }); cur = ''; }
      cur += (cur ? ' ' : '') + para.trim().slice(0, 1700);
    }
    return cur ? [...out, { title: d.title, excerpt: cur }] : out;
  });
  const freq = terms.map(t => parts.filter(p => normalize(p.excerpt).includes(t.slice(0, 7))).length);
  return number(parts.map(p => {
    const n = normalize(p.excerpt);
    return { p, score: terms.reduce((s, t, i) => s + (n.includes(t.slice(0, 7)) ? Math.log(1 + parts.length / freq[i]!) : 0), 0) };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.p), limit);
}
