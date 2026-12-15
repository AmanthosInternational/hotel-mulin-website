---
thema: mulin-gaestecode
datum: 2026-12-14
status: aktiv
plankey: mulin-gaestecode
modus: kurz
klasse: FL-3 durchgehend; jeder PR ist Handmerge durch den Inhaber nach vollständiger Lektüre, nie --auto
auszug: Gate-Auszug des Masters docs/bauplan-mulin-gaestecode-2026-12-14.md im Repo amanthos-platform (origin/main 388d47e); massgeblich ist der Master, dieser Auszug trägt nur, was Edit-Gate, Commit-Gate und plan-abgleich in diesem Repo brauchen
---

# Bauplan: Hotel Mulin, einmaliger Gästecode mit Newsletter-Anmeldung

**Gate-Auszug.** Dieses Repo ist öffentlich. Übernommen sind der Kopf, §0, aus §3 der Kontrakt K4 und die zwei Blöcke von Segment 0, aus §4 Segment 3 und aus §5 der Sammelstellenblock; Scope- und Kriterienblöcke sind byte-gleich zum Master. Alles andere steht nur im Master.

> **§0 Rahmen.** Segment-Branches heissen `segment/mulin-gaestecode/<nr>-<slug>` im jeweiligen Repo und zweigen von `origin/main` ab; die Segmentnummern sind über die Repos eindeutig. Jeder Commit trägt im Body den Block `Plan-Abgleich:` mit den Zeilen `erledigt:`, `offen:` und `abweichung:`. Gate-Auszüge tragen Kopf, §0, den eigenen Kontrakt, die zwei Blöcke von Segment 0, das eigene Segment und den Sammelstellenblock, alle Blöcke byte-gleich zum Master. Dieses Repo ist **öffentlich**: in Auszug, Code, Kommentar, Test, Fixture und Commit stehen keine Zahlen zu Gästen, Preisen oder Listen, keine Strategie, keine Schalterwerte, kein Promo-Code und keine internen Adressen. Builder pushen, öffnen keinen PR und mergen nichts. **Klausel R, wörtlich in jeden Agentenprompt:** kein Aufruf gegen Apaleo, Supabase, Listmonk, Render oder einen Mailserver, nur Fakes; keine Migration anwenden, kein Env setzen, nichts senden; nie Namen, Adressen, echte Gästecodes oder Promo-Codes in Repo, Log, Commit, Karte oder Testdaten (Fixtures synthetisch, `gast@example.com`); eine Datei ausserhalb des Scopes ist Abbruchgrund; am Ende sagen, was nicht ging.

## 3. Segment 0: Kontrakte (Auszug)

Segment 0 legt die Kontrakte fest, bevor ein anderes Segment baut, je Repo ein PR. Website-Teil: die Fixture `tests/fixtures/gast-api.json` (Routen, Felder, Statuscodes und Codeform, synthetisch, ohne einen Code), der Kontrakttest `tests/kontrakt-gast.test.mjs` und dieser Auszug. Die übrigen Kontrakte stehen nur im Master.

- **K4 Routen** (nur POST, JSON; GET ändert nie etwas, wegen Mail-Scannern; gemeinsame Wahrheit ist die Fixture `tests/fixtures/gast-api.json` im Website-Repo mit Routen, Feldern, Statuscodes und Codeform, ihr sha256 steht im Backend-Kontrakt): `/api/gast/anmelden` {email, quelle, sprache} antwortet immer 202; `/api/gast/bestaetigen` {token} oder {kennung} antwortet 200 mit {status code|schon|eingeloest, code, gueltigBis}, sonst 404 oder 410; `/api/gast/widerspruch` {kennung oder email, loeschen} antwortet immer 200. Buchungsstrecke: `GET /api/offers` nimmt optional `gastcode` und liefert zusätzlich `gastcode: ok|unbekannt|vergeben|abgelaufen` und am Angebot `gast: true`; `POST /api/bookings` nimmt optional `gastcode` und `newsletter`.

```bauplan-scope segment=0
docs/bauplan-mulin-gaestecode-2026-12-14.md
supabase/migrations/20261215120000_gaestecode.sql
website-backend/*gast_kontrakt.py
tests/fixtures/gast-api.json
tests/kontrakt-gast.test.mjs
scripts/mulin-kontrakt*
```

