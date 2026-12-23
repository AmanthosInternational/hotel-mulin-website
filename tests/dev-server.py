#!/usr/bin/env python3
"""Test-Harness der Site (Kontrakt K7 des Bauplans fbl-ibe). Kein Produktivcode.
Serviert das Repo und schreibt NUR im Speicher um, nie auf der Platte: index.html
mit js/booking.js statt js/booking.min.js und dem Script-Tag von deeplink.js davor,
i18n.js statt i18n.min.js, ohne externe Skripte, mit gtag-Stub (window.__gtagCalls)
und API-Host auf gleiche Origin. js/local-api.js kommt leer, sonst zoege der
localhost-Override auf Port 3002. GET /api/offers aus tests/fixtures/offers-mubrig.json,
mit ?fixture=empty leer; POST /api/bookings antwortet synthetisch und protokolliert den
Body ohne die Gaestefelder.  Aufruf: python3 tests/dev-server.py [port]

Erweiterung aus Segment 0 des Bauplans mulin-sofortbuchung (K5), ebenfalls nur im Speicher:
- GET /sofortbuchung und /sofortbuchung.html liefern sofortbuchung.html mit denselben
  Umschreibungen wie index.html (externe Skripte raus, jedes js/<name>.min.js durch
  js/<name>.js, gtag-Stub), dazu ein Plausible-Stub (jeder Aufruf von window.plausible
  landet in window.__plausibleCalls) und ein Meta-Recorder (jeder Aufruf von
  amMeta.event landet als [name, data, opts] in window.__metaEvents und geht danach an
  das echte amMeta.event; meta.js selbst bleibt unveraendert). Fehlt die Datei: 404.
- js/booking.js und jedes js/sofort-*.js: API_BASE auf gleiche Origin, falls vorhanden.
- Modi, gesetzt beim Seitenaufruf von / oder /sofortbuchung aus der Query, sonst Standard
  (Modus am Seitenaufruf, damit ein Test den naechsten nicht faerbt):
    fixture=empty     GET /api/offers ohne Angebote
    fixture=kurtaxe   GET /api/offers aus tests/fixtures/offers-mubrig-kurtaxe.json
    antwort=<modus>   Antwort von POST /api/bookings, Modi in ANTWORTEN; ohne Angabe
                      gilt auf / 'standard' (die Antwort von bisher), auf /sofortbuchung '201'
    kern=double       js/sofort-kern.js kommt aus tests/fixtures/sofort-kern-double.js
    buchen=double     js/sofort-buchen.js kommt aus tests/fixtures/sofort-buchen-double.js
    angebote=fixture  js/sofort-angebote.js ist 'window.amSofortAngebote = <Inhalt von
                      tests/fixtures/sofort-angebote.json>;'
    angebote=leer     js/sofort-angebote.js ist 'window.amSofortAngebote = [];'
    angebote=k6       js/sofort-angebote.js setzt window.amSofortAngebote aus
                      tests/fixtures/sofort-k6-angebote.json und window.amSofortVertrauen
                      aus tests/fixtures/sofort-k6-vertrauen.json (Segment 11, K6)
    fixture=k6        GET /api/offers aus tests/fixtures/offers-mubrig-k6.json (beide Plaene
                      mit cancellationFee; dueDateTime bleibt fest, nur arrival wird umgeschrieben)
  Fehlt ein Double, antwortet die Skript-Adresse mit 404; ohne angebote kommt die echte
  js/sofort-angebote.js (Sammelstelle der Verdrahtung) oder 404. angebote gilt auch direkt
  an der Skript-Adresse (/js/sofort-angebote.js?angebote=leer).
- POST /api/check-payment und /api/cancel-booking: Zahlungsstand fuer js/zahlung.js,
  schaltbar mit ?zahlung=offen|bezahlt|storniert|fehler am Aufruf einer Seite.
- Steuerung aus dem Browser oder per curl:
    GET /__mock                  Zustand (Modi, Zahl der protokollierten Buchungen)
    GET /__mock?antwort=409      setzt die Antwort bis zum naechsten Seitenaufruf
                                 (booking=409 gilt gleich)
    GET /__mock?reset=1          leert das Protokoll
    GET /__mock/log              {count, bookings: [{nr, antwort, status, body}]}; im
                                 Body behaelt booker seine Schluessel, jeder nicht leere
                                 Wert ist '<redacted>'

Erweiterung aus der Verdrahtung des Bauplans mulin-gaestecode (K4), Quelle ist die Fixture
tests/fixtures/gast-api.json. Modi am Seitenaufruf von /, /sofortbuchung oder /gast.html,
oder ueber /__mock; ohne Angabe ist der Dienst aus und alles wie zuvor:
    dienst=an         jedes Angebot aus GET /api/offers traegt gast (false); eine Anfrage mit
                      gastcode bekommt das Feld gastcode und bei ok je nicht erstattbarem
                      Angebot einen erfundenen Gaestepreis mit gast true (20 Franken darunter).
                      Die Routen /api/gast/* antworten nach der Fixture, ohne dienst=an mit
                      deren aus_status
    urteil=<wert>     Feld gastcode der Angebotsantwort (ok, unbekannt, vergeben, abgelaufen);
                      ein Wert ausserhalb der Codeform ist immer unbekannt
    gast=<zustand>    Zustand der Fixture fuer die Routen, die er nennt (etwa schon, eingeloest,
                      abgelaufen, netzfehler); jede andere Route nimmt ihren ersten Zustand
    antwort=409-gast  POST /api/bookings lehnt mit einem Fehler zum Gaestecode ab
- js/gast-seite.js: API_BASE auf gleiche Origin. Der Code der Antwort entsteht zur Laufzeit
  aus dem Alphabet der Fixture; im Protokoll steht gastcode nur als '<redacted>'.

Erweiterung aus Segment 4 des Bauplans mulin-zahlung-eingebettet (K2, K7): Zahlung in der
Seite, ohne Adyen, ohne echte Zahlung. drin=<modus> am Seitenaufruf von / oder /sofortbuchung;
ohne Angabe ist der Weg aus und alles wie zuvor. Mit drin traegt GET /api/offers zuoberst
zahlung: 'drin', und die vier Routen /api/zahlung/start|zahlen|details|stand antworten:
    drin=ok                 zahlen bucht sofort
    drin=aktion             zahlen schickt auf eine Bankseite des Harness, von dort zurueck
                            auf die Seite mit ?zahlung=<vorgang>&redirectResult=...; der Weg
                            "ohne Ergebnis" laesst redirectResult weg. Bis dahin sagt stand
                            pruefung mit bank: true, mit abbrechen: true und der Sitzung abgelehnt
    drin=bank_doch          wie aktion, beim Abbruch ist die Zahlung doch durch: gebucht
    drin=bank_klemmt        wie aktion, der erste Abbruch endet mit 429, erst der zweite gelingt
    drin=abgelehnt | nicht_verfuegbar | klaerung   dieses Ergebnis aus zahlen
    drin=pruefung           zahlen bleibt offen, die dritte Abfrage von stand ist gebucht
    drin=aus | betrag       start lehnt mit 409 und diesem Grund ab
    drin=stumm              start antwortet erst nach 12 Sekunden
  Der Modus gilt nach der Rueckkehr von der Bank weiter, ein Vorgang behaelt seinen. js/zahlung-drin.js holt das Drop-in
  von gleicher Origin, dort liegt tests/zahlung-drin-adyen-double.js (nur im Speicher
  umgeschrieben, samt Pruefsummen). GET /__mock/log traegt unter zahlungen die Aufrufe der
  vier Routen, ohne Gastangaben und von den Zahlungsdaten nur die Schluessel.
"""
import base64
import datetime
import hashlib
import json
import re
import sys
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse, parse_qs

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "offers-mubrig.json"
FIXTURE_KURTAXE = ROOT / "tests" / "fixtures" / "offers-mubrig-kurtaxe.json"
FIXTURE_ANGEBOTE = ROOT / "tests" / "fixtures" / "sofort-angebote.json"
FIXTURE_K6 = ROOT / "tests" / "fixtures" / "offers-mubrig-k6.json"
FIXTURE_K6_ANGEBOTE = ROOT / "tests" / "fixtures" / "sofort-k6-angebote.json"
FIXTURE_K6_VERTRAUEN = ROOT / "tests" / "fixtures" / "sofort-k6-vertrauen.json"
FIXTURE_GAST = ROOT / "tests" / "fixtures" / "gast-api.json"
SOFORT_HTML = ROOT / "sofortbuchung.html"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
STATE = {"fixture": "full", "antwort": "standard", "kern": "", "buchen": "", "angebote": "",
         "zahlung": "offen", "dienst": "", "urteil": "ok", "gast": "", "drin": ""}
