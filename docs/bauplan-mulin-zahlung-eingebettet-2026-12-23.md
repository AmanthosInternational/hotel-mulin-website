---
thema: mulin-zahlung-eingebettet
datum: 2026-12-23
status: aktiv
repo: ~/Projects/hotel-mulin-website
art: Gate-Auszug, der vollständige Plan liegt im internen Repo
---

# Bauplan (Auszug): Zahlung in der eigenen Seite

Auszug für die Prüfungen in diesem Repo. Segmente 0 bis 3 liegen im Backend, hier wird nur Segment 4 gebaut. Für Gäste bleibt alles ausgeschaltet, bis das Backend das Feld `zahlung` in der Angebotsantwort liefert.

## Kontrakt

- **K2 Routen** (POST, JSON, nur MUBRIG, Antworten ohne Gastdaten): `/api/zahlung/start` (Body wie `/api/bookings`, dazu `sitzung`, `seite`, `anzeige` als gezeigter Endbetrag, `upsells` nur als Kennungen) antwortet 200 `{vorgang, betrag, waehrung, methoden, clientKey, umgebung}` oder 409 `{grund}` mit `aus`, `betrag`, `angebot`, `deckel`, `sonderfall` (bei `betrag` und `angebot` zeigt die Seite «Preis oder Verfügbarkeit hat sich geändert, bitte neu suchen» statt des Rückfalls); `/api/zahlung/zahlen` `{vorgang, daten}` und `/api/zahlung/details` `{vorgang, details}` antworten `{ergebnis, action?, buchung?}` mit `gebucht`, `aktion`, `abgelehnt`, `pruefung`, `nicht_verfuegbar`, `klaerung`; `/api/zahlung/stand` `{vorgang}` antwortet gleich. Je Route die reine Funktion `antwort(pfad, body, ip, herkunft, dienste) -> (status, dict)`; `dienste` bündelt Apaleo-Aufruf mit Kopfzeilen, Adyen, Speicher, `buchen`, Mail, Hausmeldung, Uhr und Umgebung, in Tests die Fakes. `buchen` läuft im selben Aufruf mit 25 Sekunden Budget, danach `pruefung`, und die Seite fragt `stand`.
- **K7 Website-Modul** `js/zahlung-drin.js` (ES5, eine IIFE, höchstens 450 Zeilen, `window.amZahlungDrin`): `moeglich(antwortAngebote) -> bool`, `starten({behaelter, body, anzeige, sprache, seite, rueckfall, ereignis})`, `einrichten({api, ereignis})` liest `?zahlung=`. Zustand `localStorage['amZahlungDrin.v1']` mit `v, vorgang, sitzung, haus, betrag, waehrung, zeit, gemeldet`, nie Angaben zur Person. Adyen Web in der Version aus `DROPIN_VERSION` als Skript und Stil vom Adyen-Host mit SRI-Hash und `crossorigin`, erst beim Öffnen des Zahlschritts geladen; 3DS als Weiterleitung, nicht nativ. Ansichten in de und en, nur `textContent`: `zahlen`, `pruefung`, `gebucht` (Nummer, Mail folgt), `abgelehnt` (andere Karte, höchstens drei Versuche, oder andere Zahlart), `nicht_verfuegbar` («Sie wurden nicht belastet, der reservierte Betrag wird freigegeben»; gilt für Karten, der Wortlaut für sofort gebuchte Zahlarten kommt mit Twint), `klaerung` («Zahlung eingegangen, die Bestätigung folgt per E-Mail, bitte nicht erneut buchen»); nie «gebucht» ohne Buchung. `booking_confirmed` und `payment_completed` je höchstens einmal bei `gebucht`, `gemeldet` wird vor dem Aufruf gespeichert.

Ergänzung aus der Probe (geht dem Wortlaut oben vor): `DROPIN_VERSION` ist `6.51.0`; 3DS bleibt für den Start eine Weiterleitung.

## Segmente

- **Segment 0** (Backend, hier nur für die Prüfungen)
  ```bauplan-scope segment=0
  website-backend/zahlung_drin_kontrakt.py
  website-backend/tests/zahlung_drin_fakes.py
  website-backend/tests/test_zahlung_drin_kontrakt.py
  supabase/migrations/20261224120000_zahlung_drin.sql
  scripts/zahlung_drin_sandbox_probe.py
  docs/research/zahlung-drin-sandbox-*.md
  ```
  ```bauplan-kriterien segment=0
  - [ ] zahlung_drin_kontrakt.py (stdlib, höchstens 300 Zeilen) trägt K1 bis K9 als Namen, Typen, Konstanten und Signaturen; test_schalter_nur_mubrig rot ohne ERLAUBT, grün mit
  - [ ] zahlung_drin_fakes.py: FakeAdyen, FakeApaleo (Idempotency-Key, externalCode, Folio mit Saldo), FakeSpeicher (bedingtes PATCH), FakeMail; kein Netz, keine echten Namen
  - [ ] Migrationsspur nach dem Muster test_supply_kontrakt.py mit lokalem ZAHLUNG_DRIN_PG_DSN gefahren, nicht übersprungen: zweiter Lauf wendet nichts an (Ausgabe zitiert); RLS an, keine Policy; Sicht ohne gast
  - [ ] Probe P1 bis P8 gelaufen, Befunddatei committet, vier Konstanten gesetzt; Grep zeigt keinen Schlüssel und keinen Testwert im Repo
  - [ ] volle Suite Exit 0 mit mindestens der Basiszahl plus die neuen, kein neuer Skip; ruff check . Exit 0
  ```
- **Segment 4: Website-Modul** (hotel-mulin-website, `4-website`, geschätzt 350; Pfade relativ zu diesem Repo; öffentlich, also keine internen Kennungen und keine Zahlen aus dem Befund). **Auftrag:** K7 bauen; `tests/dev-server.py` bekommt die vier Routen als Stub mit den Modi `ok`, `aktion`, `abgelehnt`, `nicht_verfuegbar`, `klaerung`, `aus`, `stumm`. **Out-of-Scope:** Einbau in die Seiten und CSP (§4). **Testplan:** `node --test tests/*.test.mjs`; der Durchlauf im Browser folgt in der Verdrahtung nach dem Einbau.
  ```bauplan-scope segment=4
  js/zahlung-drin.js
  tests/zahlung-drin*
  tests/dev-server.py
  ```
  ```bauplan-kriterien segment=4
  - [ ] rot zuerst: Rückfall wird bei start 409, start stumm und nicht ladendem Skript genau einmal gerufen, nach gesendetem Zahlversuch nie
  - [ ] der Zustand im Speicher trägt nur die Schlüssel aus K7 (Test prüft die Menge); payment_completed höchstens einmal über zwei Tabs und zwei Besuche
  - [ ] jede Ansicht in de und en, Fokus im Dialog, kein innerHTML mit Serverdaten
  - [ ] node --test tests/*.test.mjs Exit 0 mit mindestens 376 pass plus die neuen; js/zahlung.js unverändert (git diff leer)
  ```

## Sammelstellen (nur die Verdrahtung fasst sie an)

  ```bauplan-scope sammelstellen
  render.yaml
  .env.example
  DOKUMENTATION.md
  website-backend/requirements.txt
  website-backend/server.py
  website-backend/run_payment_reminder.py
  supabase/migrations/*
  index.html
  sofortbuchung.html
  js/booking.js
  js/booking.min.js
  js/sofort-buchen.js
  js/zahlung.js
  ```
