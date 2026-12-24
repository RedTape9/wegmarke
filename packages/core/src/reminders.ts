import { addDays, weekday, type Day } from './days.ts';

export type Tone = 'ruhig' | 'locker' | 'fordernd';

/**
 * Alle Erinnerungen ab dem letzten Besuch: drei an Lerntagen, dann drei im Wochenabstand, dann Pause.
 * Jedes Öffnen der App startet die Reihe neu.
 */
export function reminderDays(lastActive: Day, weekdays: number[]): Day[] {
  const out: Day[] = [];
  for (let d = addDays(lastActive, 1); out.length < 3; d = addDays(d, 1))
    if (!weekdays.length || weekdays.includes(weekday(d))) out.push(d);
  for (let i = 1; i <= 3; i++) out.push(addDays(out[2]!, 7 * i));
  return out;
}

export function reminderText(tone: Tone, index: number, f: { goal: string; due: number }): { title: string; body: string } {
  const n = f.due === 1 ? 'Eine Frage wartet' : `${f.due} Fragen warten`;
  const q = f.due > 0 ? n : 'Ein neuer Gedanke wartet';
  const t: Record<Tone, string[]> = {
    ruhig: [`${q} auf dich. Wenn es passt, reichen ein paar Minuten.`, 'Zeit für dich und dein Thema? Drei Fragen genügen heute.', 'Dein Plan hat sich angepasst. Du kannst einfach dort weitermachen, wo du bist.', 'Ein ruhiger Neustart: drei leichte Fragen, mehr nicht.', 'Dein Ziel liegt noch bereit. Magst du kurz hineinschauen?', 'Ich melde mich jetzt erst wieder, wenn du zurückkommst. Dein Stand bleibt gespeichert.'],
    locker: [`${q}. Kaffee dazu, und los?`, 'Voller Tag? Dann nur drei Fragen, der Rest rutscht nach hinten.', 'Kurz reinschauen, eine Rätselfrage tippen, fertig.', 'Lust auf einen Neustart? Drei leichte zum Warmwerden.', 'Dein Thema fragt, wie es dir geht. Drei Minuten?', 'Ich mache jetzt Pause mit den Nachrichten. Komm vorbei, wann du magst.'],
    fordernd: [`${q}. Fang mit der ersten an, der Rest ergibt sich.`, 'Drei Fragen, drei Minuten. Das passt auch heute.', 'Du hast dir das Ziel aus gutem Grund gesetzt. Nächster Schritt: eine Frage.', 'Neustart jetzt: drei Fragen, dann bist du wieder drin.', 'Eine Einheit diese Woche ist besser als keine. Such dir den Tag aus.', 'Der nächste Schritt gehört dir. Ich bin da, sobald du loslegst.'],
  };
  return { title: f.goal, body: t[tone][index % 6]! };
}
