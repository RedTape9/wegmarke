import { chromium, type Page } from 'playwright-core';
import assert from 'node:assert/strict';
import { startServer } from './server.mts';

const { DB_URL, NB_URL, NB_PW = '', CHROME = '/usr/bin/google-chrome' } = process.env;
const s = await startServer(DB_URL!, NB_URL!, NB_PW);
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', hasTouch: true, isMobile: true });
const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark' });
const problems: string[] = [];
const watch = (p: Page, n: string) => { p.on('pageerror', e => problems.push(`${n}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) problems.push(`${n}: ${m.text()}`); }); p.on('dialog', d => void d.accept()); return p; };
const phone = watch(await phoneCtx.newPage(), 'Handy'), desk = watch(await deskCtx.newPage(), 'Browser');
const shot = async (p: Page, n: string) => { await p.waitForTimeout(250); await p.screenshot({ path: `e2e/bilder/${n}.png` }); const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) problems.push(`${n}: ${wide}px zu breit`); };
const b = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: typeof name === 'string' });
const step = (t: string) => console.log('✓', t);
phone.setDefaultTimeout(15000); desk.setDefaultTimeout(15000);

await phone.goto(s.url); await phone.getByText('Willkommen auf deinem eigenen Server.').waitFor(); await shot(phone, '01-konto');
await phone.getByLabel('Wie soll der Mentor dich nennen?').fill('Sam'); await phone.getByLabel('E-Mail-Adresse').fill('sam@example.org'); await phone.getByLabel('Passwort').fill('lernen-lernen'); await phone.getByLabel('Einrichtungscode').fill('START-1234');
await b(phone, 'Konto anlegen').click();
await phone.getByLabel('Lernziel').fill('Statistik 1 für die Klausur'); await shot(phone, '02-ziel'); await b(phone, 'Weiter').click();
await phone.getByLabel('Grund').fill('Ich will mein Studium abschließen.'); await b(phone, 'Weiter').click(); await b(phone, 'Überspringen').click();
for (const d of ['Mi', 'Fr', 'So']) if (await b(phone, d).getAttribute('aria-pressed') === 'false') await b(phone, d).click(); 
await shot(phone, '03-woche'); await b(phone, 'Weiter').click(); await phone.getByLabel('Hindernis').fill('Abends bin ich müde'); await b(phone, 'Weiter').click(); await phone.getByLabel('Wenn-dann-Plan').fill('Wenn der Kaffee läuft, mache ich drei Fragen.'); await b(phone, 'Ziel festhalten').click();
step('Konto und Lernziel angelegt');

await b(phone, 'KI verbinden').click(); await phone.getByLabel('Schlüssel').fill('sk-or-beispiel-123'); await b(phone, 'Speichern und prüfen').click(); await phone.getByText('Verbunden.').waitFor(); await shot(phone, '04-einstellungen');
await b(phone, 'Heute').click(); await phone.getByRole('radio', { name: 'Text' }).click(); await phone.getByLabel('Titel').fill('Skript Kapitel 1');
await phone.getByLabel('Text', { exact: true }).fill('Der Median ist der mittlere Wert einer sortierten Reihe. Der Mittelwert reagiert stark auf Ausreißer.\n\nDie Streuung beschreibt, wie weit Werte auseinanderliegen.'); await b(phone, 'Text hinzufügen').click();
await phone.getByText('bereit', { exact: true }).waitFor({ timeout: 60000 }); await shot(phone, '05-quellen'); step('Quelle im echten Open Notebook eingelesen');
await b(phone, 'Plan erstellen').click(); await b(phone, 'Einstufung starten').click();
for (let i = 0; i < 5; i++) await b(phone, 'Weiß ich noch nicht').click();
await phone.getByText('Danke, jetzt weiß ich').waitFor(); await b(phone, 'Zum Plan').click(); await shot(phone, '06-heute'); step('Plan und Einstufung');

await b(phone, 'Einheit starten').click();
if (await phone.getByText('Neues Thema').count() === 0) for (let i = 0; i < 9 && await phone.getByText('Neues Thema').count() === 0; i++) await phone.waitForTimeout(100);
await b(phone, 'Lektion vorbereiten').click(); await phone.getByLabel('Dein Tipp').fill('Es verdoppelt sich'); await shot(phone, '07-raetsel'); await b(phone, 'Auflösen').click(); await phone.getByText('Belegt aus deinen Quellen').first().waitFor(); await phone.screenshot({ path: 'e2e/bilder/08-lektion.png', fullPage: true });
await b(phone, 'Jetzt selbst üben').click();
const answer = async (p: Page, text: string) => { await p.getByLabel('Deine Antwort').fill(text); await p.getByRole('radio', { name: 'ziemlich' }).click(); await b(p, 'Prüfen').click(); };
assert.equal(await b(phone, 'Lösung zeigen').count(), 0, 'Lösung darf vor dem ersten Versuch nicht angeboten werden');
await answer(phone, '4'); await phone.getByText('Noch nicht ganz').waitFor(); await shot(phone, '09-hinweis'); await b(phone, 'Noch einmal, mit Hinweis').click(); await answer(phone, 'zwei'); await phone.getByText('Geschafft, mit Hinweis.').waitFor();
step('Hinweis-Leiter, Lösung nicht vor eigenem Versuch');

await desk.goto(s.url); await desk.getByLabel('E-Mail-Adresse').fill('sam@example.org'); await desk.getByLabel('Passwort').fill('lernen-lernen'); await desk.locator('form').getByRole('button', { name: 'Anmelden', exact: true }).click();
await desk.getByText(/\d Fragen zum Aufwärmen/).waitFor(); await shot(desk, '10-browser-heute'); await b(desk, 'Einheit starten').click();
for (let i = 0; i < 3; i++) await solve(desk);
await shot(desk, '11-browser-frage'); await b(desk, 'Einheit unterbrechen').click();
step('Abnahme 1: Einheit auf dem Handy begonnen, im Browser fortgesetzt');

await phone.reload(); await phone.getByText('Für heute hast du dein Zeichen.').waitFor(); await shot(phone, '12-zeichen');
await b(phone, 'Tagebuch').click(); await phone.getByLabel('Tagebucheintrag').fill('Median und Mittelwert habe ich erst verwechselt, dann ging es.'); await b(phone, 'Speichern').click();
await phone.getByText('Wahre Geschichte').waitFor(); await phone.getByText(/Notizen des Mentors/).click(); await phone.screenshot({ path: 'e2e/bilder/13-tagebuch.png', fullPage: true }); step('Mentor kommentiert, mit Notiz für sich und wahrer Geschichte');

await phoneCtx.setOffline(true); await phone.reload(); await phone.getByText('Offline').waitFor();
await b(phone, 'Tagebuch').click(); await phone.getByLabel('Tagebucheintrag').fill('GEHEIMNISVOLLER-TUKAN, im Flugzeug geschrieben'); await phone.getByRole('switch', { name: /Nur für mich/ }).check(); await b(phone, 'Speichern').click(); await phone.getByText(/wart(et|en) auf diesem/).waitFor();
await b(phone, 'Heute').click(); await b(phone, 'Noch etwas weitermachen').click().catch(() => {}); await shot(phone, '14-offline'); await b(phone, 'Einheit unterbrechen').click();
await phone.reload(); await phone.getByText(/wart(et|en) auf diesem/).waitFor(); await phoneCtx.setOffline(false); await phone.evaluate(() => dispatchEvent(new Event('online'))); await phone.getByText(/Offline/).waitFor({ state: 'detached' });
await desk.reload(); await b(desk, 'Tagebuch').click(); await desk.getByText('GEHEIMNISVOLLER-TUKAN').waitFor(); step('Abnahme 2: im Flugmodus geschrieben, danach auf beiden Geräten');
await phone.waitForTimeout(800); assert(!s.seenByAi.join().includes('TUKAN'), 'Privater Eintrag darf keine KI erreichen'); assert(s.seenByAi.join().includes('erst verwechselt')); step('Abnahme 4: privater Eintrag in keiner KI-Anfrage');

// Anmeldung läuft ab, während offline geschrieben wird
await phoneCtx.setOffline(true); await b(phone, 'Tagebuch').click(); await phone.getByLabel('Tagebucheintrag').fill('Trotz Abmeldung nicht verloren'); await b(phone, 'Speichern').click(); await phone.getByText(/wart(et|en) auf diesem/).waitFor();
await s.db.exec('DELETE FROM sessions'); await phoneCtx.setOffline(false); await phone.evaluate(() => dispatchEvent(new Event('online')));
await phone.getByText('Deine Anmeldung ist abgelaufen').waitFor(); await phone.getByLabel('E-Mail-Adresse').fill('sam@example.org'); await phone.getByLabel('Passwort').fill('lernen-lernen'); await phone.locator('form').getByRole('button', { name: 'Anmelden', exact: true }).click();
await b(phone, 'Tagebuch').click(); await phone.getByText('Trotz Abmeldung nicht verloren').waitFor(); for (let i = 0; i < 40 && !(await s.db.q(`SELECT 1 FROM diary WHERE text LIKE 'Trotz%'`)).length; i++) await phone.waitForTimeout(200);
assert.equal((await s.db.q(`SELECT 1 FROM diary WHERE text LIKE 'Trotz%'`)).length, 1); step('Abgelaufene Anmeldung verliert keine Einträge');

// Vier Tage zurückdatieren, damit Rückkehr und „gekonnt“ prüfbar werden
await s.db.exec(`UPDATE attempts SET day=to_char(day::date-4,'YYYY-MM-DD'), at=to_char(at::timestamptz - interval '4 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); UPDATE lessons SET done_on=to_char(done_on::date-4,'YYYY-MM-DD'); UPDATE items SET due=to_char(due::date-4,'YYYY-MM-DD') WHERE due IS NOT NULL; UPDATE diary SET day=to_char(day::date-4,'YYYY-MM-DD')`);
await phone.reload(); await phone.getByText('Schön, dass du wieder da bist.').waitFor(); await phone.screenshot({ path: 'e2e/bilder/15-rueckkehr.png', fullPage: true });
await phoneCtx.setOffline(true);
await b(phone, 'Mit drei Fragen anfangen').click();
for (let i = 0; i < 3; i++) await solve(phone);
async function solve(phone: Page) {
  const h = (await phone.getByRole('heading', { level: 2 }).innerText()).trim();
  if (h.includes('Wie groß ist der Median')) await phone.getByLabel('Deine Antwort').fill('2'); else if (h.includes('Mietpreisen')) await phone.getByLabel('Deine Antwort').fill('Wegen der teuren Ausreißer'); else if (h.includes('extremer Wert')) await phone.getByRole('radio', { name: 'den Mittelwert' }).click(); else if (h.includes('Maß Nummer')) await phone.getByLabel('Deine Antwort').fill(`Maß ${/\d/.exec(h)![0]}`); else await phone.getByRole('radio', { name: 'Eine Zusammenfassung vieler Werte' }).click();
  await phone.getByRole('radio', { name: 'sicher', exact: true }).click(); await b(phone, 'Prüfen').click(); await phone.getByText(/Richtig, ohne Hilfe\.|Antwort gespeichert/).waitFor(); await b(phone, 'Weiter').click();
}
await phoneCtx.setOffline(false); await phone.evaluate(() => dispatchEvent(new Event('online'))); await phone.getByText(/Offline/).waitFor({ state: 'detached' });
for (let i = 0; i < 40 && (await s.db.q('SELECT 1 FROM attempts WHERE correct IS NULL')).length; i++) await phone.waitForTimeout(250);
assert.equal((await s.db.q('SELECT 1 FROM attempts WHERE correct IS NULL')).length, 0); step('Abnahme 2: drei Fragen offline beantwortet, danach abgeglichen und bewertet');
await b(phone, 'Heute ohne Eintrag').click(); await phone.getByText('Zeichen gesetzt für heute.').waitFor(); await phone.waitForTimeout(500); await shot(phone, '16-ende'); await b(phone, 'Fertig').click();
await b(phone, 'Kalender').click(); await phone.screenshot({ path: 'e2e/bilder/17-kalender.png', fullPage: true }); await b(phone, 'Können').click(); await phone.getByText('Mittelwert und Median', { exact: true }).click(); await phone.screenshot({ path: 'e2e/bilder/18-koennen.png', fullPage: true });
step('Rückkehr, Mini-Einheit, Kalender und Können');
await b(phone, 'Mehr').click(); await phone.screenshot({ path: 'e2e/bilder/19-mehr.png', fullPage: true });
await phone.getByText('Konto löschen').click(); await phone.getByLabel('Passwort zur Bestätigung').fill('lernen-lernen'); await b(phone, 'Konto endgültig löschen').click(); await phone.getByText('Willkommen auf deinem eigenen Server.').waitFor();
assert.equal((await s.db.q('SELECT 1 FROM users')).length, 0); step('Konto samt Notizbuch gelöscht');
console.log(problems.length ? `Auffälligkeiten:\n${problems.join('\n')}` : 'Keine Fehler in der Konsole, nichts zu breit.');
await browser.close(); await s.app.close(); process.exit(problems.length ? 1 : 0);
