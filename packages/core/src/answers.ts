export type ItemKind = 'choice' | 'cloze' | 'free';

export const normalize = (s: string): string => s.toLowerCase().trim()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/(\d),(\d)/g, '$1.$2').replace(/−/g, '-')
  .replace(/[^\p{L}\p{N}.+\-*/=<>%]+/gu, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();

/** Lücken dürfen mehrere richtige Schreibweisen haben: "Größe|Ausmaß". Freie Antworten: null. */
export function gradeLocally(item: { kind: ItemKind; answer: string }, response: string): boolean | null {
  if (item.kind === 'free') return null;
  const r = normalize(response);
  if (!r) return false;
  const accepted = item.kind === 'cloze' ? item.answer.split('|') : [item.answer];
  return accepted.some(x => normalize(x) === r);
}

const FILLER = new Set('der die das den dem des ein eine einen einem einer eines und oder ist sind war mit in im an am auf zu zum zur von vom fuer als es sich nicht wird werden dass weil um the a an of to and or is are in on for'.split(' '));
/** Ohne Satz-, Rechen- und Formatzeichen, damit auch "x=3" oder "**Wort**" auffällt. */
const words = (s: string) => normalize(s.replace(/[*_=<>/+~%]/g, ' ')).replace(/(^| )[-.]+(?= |\p{L})|[-.]+(?= |$)/gu, '$1').split(' ').filter(w => w && !FILLER.has(w));

/** Verrät der Text die Lösung? Wörtlich oder durch fast alle tragenden Wörter. */
export function leaksAnswer(text: string, answer: string): boolean {
  const t = words(text), padded = ` ${t.join(' ')} `, inText = new Set(t);
  return answer.split('|').some(part => {
    const w = words(part);
    if (!w.length) return false;
    if (padded.includes(` ${w.join(' ')} `)) return true;
    return w.length >= 4 && w.filter(x => inText.has(x)).length / w.length >= 0.75;
  });
}