GAST_MODI = ("dienst", "urteil", "gast")
LOG = []
DRIN_LOG = []
DRIN_VORGAENGE = {}
LOCK = threading.Lock()

STUB = """<script>
  window.dataLayer = window.dataLayer || [];
  window.__gtagCalls = [];
  window.gtag = function () { window.__gtagCalls.push(Array.prototype.slice.call(arguments)); };
</script>
</head>"""

# Nur fuer /sofortbuchung. Der Meta-Recorder haengt sich ueber einen Setter an
# window.amMeta, damit die Reihenfolge der Skripte (meta.js laedt mit defer) egal ist.
STUB_SOFORT = """<script>
  window.dataLayer = window.dataLayer || [];
  window.__gtagCalls = [];
  window.gtag = function () { window.__gtagCalls.push(Array.prototype.slice.call(arguments)); };
  (function () {
    function kopie(a) {
      var l = Array.prototype.slice.call(a);
      try { return JSON.parse(JSON.stringify(l)); } catch (e) { return l; }
    }
    window.__plausibleCalls = [];
    window.plausible = function () { window.__plausibleCalls.push(kopie(arguments)); };
    window.plausible.init = function () {};
    window.__metaEvents = [];
    function huelle(m) {
      if (!m || typeof m.event !== 'function' || m.event.__harness) { return m; }
      var echt = m.event;
      m.event = function () { window.__metaEvents.push(kopie(arguments)); return echt.apply(this, arguments); };
      m.event.__harness = true;
      return m;
    }
    if (window.amMeta) { huelle(window.amMeta); return; }
    var wert;
    try {
      Object.defineProperty(window, 'amMeta', { configurable: true, enumerable: true,
        get: function () { return wert; }, set: function (v) { wert = huelle(v); } });
    } catch (e) { /* der Recorder darf die Seite nie brechen */ }
  })();
</script>
</head>"""

