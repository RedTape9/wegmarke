import type { Mark, Status } from '@wegmarke/core';
import { useState, type ReactNode } from 'react';
import { T } from './i18n.ts';
import { speak } from './platform.ts';

const paths = {
  heute: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', tagebuch: 'M6 3h11a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6', kalender: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', koennen: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  mehr: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5', mikro: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3', ton: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6', zurueck: 'M15 5l-7 7 7 7', schloss: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', plus: 'M12 5v14M5 12h14', weg: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', stift: 'M4 20l4-1L19 8l-3-3L5 16z',
};
export const Icon = ({ n }: { n: keyof typeof paths }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[n]} /></svg>;

const markNames: Record<Mark, string> = { gelernt: 'gelernt', mini: 'Mini-Einheit', gekonnt: 'neu gekonnt', zurueck: 'zurückgekommen' };
/** Wegzeichen wie an Bäumen am Wanderweg: Balken, halber Balken, Raute, Rückkehrpfeil. */
export function Blaze({ marks, size = 28 }: { marks: Mark[]; size?: number }) {
  const has = (m: Mark) => marks.includes(m), post = has('gelernt') || has('mini'), side = has('gekonnt') || has('zurueck'), x = side ? 5 : 10, mid = post ? 0 : -6;
  return <svg className="blaze" width={size} height={size} viewBox="0 0 28 28" role="img" aria-label={marks.map(m => T(markNames[m])).join(', ') || T('frei')}>
    {!marks.length && <circle cx="14" cy="14" r="2" className="b-frei" />}
    {post && <rect x={x} y="3" width="8" height="22" rx="1.5" className={has('gelernt') ? 'b-voll' : 'b-rand'} />}
    {has('mini') && <path d={`M${x} 14h8v9.5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 ${x} 23.5z`} className="b-voll" />}
    {has('gekonnt') && <path d="M20 3l5 6-5 6-5-6z" transform={`translate(${mid} ${post ? 0 : 5})`} className="b-raute" />}
    {has('zurueck') && <path d="M25 24v-3a3 3 0 0 0-3-3h-5m2.5-2.5L17 18l2.5 2.5" transform={`translate(${mid} ${post ? 0 : -6})`} className="b-pfeil" />}
  </svg>;
}
export const Legend = () => <ul className="legend">{(Object.keys(markNames) as Mark[]).map(m => <li key={m}><Blaze marks={[m]} size={22} />{T(markNames[m])}</li>)}</ul>;

const statusText: Record<Status, string> = { neu: 'noch neu', angefangen: 'in Arbeit', gekonnt: 'gekonnt', auffrischen: 'auffrischen' };
export const StatusTag = ({ s }: { s: Status }) => <span className={`tag s-${s}`}>{T(statusText[s])}</span>;

/** Kleine, sichere Teilmenge von Markdown: Absätze, Listen, fett, Code. */
export function Prose({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((p, i) => p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p);
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) {
    const l = raw.trim(), li = /^(?:[-*•]|\d+[.)])\s+(.*)/.exec(l);
    if (li) { list.push(li[1]!); continue; }
    flush();
    if (l) out.push(/^#+\s/.test(l) ? <h4 key={out.length}>{inline(l.replace(/^#+\s*/, ''))}</h4> : <p key={out.length}>{inline(l)}</p>);
  }
  flush();
  return <div className="prose">{out}</div>;
}
export const Speak = ({ text }: { text: string }) => <button type="button" className="round" aria-label={T('Vorlesen')} title={T('Vorlesen')} onClick={() => speak(text)}><Icon n="ton" /></button>;

/** Knopf, der während der Arbeit gesperrt ist und Fehler darunter zeigt. */
export function Go({ run, children, kind = '', disabled, wait }: { run: () => unknown; children: ReactNode; kind?: string; disabled?: boolean; wait?: string }) {
  const [state, set] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  return <div className="go">
    <button type="button" className={`btn ${kind}`} disabled={disabled || state.busy} aria-busy={state.busy} onClick={async () => {
      set({ busy: true, error: '' });
      try { await run(); set({ busy: false, error: '' }); } catch (e) { set({ busy: false, error: (e as Error).message }); }
    }}>{state.busy ? wait ?? T('Moment …') : children}</button>
    {state.error && <p className="error" role="alert">{state.error}</p>}
  </div>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
export const Switch = ({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) =>
  <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={e => set(e.target.checked)} /><span><b>{label}</b>{hint && <small>{hint}</small>}</span></label>;
export function Choice<V extends string | number>({ value, set, options, label }: { value: V | null; set: (v: V) => void; options: [V, string][]; label: string }) {
  return <div className="choice" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button type="button" role="radio" aria-checked={v === value} key={v} onClick={() => set(v)}>{l}</button>)}</div>;
}
export const Sources = ({ refs }: { refs: { title: string; excerpt: string }[] }) => refs.length
  ? <details className="refs"><summary>{T('Belegt aus deinen Quellen ({n})', { n: refs.length })}</summary>{refs.map((r, i) => <blockquote key={i}><b>{r.title}</b><p>{r.excerpt}</p></blockquote>)}</details>
  : <p className="muted small">{T('Nicht aus deinen Quellen belegt. Prüfe Wichtiges nach.')}</p>;
