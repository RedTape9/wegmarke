/** Startet den echten Server mit echter Datenbank und echtem Open Notebook. Nur die KI ist nachgestellt. */
import { fileURLToPath } from 'node:url';
import { buildApp } from '../apps/server/src/app.ts';
import { connect, migrate } from '../apps/server/src/db.ts';
import { Notebook } from '../apps/server/src/notebook.ts';
import { setupPush } from '../apps/server/src/push.ts';

const q = (kind: string, prompt: string, answer: string, o: object = {}) => ({ kind, prompt, options: [], answer, rubric: '', explanation: 'So folgt es direkt aus der Definition.', hint: 'Überleg, was sich ändert, wenn ein einzelner Wert sehr groß wird.', step: 'Sortiere die Werte zuerst nach Größe.', quelle: 'Q1', ...o });
const topics = ['Mittelwert und Median', 'Streuung', 'Häufigkeiten', 'Wahrscheinlichkeit', 'Normalverteilung'];
const plan = { concepts: topics.map((title, i) => ({ title, summary: `Du kannst ${title} erklären und berechnen.`, question: q(i % 2 ? 'cloze' : 'choice', i % 2 ? `Wie heißt das Maß Nummer ${i}?` : `Was beschreibt „${title}“ am besten?`, i % 2 ? `Maß ${i}` : 'Eine Zusammenfassung vieler Werte', { options: i % 2 ? [] : ['Eine Zusammenfassung vieler Werte', 'Eine Messmethode', 'Einen Rechenfehler', 'Eine Umfrage'] }) })) };
const lesson = { curiosityQuestion: 'In einer Bar sitzen zehn Leute mit je 30.000 € Jahreslohn. Ein Milliardär kommt herein. Wie ändert sich das „typische“ Einkommen?', curiosityAnswer: 'Der Mittelwert springt in die Millionen, der Median bleibt bei 30.000 €.', body: 'Der **Mittelwert** verteilt die Summe gleichmäßig auf alle. Deshalb zieht ein einzelner extremer Wert ihn mit.\n\nDer **Median** ist der Wert in der Mitte der sortierten Reihe:\n- Hälfte darunter\n- Hälfte darüber\n\nEin Ausreißer verschiebt ihn kaum.', example: 'Werte: 2, 3, 3, 4, 38\n\nMittelwert: 50 : 5 = **10**. Median: sortiert steht **3** in der Mitte.', keyPoint: 'Bei Ausreißern beschreibt der Median das Typische besser.', quellen: ['Q1'],
  items: [q('cloze', 'Werte: 1, 2, 9. Wie groß ist der Median?', '2|zwei'), q('choice', 'Was verändert ein einzelner extremer Wert stark?', 'den Mittelwert', { options: ['den Mittelwert', 'den Median', 'beide gleich', 'keinen von beiden'] }), q('free', 'Warum nennt man bei Mietpreisen oft den Median?', 'Weil wenige sehr teure Wohnungen den Durchschnitt nach oben ziehen')] };
const seenByAi: string[] = [];
const http = (async (url: any, init: any) => {
  const u = String(url);
  if (u.includes('/models') && u.includes('openrouter')) return Response.json({ data: [{ id: 'beispiel/modell' }] });
  if (!u.endsWith('/chat/completions')) return fetch(url, init);
  seenByAi.push(init.body);
  const m = JSON.parse(init.body).messages, task = String(m[0].content), user = String(m.at(-1).content);
  const say = task.includes('Einstufungsfrage') ? plan : task.includes('kurze Lektion') ? lesson
    : task.includes('Bewerte eine freie Antwort') ? (/teuer|teure|ausreißer/i.test(/<antwort>([\s\S]*)<\/antwort>/.exec(user)![1]!) ? { correct: true, feedback: 'Genau, die wenigen teuren Wohnungen sind der Knackpunkt.' } : { correct: false, feedback: 'Du nennst den Median, aber noch nicht den Grund. Was machen einzelne Extreme?', misconception: 'Median ist genauer' })
      : task.includes('Tagebucheintrag') ? { comment: 'Median und Mittelwert hast du heute auseinandergehalten, das war der schwierige Teil. Morgen reicht eine kurze Wiederholung.', noteToSelf: 'Verwechselt anfangs Median und Mittelwert. In drei Tagen mit neuen Zahlen testen.', story: 'fehler' } : 'Was passiert mit der Summe, wenn ein Wert riesig wird?';
  await new Promise(r => setTimeout(r, 150));
  return Response.json({ choices: [{ message: { content: typeof say === 'string' ? say : JSON.stringify(say) } }], usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.002 } });
}) as typeof fetch;

export async function startServer(databaseUrl: string, notebookUrl: string, notebookPassword: string, port = 3100) {
  const db = await connect(databaseUrl);
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db);
  const push = await setupPush(db, 'mailto:test@example.org');
  const app = await buildApp({ db, secret: 'e2e'.repeat(12), setupCode: 'START-1234', notebook: new Notebook(notebookUrl, notebookPassword, http), http, pushKey: push.publicKey, webRoot: fileURLToPath(new URL('../apps/web/dist', import.meta.url)) });
  await app.listen({ port, host: '127.0.0.1' });
  return { db, app, seenByAi, url: `http://localhost:${port}` };
}