ZAHLUNGSLINK = "https://eu.adyen.link/PLTESTMOCK"
OFFEN = {"success": True, "confirmationId": "TEST-0001", "reservationId": "TEST-0001-1",
         "propertyId": "MUBRIG", "paymentRequired": True, "paymentLinkExpiresAt": "",
         "message": "Your reservation has been created but is NOT yet confirmed. "
                    "Please complete the payment to confirm your booking."}
# Form wie die echte Route: 201 mit Zahlungslink, 409 (Plan abgelehnt, H3), 429 (Deckel
# oder Limit, H2), Fehler als {"error": ...}. 201-http und 201-fremd tragen einen Link,
# dem die Seite nicht folgen darf; 'standard' ist die Antwort des Harness vor Segment 0.
ANTWORTEN = {
    "standard": (200, {"success": True, "confirmationId": "TEST-0001",
                       "reservationId": "TEST-0001", "paymentRequired": False}),
    "201": (201, dict(OFFEN, paymentLink=ZAHLUNGSLINK)),
    "201-http": (201, dict(OFFEN, paymentLink="http://eu.adyen.link/PLTESTMOCK")),
    "201-fremd": (201, dict(OFFEN, paymentLink="https://eu.adyen.link.example.com/PLTESTMOCK")),
    "409": (409, {"error": "This rate is not available for online booking. "
                           "Please search again or contact the hotel."}),
    "409-gast": (409, {"error": "gastcode_vergeben"}),
    "429": (429, {"error": "Online booking is not possible right now. Please contact the hotel."}),
    "500": (500, {"error": "Booking failed (harness)."}),
}
# Zahlungsstand fuer js/zahlung.js, schaltbar am Aufruf der Seite mit ?zahlung=; der
# Stand gilt ab dann fuer alle Abfragen, denn die Rueckkehr traegt den Parameter nicht.
ZAHLUNG = {
    "offen": {"paid": False, "balance": -472.8},
    "bezahlt": {"paid": True, "balance": 0},
    "storniert": {"paid": False, "reason": "cancelled"},
    "fehler": {"paid": False, "error": "folio_lookup_failed"},
}
DOUBLES = {"sofort-kern": ("kern", "sofort-kern-double.js"),
           "sofort-buchen": ("buchen", "sofort-buchen-double.js")}