```bauplan-kriterien segment=0
- [ ] Kontrakttest grün und einmal rot gefahren: Routen, Felder, Statuscodes und Codeform der Fixture tests/fixtures/gast-api.json decken sich mit dem Backend-Kontrakt, der sha256 der Fixture ist in beiden Repos als dieselbe Zahl gepinnt, die Codeform nimmt genau 32 Zeichen ohne 0, 1, I und O; keine bestehende Datei importiert die neuen Dateien, die Suiten der drei Repos laufen mit unveränderter Zahl plus den Kontrakttests (Exit-Code und Zahl je Repo zitiert)
- [ ] Migration zweimal gegen einen Postgres-Dienst gefahren, der zweite Lauf wendet nichts an (Ausgabe zitiert); beide Tabellen mit RLS an und ohne Policy, keine Spalte für Namen oder Reisedaten; nichts gegen die Produktion angewendet
- [ ] Gate-Auszüge: ~/scripts/bauplan-scope.sh files <auszug> <nr> für Segment 0 und das eigene Segment und sammelstellen <auszug> Zeile für Zeile wie am Master (diff -u leer); grep im öffentlichen Auszug nach Zahlen zu Gästen, Preisen und Listen, nach Schalterwerten und dem Wert des Promo-Codes ohne Treffer (Befehl zitiert)
```

## 4. Segment 3 (Auszug)

**Segment 3: Seite /gast und Bausteine der Buchungsstrecke** (hotel-mulin-website, geschätzt 430 Zeilen, davon rund 170 Markup und Text: begründete Ausnahme). **Auftrag:** `gast.html` mit `css/gast.css`, `js/gast-seite.js` (Zustände nach K4), `js/gast-code.js` (Bausteine für Codefeld, Hinweis und Kästchen, noch nirgends eingebunden), `js/gast-texte.js` (de und en), neuer Abschnitt in `datenschutz.html`. Vanilla ES5 wie der Bestand, Tests in `node:vm` mit Fetch-Rekorder wie `tests/sofort-buchen.test.mjs`. **Randbedingungen:** Klausel R; öffentliches Repo, also keine internen Zahlen, Schalterwerte oder Codes in Code, Kommentar, Test oder Commit. **Out-of-Scope:** `index.html`, `sofortbuchung.html`, `js/booking*`, `js/sofort-buchen.js`, `locales/*`, `tests/dev-server.py` (Sammelstellen und Nachbarplan). **Testplan:** `node --test tests/*.test.mjs`. **Hängt ab von:** Segment 0.

```bauplan-scope segment=3
gast.html
datenschutz.html
css/gast.css
js/gast-*.js
tests/gast-*.test.mjs
```

```bauplan-kriterien segment=3
- [ ] Rot zuerst: gast.html stellt beim Laden keine Anfrage an die API, auch nicht mit Parameter u oder b; erst der Klick auf den einen Knopf sendet POST; die Parameter werden nach dem Lesen aus der Adresszeile entfernt; die Seite trägt noindex, no-referrer und eine eigene CSP und lädt weder js/meta.js noch ein externes Skript
- [ ] Jeder Zustand der Fixture tests/fixtures/gast-api.json hat einen Text in de und en aus js/gast-texte.js (angenommen, Code mit Geltung, schon vergeben, eingelöst, abgelaufen, unbekannt, Dienst aus, Netzfehler); «schon vergeben» nennt den Ausweg: die offene Buchung über den Link in der Mail bezahlen oder es nach deren Verfall neu versuchen; Widerspruch und Löschwunsch stehen auf derselben Seite mit je einem Knopf; die Quelle kommt aus Parameter q, sonst website
- [ ] js/gast-code.js stellt window.amGastcode bereit: form(code) nach der Codeform der Fixture, suchzusatz(code) für die Angebotsabfrage, felder() für den Buchungskörper, hinweis(mount, sprache) mit Link zum Widerspruch und kaestchen(mount, sprache), das nie vorangekreuzt ist (rot zuerst); die Rabattzahl ist ein einziges Datum in js/gast-texte.js, leer heisst Text ohne Zahl
- [ ] datenschutz.html trägt den neuen Abschnitt als Ziffer 2a (Text aus dem Auftrag, freigegeben durch den Handmerge), der Diff zeigt nur diesen Abschnitt; node --test tests/*.test.mjs Exit 0, Zahl mindestens Basis plus neue Tests; Formular mit Label, sichtbarem Fokus und role alert wie js/sofort-buchen.js; kein Test braucht tests/dev-server.py
```

## 5. Sammelstellen (nur die Verdrahtung fasst sie an)

```bauplan-scope sammelstellen
docs/bauplan-mulin-gaestecode-2026-12-14.md
website-backend/server.py
website-backend/run_payment_conversions.py
render.yaml
.env.example
DOKUMENTATION.md
supabase/migrations/*
index.html
sofortbuchung.html
js/booking*
js/sofort-buchen.js
locales/*
tests/dev-server.py
package.json
```
