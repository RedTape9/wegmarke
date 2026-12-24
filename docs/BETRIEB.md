# Betrieb auf dem eigenen Server

## 1. Voraussetzungen
Ein Server mit Docker, etwa 4 GB Arbeitsspeicher und eine Domain, die auf ihn zeigt, zum Beispiel `lernen.example.org`.

## 2. Starten
```bash
cp .env.example .env
openssl rand -hex 32      # je einmal für jeden geheimen Wert
docker compose up -d --build
```
Nur `127.0.0.1:3000` ist offen. Open Notebook und die Datenbanken sind von außen nicht erreichbar. Lass das so.

`APP_SECRET` gut aufbewahren: Ohne ihn sind die gespeicherten KI-Schlüssel unlesbar.

## 3. HTTPS davor
Beispiel mit Caddy:
```
lernen.example.org {
    reverse_proxy 127.0.0.1:3000
}
```
Läuft schon ein anderer Proxy, dort einen Eintrag auf `127.0.0.1:3000` anlegen. Er muss `X-Forwarded-For` selbst setzen.

## 4. Einrichten
1. Adresse öffnen, mit `SETUP_CODE` das erste Konto anlegen (Betreiber).
2. Unter „Mehr“ den KI-Schlüssel hinterlegen.
3. Weitere Personen über „Jemanden einladen“ hinzufügen.
4. Android-App installieren und als Serveradresse `https://lernen.example.org` eintragen.

## Bessere Quellensuche (freiwillig)
Ohne Zutun sucht die App nach Wörtern im Volltext. Wer in Open Notebook ein Embedding-Modell einrichtet, bekommt Suche nach Bedeutung. Dafür die Oberfläche kurz über einen SSH-Tunnel zum Container-Port 8502 öffnen. Das betrifft Quellen, die danach hinzugefügt werden.

## Sichern
```bash
docker compose exec -T db pg_dump -U wegmarke wegmarke | gzip > sicherung.sql.gz
```
Dazu die Volumes `wegmarke_notebook` und `wegmarke_surreal` sowie die `.env`.

## Passwort vergessen
```bash
docker compose exec app node dist/main.mjs passwort name@example.org
```

## Aktualisieren
```bash
git pull && docker compose pull open_notebook surrealdb db && docker compose up -d --build
```

## Grenzen
- Open Notebook kennt keine getrennten Nutzer. Wegmarke trennt die Zugriffe. Betreibe den Server trotzdem nur für Personen, denen du vertraust.
- Vor einem öffentlichen Angebot sind Datenschutz und EU-KI-Verordnung rechtlich zu prüfen.
- Löschen entfernt Daten aus dem laufenden Betrieb, nicht aus alten Sicherungen.

## ChatGPT Plus testen
`node scripts/chatgpt-plus-test.mjs` prüft, ob sich dein Abo auf diesem Rechner nutzen lässt. In der App ist es noch nicht eingebaut.