SOFORT_JS = re.compile(r"^/js/(sofort-[a-z0-9-]+)\.js$")

DRIN_MODI = ("ok", "aktion", "abgelehnt", "nicht_verfuegbar", "klaerung", "pruefung", "aus", "betrag", "stumm",
             "bank_doch", "bank_klemmt")
DRIN_DOUBLE = ROOT / "tests" / "zahlung-drin-adyen-double.js"
DRIN_STIL = ".double-zahlen{width:100%;min-height:48px;font:inherit}\n"
DRIN_SDK = re.compile(r"^/checkoutshopper/sdk/[0-9.]+/adyen\.(js|css)$")
DRIN_SEITEN = {"start": "/", "sofort": "/sofortbuchung"}
DRIN_DATEN = {"paymentMethod", "browserInfo", "riskData", "origin"}
DRIN_STUMM_S = 12
UUID4 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


def index_html():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    tags = ('<script src="./js/deeplink.js" defer></script>\n'
            '  <script src="./js/booking.js" defer></script>')
    html = re.sub(r'<script src="\./js/booking\.min\.js[^"]*"[^>]*></script>', tags, html)
    html = re.sub(r'<script src="\./js/i18n\.min\.js[^"]*"', '<script src="./js/i18n.js"', html)
    html = re.sub(r'<script[^>]*src="https://[^"]*"[^>]*></script>', "", html)
    return html.replace("</head>", STUB, 1)


def sofort_html():
    html = SOFORT_HTML.read_text(encoding="utf-8")
    html = re.sub(r'(src=")((?:\./|/)?js/[A-Za-z0-9_-]+)\.min\.js(?:\?[^"]*)?"', r'\1\2.js"', html)
    html = re.sub(r'<script[^>]*src="https://[^"]*"[^>]*></script>', "", html)
    return html.replace("</head>", STUB_SOFORT, 1)


def gleiche_origin(js):
    # API-Host auf gleiche Origin. Ein leerer window-Wert wuerde nicht reichen,
    # der Ausdruck faellt dann auf die Produktion zurueck; also die Zeile selbst.
    return re.sub(r"var API_BASE = [^;]+;", "var API_BASE = '';", js, count=1)


def booking_js():
    return gleiche_origin((ROOT / "js" / "booking.js").read_text(encoding="utf-8"))


def sofort_js(name, query):
    angebote = query.get("angebote", [STATE["angebote"]])[0]
    if name == "sofort-angebote" and angebote == "leer":
        return "window.amSofortAngebote = [];\n", None
    if name == "sofort-angebote" and angebote == "fixture":
        liste = FIXTURE_ANGEBOTE.read_text(encoding="utf-8").strip()
        return "window.amSofortAngebote = " + liste + ";\n", FIXTURE_ANGEBOTE
    if name == "sofort-angebote" and angebote == "k6":
        liste = FIXTURE_K6_ANGEBOTE.read_text(encoding="utf-8").strip()
        vertrauen = FIXTURE_K6_VERTRAUEN.read_text(encoding="utf-8").strip()
        return ("window.amSofortAngebote = " + liste + ";\nwindow.amSofortVertrauen = "
                + vertrauen + ";\n"), FIXTURE_K6_ANGEBOTE
    datei = ROOT / "js" / (name + ".js")
    if name in DOUBLES and STATE[DOUBLES[name][0]] == "double":
        datei = ROOT / "tests" / "fixtures" / DOUBLES[name][1]
    if not datei.is_file():
        return None, datei
    return gleiche_origin(datei.read_text(encoding="utf-8")), datei


