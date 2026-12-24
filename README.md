# Wegmarke

Eine quelloffene Lernapp für Android und Web. Ein KI-Mentor plant, erklärt, prüft und begleitet dich. „Wegmarke“ ist ein Arbeitstitel.

- **Lernen mit Beleg:** Etwas gilt erst als gekonnt, wenn du es zweimal ohne Hilfe wusstest, mit mindestens drei Tagen Abstand. Das entscheidet der Code, nicht die KI.
- **Mentor statt Lösungsautomat:** erst selbst versuchen, dann Hinweis, Teilschritt, Lösung.
- **Tagebuch:** tippen oder diktieren. Der Mentor antwortet und führt eigene Notizen, die du lesen, korrigieren und löschen kannst. Einträge „Nur für mich“ gehen an keine KI.
- **Kalender:** Wochenziel statt Serie, mit Zeichen für gelernt, Mini-Einheit, neu gekonnt und zurückgekommen.
- **Offline:** Fragen und Tagebuch funktionieren ohne Netz.
- **Deine Quellen:** [Open Notebook](https://github.com/lfnovo/open-notebook) liest PDFs, Links und Texte ein.
- **Deine KI:** OpenRouter oder Gemini mit eigenem Schlüssel und Monatsgrenze.

## Loslegen

```bash
cp .env.example .env      # alle Werte ausfüllen
docker compose up -d --build
```

Danach http://localhost:3000 öffnen und mit dem `SETUP_CODE` das erste Konto anlegen. Für Handy, Mikrofon und Erinnerungen braucht der Server eine HTTPS-Adresse: siehe [docs/BETRIEB.md](docs/BETRIEB.md).

## Entwickeln

Node 24 oder neuer (22 funktioniert mit Warnungen, außer für die Android-Synchronisierung).

```bash
npm ci
npm run check             # Typen, Tests, Build
npm run dev -w apps/web   # Oberfläche, erwartet den Server auf Port 3000
```

| Ordner | Inhalt |
| --- | --- |
| `packages/core` | Lernregeln, Kalender, Plan, Erinnerungen, Geschichten. Ohne Ein- und Ausgabe |
| `apps/server` | Konten, Abgleich, Mentor, Anbindung an KI und Open Notebook |
| `apps/web` | Oberfläche und Android-Projekt |
| `e2e` | Abnahme im echten Browser gegen PostgreSQL und Open Notebook |
| `docs` | Konzept, Umsetzungsplan, Betrieb |

Android: `npm run android -w apps/web`, dann in `apps/web/android` `./gradlew assembleDebug`.

Neue Geschichten kommen in `packages/core/src/stories.ts`, nur wahr und mit Quelle.

## Lizenz

MIT. Schriften Atkinson Hyperlegible und Bricolage Grotesque: OFL 1.1. `web-push`: MPL 2.0.
