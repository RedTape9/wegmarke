# Wegmarke Teil 1: Umsetzungsplan

> Umsetzung direkt in der Sitzung (superpowers:executing-plans), Test zuerst.

**Goal:** Lernapp für Android und Web mit KI-Mentor, Tagebuch, Kalender und belegtem Lernstand.
**Architecture:** npm-Workspaces. `core` enthält reine Regeln ohne Ein-/Ausgabe, `server` speichert und spricht mit KI und Open Notebook, `web` ist die offlinefähige Oberfläche und wird mit Capacitor als Android-App verpackt.
**Tech Stack:** TypeScript, Fastify, PostgreSQL, ts-fsrs, React, Vite, Dexie, Capacitor.
**Spec:** docs/superpowers/specs/2026-12-24-lernapp-teil-1-design.md

## Global Constraints
- Alle Regeln der Spec gelten für jede Aufgabe. Oberfläche deutsch, Texte in einer Sprachdatei.
- Kein privater Tagebucheintrag erreicht eine KI-Anfrage. Kein Datenbankzugriff ohne `user_id`.

## Review Focus
1. Doppelt gesendete Offline-Antworten: zählen genau einmal (Task 3).
2. Eintrag wird nachträglich privat: Mentor-Notizen dazu verschwinden (Task 3).
3. KI liefert kaputtes oder unvollständiges JSON: klare Meldung, nichts halb gespeichert (Task 4).
4. Zeitzonen und Tageswechsel: der Lerntag ist der Tag des Nutzers (Task 1).
5. Links auf interne Adressen als Quelle: werden abgelehnt (Task 5).

## Tasks
- [ ] **1 core: Regeln** `mastery.ts` itemMastery(attempts), conceptStatus; `schedule.ts` nextState(state, attempt), Rating; `calendar.ts` buildCalendar, weekProgress, unitKind; `reminders.ts` reminderDays; `planner.ts` buildWeekPlan, buildSession; `privacy.ts` visibleToMentor; `leak.ts` leaksAnswer. Tests: je Regel mit exakten Werten der Spec.
- [ ] **2 core: Geschichten** `stories.ts` 20 Einträge {id, person, title, text, tags, source}; pickStory(tag, seen). Test: 20 eindeutige, jede mit https-Quelle.
- [ ] **3 server: Konten, Daten, Abgleich** Migration, Einladungen, Sitzungen, /state, /sync (idempotent), Tagebuch, Export, Löschen. Tests gegen echtes PostgreSQL-Verhalten (PGlite).
- [ ] **4 server: Mentor** KI-Zugang (OpenRouter, Gemini), Budget, Plan, Lektion, Bewertung, Hinweis-Gespräch, Tagebuchkommentar. Tests mit falscher KI, darunter 50 Gespräche gegen Lösungsverrat.
- [ ] **5 server: Open Notebook** Notizbuch je Ziel, Quellen, Suche nur im eigenen Notizbuch, Löschen. Tests mit Attrappe, dazu Probelauf gegen echte Instanz.
- [ ] **6 web: Oberfläche** Anmeldung, Ziel anlegen, Heute, Einheit, Tagebuch, Kalender, Können, Quellen, Einstellungen; offline über Dexie.
- [ ] **7 android** Capacitor, Diktat-Plugin (auch nur auf dem Gerät), lokale Erinnerungen, Vorlesen, APK.
- [ ] **8 Betrieb und Abnahme** Docker Compose, Anleitung, Browser-Durchlauf der Abnahmeliste, ChatGPT-Plus-Vorabtest als Skript.