def seite(query, antwort):
    # Modus am Seitenaufruf, nicht am Server: sonst faerbt ein Test den naechsten.
    STATE["fixture"] = query.get("fixture", ["full"])[0]
    wunsch = query.get("antwort", [antwort])[0]
    STATE["antwort"] = wunsch if wunsch in ANTWORTEN else antwort
    STATE["kern"] = query.get("kern", [""])[0]
    STATE["buchen"] = query.get("buchen", [""])[0]
    STATE["angebote"] = query.get("angebote", [""])[0]
    stand = query.get("zahlung", [""])[0]
    if stand in ZAHLUNG:
        STATE["zahlung"] = stand
    # Zurueck von der Bankseite traegt die Adresse den Vorgang, nicht den Modus: der bleibt.
    if not UUID4.match(stand):
        drin = query.get("drin", [""])[0]
        STATE["drin"] = drin if drin in DRIN_MODI else ""
    STATE["dienst"] = query.get("dienst", [""])[0]
    STATE["urteil"] = query.get("urteil", ["ok"])[0]
    STATE["gast"] = query.get("gast", [""])[0]


def gast_api():
    return json.loads(FIXTURE_GAST.read_text(encoding="utf-8"))


def gast_angebote(data, query):
    # dienst=an: das Zeichen des Dienstes an jedem Angebot, mit gastcode dazu Urteil und Gaestepreis.
    api = gast_api()
    for angebot in data["offers"]:
        angebot["gast"] = False
    eingabe = query.get("gastcode", [None])[0]
    if eingabe is None:
        return
    wert = eingabe.upper()
    for zeichen in api["codeform"]["eingabe"]["entfernen"]:
        wert = wert.replace(zeichen, "")
    urteile = api["buchungsstrecke"]["angebote"]["antwort"]["gastcode"]
    urteil = STATE["urteil"] if STATE["urteil"] in urteile else "ok"
    data["gastcode"] = urteil if re.match(api["codeform"]["muster"], wert) else "unbekannt"
    if data["gastcode"] != "ok":
        return
    for angebot in [a for a in data["offers"] if a.get("category") == "Non-Refundable"]:
        gast = dict(angebot, gast=True, ratePlanId="MOCK-GASTPREIS-" + angebot["unitGroupId"],
                    ratePlanCode="MOCK_GASTPREIS", ratePlanName="Mock Gaestepreis")
        for feld in ("totalGrossAmount", "averagePerNight"):
            if isinstance(angebot.get(feld), dict):
                gast[feld] = dict(angebot[feld], amount=round(angebot[feld]["amount"] - 20, 2))
        data["offers"].append(gast)


def gast_antwort(pfad):
    # (Status, Body) einer Route /api/gast/*; Status None heisst: Verbindung ohne Antwort schliessen.
    api = gast_api()
    if STATE["dienst"] != "an":
        return api["aus_status"], {}
    zustaende = api["zustaende"]
    wahl = zustaende.get(STATE["gast"])
    if not wahl or pfad not in wahl["routen"]:
        wahl = next(z for z in zustaende.values() if pfad in z["routen"])
    if wahl["status"] is None or not wahl["antwort"]:
        return wahl["status"], {}
    form = api["codeform"]
    code = form["praefix"] + form["alphabet"][3:3 + form["laenge"] - len(form["praefix"])]
    bis = (datetime.date.today() + datetime.timedelta(days=365)).isoformat()
    return wahl["status"], {"status": wahl["antwort"], "code": code, "gueltigBis": bis}


def offers(query):
    modus = query.get("fixture", [STATE["fixture"]])[0]
    quelle = {"kurtaxe": FIXTURE_KURTAXE, "k6": FIXTURE_K6}.get(modus, FIXTURE)
    data = json.loads(quelle.read_text(encoding="utf-8"))
    data["arrival"] = query.get("arrival", [data["arrival"]])[0]
    data["departure"] = query.get("departure", [data["departure"]])[0]
    data["adults"] = int(query.get("adults", ["2"])[0] or 2)
    try:
        day = lambda s: datetime.datetime.strptime(s, "%Y-%m-%d")
        data["nights"] = max(1, (day(data["departure"]) - day(data["arrival"])).days)
    except ValueError:
        pass
    if modus == "empty":
        data["offers"] = []
    if STATE["dienst"] == "an":
        gast_angebote(data, query)
    if STATE["drin"]:
        data["zahlung"] = "drin"
    return data


def drin_js():
    # Adyen-Host auf gleiche Origin, Pruefsummen auf die des Doubles: der Browser prueft sie wirklich.
    js = (ROOT / "js" / "zahlung-drin.js").read_text(encoding="utf-8")
    js = js.replace("https://checkoutshopper-{umgebung}.cdn.adyen.com/", "/")
    for name, inhalt in (("SRI_JS", DRIN_DOUBLE.read_bytes()), ("SRI_CSS", DRIN_STIL.encode("utf-8"))):
        summe = base64.b64encode(hashlib.sha384(inhalt).digest()).decode("ascii")
        js = re.sub(r"var %s = '[^']*';" % name, lambda _: "var %s = 'sha384-%s';" % (name, summe), js)
    return js


def drin_start(body):
    anzeige = body.get("anzeige")
    upsells = body.get("upsells", [])
    if (not UUID4.match(str(body.get("sitzung"))) or body.get("seite") not in DRIN_SEITEN
            or type(anzeige) is not int or not isinstance(body.get("booker"), dict)
            or not isinstance(upsells, list) or not all(isinstance(u, str) for u in upsells)):
        return 400, {"error": "form"}
    if STATE["drin"] in ("aus", "betrag"):
        return 409, {"grund": STATE["drin"]}
    vorgang = str(uuid.uuid4())
    DRIN_VORGAENGE[vorgang] = {"sitzung": body["sitzung"], "seite": body["seite"], "modus": STATE["drin"],
                               "ergebnis": "abgelehnt", "versuche": 0, "gefragt": 0, "abbrueche": 0}
    return 200, {"vorgang": vorgang, "betrag": anzeige, "waehrung": "CHF", "umgebung": "test", "clientKey": "test_HARNESS",
                 "methoden": {"paymentMethods": [{"type": "scheme", "name": "Cards"}]}}


def drin_ausgang(ergebnis):
    return 200, dict({"ergebnis": ergebnis}, **({"buchung": "TEST-0001"} if ergebnis == "gebucht" else {}))


def drin_antwort(weg, body, origin):
    # (Status, Antwort) nach K2; ein unberuehrter Vorgang heisst bei stand abgelehnt.
    # Ein begonnener Vorgang behaelt seinen Modus, auch wenn die Seite ohne drin neu geladen wird.
    if weg == "start":
        return drin_start(body) if STATE["drin"] else (404, {})
    v = DRIN_VORGAENGE.get(body.get("vorgang"))
    if v is None:
        return 404, {"error": "vorgang"}
    if weg == "zahlen":
        daten = body.get("daten")
        if not isinstance(daten, dict) or "paymentMethod" not in daten or set(daten) - DRIN_DATEN:
            return 400, {"error": "form"}
        if body.get("sitzung") != v["sitzung"]:
            return 403, {"error": "sitzung"}
        v["versuche"] += 1
        v["ergebnis"] = "gebucht" if v["modus"] in ("ok", "stumm") else "aktion" if v["modus"].startswith("bank_") else v["modus"]
        if v["ergebnis"] == "aktion":
            return 200, {"ergebnis": "aktion", "action": {
                "type": "redirect", "method": "GET", "paymentMethodType": "scheme",
                "url": origin + "/__mock/bank?vorgang=" + body["vorgang"]}}
    elif weg == "details":
        ergebnis = (body.get("details") or {}).get("redirectResult")
        if not ergebnis:
            return 400, {"error": "form"}
        if v["ergebnis"] == "aktion":
            v["ergebnis"] = "gebucht" if ergebnis == "HARNESS+ok" else "abgelehnt"
    elif v["ergebnis"] == "aktion":  # liegt bei der Bank
        if body.get("abbrechen") is True and body.get("sitzung") == v["sitzung"]:
            v["abbrueche"] += 1
            if v["modus"] == "bank_klemmt" and v["abbrueche"] == 1:
                return 429, {"error": "limit"}
            v["ergebnis"] = "gebucht" if v["modus"] == "bank_doch" else "abgelehnt"
        else:
            return 200, {"ergebnis": "pruefung", "bank": True}
    elif v["ergebnis"] == "pruefung":
        v["gefragt"] += 1
        if v["gefragt"] >= 3:
            v["ergebnis"] = "gebucht"
    return drin_ausgang(v["ergebnis"])


def drin_bank(query):
    vorgang = query.get("vorgang", [""])[0]
    v = DRIN_VORGAENGE.get(vorgang)
    if v is None:
        return None
    ziel = DRIN_SEITEN[v["seite"]] + "?zahlung=" + vorgang + "&redirectResult="
    knoepfe = "".join('<p><a id="%s" href="%s">%s</a></p>' % (name, ziel + quote(wert, safe=""), text)
                      for name, wert, text in (("ja", "HARNESS+ok", "Freigeben"), ("nein", "HARNESS+nein", "Ablehnen")))
    knoepfe += '<p><a id="ohne" href="%s">Zurueck ohne Ergebnis</a></p>' % ziel.split("&")[0]
    return "<!doctype html><meta charset=utf-8><title>Bank (Harness)</title><h1>Bank (Harness)</h1>" + knoepfe


def drin_protokoll(body):
    # Gast und Zahlungsdaten nur als Schluessel.
    body = ohne_gast(body)
    if isinstance(body, dict):
        for name in ("daten", "details"):
            if isinstance(body.get(name), dict):
                body[name] = sorted(body[name])
        if body.get("comment"):
            body["comment"] = "<redacted>"
    return body


def zustand():
    with LOCK:
        n, z = len(LOG), len(DRIN_LOG)
    return dict(STATE, protokoll=n, zahlungen=z, antworten=sorted(ANTWORTEN))


def ohne_gast(body):
    # Gaestefelder ohne Inhalt: die Schluessel bleiben pruefbar, die Werte nie im Log.
    if isinstance(body, dict) and isinstance(body.get("booker"), dict):
        body["booker"] = {k: ("<redacted>" if v not in (None, "") else v)
                          for k, v in body["booker"].items()}
    if isinstance(body, dict) and body.get("gastcode"):
        body["gastcode"] = "<redacted>"
    return body


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, fmt, *args):
        pass

    def send_body(self, payload, ctype, status=200):
        body = payload.encode("utf-8") if isinstance(payload, str) else payload
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, data, status=200):
        self.send_body(json.dumps(data), "application/json", status)

    def fehlt(self, datei):
        pfad = datei.relative_to(ROOT).as_posix()
        self.send_body(f"{pfad} fehlt im Repo (Harness, Bauplan mulin-sofortbuchung)\n",
                       "text/plain; charset=utf-8", 404)

    def zahlung_drin(self, weg, raw):
        try:
            body = json.loads(raw)
        except ValueError:
            body = None
        if weg not in ("start", "zahlen", "details", "stand") or not isinstance(body, dict):
            return self.send_json({}, 404 if isinstance(body, dict) else 400)
        if weg == "start" and STATE["drin"] == "stumm":
            time.sleep(DRIN_STUMM_S)
        with LOCK:
            status, antwort = drin_antwort(weg, body, "http://" + (self.headers.get("Host") or "localhost"))
            DRIN_LOG.append({"nr": len(DRIN_LOG) + 1, "weg": weg, "status": status,
                             "ergebnis": antwort.get("ergebnis") or antwort.get("grund") or "", "body": drin_protokoll(body)})
        self.send_json(antwort, status)

    def do_GET(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        if parsed.path in ("/", "/index.html"):
            seite(query, "standard")
            return self.send_body(index_html(), "text/html; charset=utf-8")
        if parsed.path in ("/sofortbuchung", "/sofortbuchung.html"):
            if not SOFORT_HTML.is_file():
                return self.fehlt(SOFORT_HTML)
            seite(query, "201")
            return self.send_body(sofort_html(), "text/html; charset=utf-8")
        if parsed.path in ("/gast", "/gast.html"):
            seite(query, "standard")
            return self.send_body((ROOT / "gast.html").read_text(encoding="utf-8"), "text/html; charset=utf-8")
        if parsed.path == "/js/gast-seite.js":
            return self.send_body(gleiche_origin((ROOT / "js" / "gast-seite.js").read_text(encoding="utf-8")),
                                  "text/javascript")
        if parsed.path == "/health":
            return self.send_body('{"status":"ok"}', "application/json")
        if parsed.path == "/api/offers":  # Angebote aus dem Fixture
            return self.send_body(json.dumps(offers(query)), "application/json")
        if parsed.path == "/__mock":
            wunsch = query.get("antwort", query.get("booking", [None]))[0]
            if wunsch is not None and wunsch not in ANTWORTEN:
                return self.send_json({"error": "unbekannte Antwort", "antworten": sorted(ANTWORTEN)}, 400)
            if wunsch is not None:
                STATE["antwort"] = wunsch
            for name in GAST_MODI:
                if name in query:
                    STATE[name] = query[name][0]
            if query.get("reset", [""])[0] == "1":
                with LOCK:
                    del LOG[:]
                    del DRIN_LOG[:]
            return self.send_json(zustand())
        if parsed.path == "/__mock/log":
            with LOCK:
                eintraege, zahlungen = list(LOG), list(DRIN_LOG)
            return self.send_json({"count": len(eintraege), "bookings": eintraege, "zahlungen": zahlungen})
        if parsed.path == "/__mock/bank":
            html = drin_bank(query)
            return self.send_body(html or "Vorgang unbekannt\n", "text/html; charset=utf-8", 200 if html else 404)
        if parsed.path == "/js/zahlung-drin.js":
            return self.send_body(drin_js(), "text/javascript")
        if DRIN_SDK.match(parsed.path):
            if parsed.path.endswith(".css"):
                return self.send_body(DRIN_STIL, "text/css")
            return self.send_body(DRIN_DOUBLE.read_bytes(), "text/javascript")
        if parsed.path == "/js/booking.js":
            return self.send_body(booking_js(), "text/javascript")
        treffer = SOFORT_JS.match(parsed.path)
        if treffer:
            js, datei = sofort_js(treffer.group(1), query)
            if js is None:
                return self.fehlt(datei)
            return self.send_body(js, "text/javascript")
        if parsed.path == "/js/local-api.js":
            return self.send_body("// vom Harness neutralisiert\n", "text/javascript")
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        if parsed.path == "/api/check-payment":
            return self.send_json(ZAHLUNG[STATE["zahlung"]])
        if parsed.path == "/api/cancel-booking":
            bezahlt = STATE["zahlung"] == "bezahlt"
            return self.send_json({"cancelled": not bezahlt, "reason": "paid" if bezahlt else ""})
        if parsed.path.startswith("/api/zahlung/"):
            return self.zahlung_drin(parsed.path[len("/api/zahlung/"):], raw)
        if parsed.path in gast_api()["routen"]:
            status, antwort = gast_antwort(parsed.path)
            if status is None:
                self.close_connection = True
                return
            return self.send_json(antwort, status)
        if parsed.path != "/api/bookings":
            self.send_response(404)
            self.end_headers()
            return
        try:
            body = json.loads(raw)
        except ValueError:
            body = {"_unparsed": True}
        body = ohne_gast(body)
        modus = STATE["antwort"]
        status, antwort = ANTWORTEN[modus]
        with LOCK:
            LOG.append({"nr": len(LOG) + 1, "antwort": modus, "status": status, "body": body})
        print("BOOKING_BODY " + json.dumps(body, sort_keys=True), flush=True)
        self.send_json(antwort, status)


if __name__ == "__main__":
    print("Harness auf http://localhost:%d (Wurzel %s)" % (PORT, ROOT), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
