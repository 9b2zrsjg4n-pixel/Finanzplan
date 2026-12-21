/* Finanzplaner – läuft komplett offline. Daten nur lokal (Gerätespeicher oder eingebettet). */
(function () {
  "use strict";
  var STORE = "fp-data-v1", FILTER_KEY = "fp-filter";
  var PALETTE = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  var OTHER = "var(--s7)";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------------- helpers ---------------- */
  var DAY = 864e5;
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fromIso(s) { if (!s) return null; var p = String(s).split("-"); if (p.length !== 3) return null; var d = new Date(+p[0], +p[1] - 1, +p[2]); return isNaN(d) ? null : d; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function diffDays(a, b) { return Math.round((a - b) / DAY); }
  var chfFmt = new Intl.NumberFormat("de-CH", { style: "currency", currency: "CHF", minimumFractionDigits: 2 });
  var chf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
  function chf(n) { return n == null || isNaN(n) ? "prüfen" : chfFmt.format(n); }
  function chfShort(n) { return n == null || isNaN(n) ? "–" : chf0.format(Math.round(n)); }
  function dCH(d) { return d ? d.toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "prüfen"; }
  var MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  function rel(d) {
    var n = diffDays(d, today());
    if (n === 0) return "heute"; if (n === 1) return "morgen"; if (n === -1) return "gestern";
    return n > 0 ? "in " + n + " Tagen" : "seit " + (-n) + " Tagen";
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // Keine IBAN / Kontonummern anzeigen
  function clean(s) {
    return String(s == null ? "" : s)
      .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g, "[entfernt]")
      .replace(/\b\d{2}-\d{4,8}-\d\b/g, "[entfernt]").trim();
  }
  function norm(s) { return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim(); }
  function initials(s) { var w = String(s || "?").replace(/[^A-Za-zÀ-ž0-9 ]/g, " ").trim().split(/\s+/); return ((w[0] || "?")[0] + ((w[1] || "")[0] || "")).toUpperCase(); }
  function hashColor(s) { var h = 0; s = String(s || ""); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return PALETTE[Math.abs(h) % PALETTE.length]; }

  function parseAmount(v) {
    if (typeof v === "number") return v;
    if (v == null) return null;
    var s = String(v).trim(); if (!s) return null;
    s = s.replace(/chf|fr\.?|sfr\.?/gi, "").replace(/[’'`\s]/g, "");
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(",", ".");
    s = s.replace(/\.-$/, "").replace(/[^0-9.\-]/g, "");
    var n = parseFloat(s); return isNaN(n) ? null : n;
  }
  function parseDate(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) { if (isNaN(v)) return null; var x = new Date(v.getTime() + 12 * 3600e3); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
    if (typeof v === "number" && v > 20000 && v < 80000) { var b = new Date(Date.UTC(1899, 11, 30) + v * DAY); return new Date(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()); }
    var s = String(v).trim(), m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/))) { var y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[2] - 1, +m[1]); }
    return null;
  }
  function factor(r) {
    var s = norm(r); if (!s) return null;
    if (/woch/.test(s)) return 52; if (/monat|mtl/.test(s)) return 12; if (/quart|viertel/.test(s)) return 4;
    if (/halbj|semester/.test(s)) return 2; if (/jahr|jahrl|jaehrl|p\.a/.test(s)) return 1; if (/einmal/.test(s)) return 0;
    return null;
  }
  function fristDays(f) {
    var s = norm(f), m = s.match(/(\d+)\s*(tag|woche|monat|jahr)/); if (!m) return null;
    var n = +m[1]; return m[2] === "tag" ? n : m[2] === "woche" ? n * 7 : m[2] === "monat" ? n * 30.4 : n * 365;
  }
  function statusOf(s) {
    var n = norm(s);
    if (/bezahlt|erledigt|paid/.test(n)) return "bezahlt";
    if (/offen|open|unbezahlt/.test(n)) return "offen";
    return n ? "prüfen" : "prüfen";
  }
  function kkStatus(s) {
    var n = norm(s);
    if (/zuruck|erstattet|ruckbezahlt|erledigt|bezahlt/.test(n)) return "zurück";
    if (/noch|offen|nicht/.test(n)) return "noch schicken";
    if (/eingeschickt|eingereicht|gesendet|geschickt|hochgeladen/.test(n)) return "eingeschickt";
    return n ? "prüfen" : "noch schicken";
  }
  function aboStatus(s) { return /gekundigt|beendet|storniert|aufgelost/.test(norm(s)) ? "gekündigt" : "läuft"; }
  function aktiv(a) { return a.status !== "gekündigt"; }
  function bereichOf(s, def) { var n = norm(s); if (/firma|bomela|geschaft/.test(n)) return "firma"; if (/privat/.test(n)) return "privat"; return def; }

  /* ---------------- XLSX import ---------------- */
  var SPEC = {
    rechnungen: [["quelle", ["quelle", "beleg", "fundort"]], ["bereich", ["bereich", "privat/firma"]], ["status", ["status"]], ["kategorie", ["kategorie"]], ["bezahltAm", ["bezahlt am"]],
      ["betrag", ["betrag", "chf", "summe", "preis"]], ["faellig", ["fallig", "due", "datum", "frist"]], ["absender", ["absender", "anbieter", "firma", "von", "name", "bezeichnung", "rechnung"]]],
    abos: [["quelle", ["quelle", "beleg"]], ["bereich", ["bereich"]], ["kategorie", ["kategorie"]], ["status", ["status"]], ["gekAm", ["gekundigt am", "kundigungsdatum", "gekundigt"]], ["endet", ["lauft bis", "endet", "lauft aus", "letzter tag"]], ["jahr", ["pro jahr", "jahreskosten", "/jahr", "kosten jahr"]],
      ["betrag", ["betrag", "chf", "preis"]], ["rhythmus", ["rhythmus", "intervall", "turnus", "periode"]], ["verl", ["verlangerung", "erneuerung", "laufzeit"]],
      ["frist", ["kundigung", "frist"]], ["name", ["name", "abo", "anbieter", "bezeichnung", "posten", "was", "fixkost"]]],
    einnahmen: [["quelle", ["quelle", "beleg"]], ["bereich", ["bereich"]], ["betrag", ["betrag", "chf"]], ["rhythmus", ["rhythmus", "intervall", "turnus"]],
      ["datum", ["datum", "monat", "eingang"]], ["name", ["art", "bezeichnung", "einnahme", "name", "was", "posten", "von", "arbeitgeber"]]],
    steuern: [["quelle", ["quelle", "beleg"]], ["status", ["status", "vorhanden"]], ["woher", ["woher", "bemerkung", "notiz", "hinweis", "kommentar"]],
      ["punkt", ["punkt", "unterlage", "dokument", "thema", "was", "position"]]],
    kk: [["quelle", ["quelle", "beleg"]], ["status", ["status"]], ["rueck", ["ruckerstatt", "zuruck", "erstattet", "ruckzahlung"]], ["betrag", ["betrag", "chf", "rechnungsbetrag"]],
      ["datum", ["datum", "behandlung"]], ["name", ["arzt", "leistung", "bezeichnung", "name", "was", "anbieter", "absender", "rechnung"]]],
    ziele: [["quelle", ["quelle", "notiz"]], ["gespart", ["gespart", "bereits", "stand", "aktuell", "erreicht"]], ["ziel", ["zielbetrag", "betrag", "chf", "summe"]], ["bis", ["bis", "datum", "termin", "wann"]],
      ["name", ["ziel", "name", "bezeichnung", "was", "wofur"]]],
    budget: [["quelle", ["quelle", "beleg", "notiz"]], ["bereich", ["bereich"]], ["betrag", ["pro monat", "betrag", "chf", "budget"]], ["name", ["topf", "kategorie", "name", "was", "posten", "bezeichnung"]]],
    firma: [["quelle", ["quelle", "beleg"]], ["status", ["status"]], ["kategorie", ["kategorie"]], ["art", ["art", "typ"]], ["jahr", ["pro jahr", "jahreskosten"]],
      ["betrag", ["betrag", "chf"]], ["rhythmus", ["rhythmus", "intervall"]], ["datum", ["fallig", "datum", "verlangerung"]],
      ["name", ["absender", "bezeichnung", "name", "kunde", "anbieter", "posten", "was"]]]
  };
  function findSheet(wb, keys) {
    var names = wb.SheetNames;
    for (var k = 0; k < keys.length; k++) for (var i = 0; i < names.length; i++) if (norm(names[i]).indexOf(keys[k]) >= 0) return wb.Sheets[names[i]];
    return null;
  }
  function rowsOf(ws, spec) {
    if (!ws) return [];
    var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    var h = -1;
    for (var i = 0; i < Math.min(rows.length, 10); i++) if (rows[i].filter(function (c) { return String(c).trim(); }).length >= 2) { h = i; break; }
    if (h < 0) return [];
    var head = rows[h].map(norm), map = {}, used = {};
    spec.forEach(function (f) {
      for (var c = 0; c < head.length; c++) {
        if (used[c] || !head[c]) continue;
        if (f[1].some(function (k) { return head[c].indexOf(k) >= 0; })) { map[f[0]] = c; used[c] = 1; return; }
      }
    });
    var last = spec[spec.length - 1][0];
    if (map[last] == null) for (var c2 = 0; c2 < head.length; c2++) if (!used[c2]) { map[last] = c2; break; }
    return rows.slice(h + 1).filter(function (r) { return r.some(function (c) { return String(c).trim(); }); }).map(function (r) {
      var o = {}; Object.keys(map).forEach(function (k) { o[k] = r[map[k]]; }); return o;
    });
  }
  function fromWorkbook(wb, fileDate) {
    var D = { meta: { demo: false, updated: iso(fileDate || today()), source: "Finanzen.xlsx" }, rechnungen: [], abos: [], einnahmen: [], steuern: [], firma: [], budget: [] };
    D.kk = []; D.ziele = [];
    rowsOf(findSheet(wb, ["krankenkass", "ruckforder", "gesundheit"]), SPEC.kk).forEach(function (r) {
      if (!String(r.name || "").trim()) return; var d = parseDate(r.datum);
      D.kk.push({ name: clean(r.name), betrag: parseAmount(r.betrag), datum: d ? iso(d) : "", status: kkStatus(r.status), rueck: parseAmount(r.rueck), quelle: clean(r.quelle) });
    });
    rowsOf(findSheet(wb, ["sparziel", "ziele", "sparen"]), SPEC.ziele).forEach(function (r) {
      if (!String(r.name || "").trim()) return; var d = parseDate(r.bis);
      D.ziele.push({ name: clean(r.name), ziel: parseAmount(r.ziel), gespart: parseAmount(r.gespart) || 0, bis: d ? iso(d) : "", quelle: clean(r.quelle) });
    });
    rowsOf(findSheet(wb, ["budget", "topf", "topfe"]), SPEC.budget).forEach(function (r) {
      if (!String(r.name || "").trim()) return;
      D.budget.push({ name: clean(r.name), betrag: parseAmount(r.betrag), quelle: clean(r.quelle), bereich: bereichOf(r.bereich, "privat") });
    });
    rowsOf(findSheet(wb, ["rechnung"]), SPEC.rechnungen).forEach(function (r) {
      if (!String(r.absender || "").trim() && r.betrag === "") return;
      D.rechnungen.push({ absender: clean(r.absender) || "prüfen", kategorie: clean(r.kategorie), betrag: parseAmount(r.betrag), faellig: (parseDate(r.faellig) && iso(parseDate(r.faellig))) || "", status: statusOf(r.status), bezahltAm: (parseDate(r.bezahltAm) && iso(parseDate(r.bezahltAm))) || "", quelle: clean(r.quelle), bereich: bereichOf(r.bereich, "privat") });
    });
    rowsOf(findSheet(wb, ["abo", "fixkost"]), SPEC.abos).forEach(function (r) {
      if (!String(r.name || "").trim()) return;
      var b = parseAmount(r.betrag), f = factor(r.rhythmus), j = parseAmount(r.jahr);
      if (j == null && b != null && f != null) j = b * f;
      var v = parseDate(r.verl), ga = parseDate(r.gekAm), en = parseDate(r.endet);
      D.abos.push({ status: aboStatus(r.status), gekAm: ga ? iso(ga) : "", endet: en ? iso(en) : "", name: clean(r.name), kategorie: clean(r.kategorie) || "Übrige", betrag: b, rhythmus: clean(r.rhythmus) || "prüfen", jahr: j, verl: v ? iso(v) : "", verlText: v ? "" : clean(r.verl), frist: clean(r.frist), quelle: clean(r.quelle), bereich: bereichOf(r.bereich, "privat") });
    });
    rowsOf(findSheet(wb, ["einnahm"]), SPEC.einnahmen).forEach(function (r) {
      if (!String(r.name || "").trim()) return;
      var d = parseDate(r.datum);
      D.einnahmen.push({ name: clean(r.name), betrag: parseAmount(r.betrag), rhythmus: clean(r.rhythmus), datum: d ? iso(d) : "", quelle: clean(r.quelle), bereich: bereichOf(r.bereich, "privat") });
    });
    rowsOf(findSheet(wb, ["steuer"]), SPEC.steuern).forEach(function (r) {
      if (!String(r.punkt || "").trim()) return;
      D.steuern.push({ punkt: clean(r.punkt), status: clean(r.status), woher: clean(r.woher), quelle: clean(r.quelle) });
    });
    rowsOf(findSheet(wb, ["firma", "bomela"]), SPEC.firma).forEach(function (r) {
      if (!String(r.name || "").trim()) return;
      var d = parseDate(r.datum), b = parseAmount(r.betrag), f = factor(r.rhythmus), j = parseAmount(r.jahr);
      if (j == null && b != null && f != null) j = b * f;
      D.firma.push({ art: clean(r.art), name: clean(r.name), kategorie: clean(r.kategorie), betrag: b, rhythmus: clean(r.rhythmus), jahr: j, datum: d ? iso(d) : "", status: clean(r.status), quelle: clean(r.quelle) });
    });
    return D;
  }

  /* Firma-Zeilen in die Register einsortieren */
  function expand(D) {
    var R = { meta: D.meta, rechnungen: D.rechnungen.slice(), abos: D.abos.slice(), einnahmen: D.einnahmen.slice(), steuern: D.steuern, firma: D.firma, budget: (D.budget || []).slice(), kk: (D.kk || []).slice(), ziele: (D.ziele || []).slice() };
    D.firma.forEach(function (f) {
      var a = norm(f.art);
      if (/rechnung|ausgabe|beleg/.test(a)) R.rechnungen.push({ absender: f.name, kategorie: f.kategorie, betrag: f.betrag, faellig: f.datum, status: statusOf(f.status), quelle: f.quelle, bereich: "firma" });
      else if (/abo|fix|lizenz|vertrag/.test(a)) R.abos.push({ name: f.name, kategorie: f.kategorie || "Firma", betrag: f.betrag, rhythmus: f.rhythmus || "prüfen", jahr: f.jahr, verl: f.datum, frist: "", quelle: f.quelle, bereich: "firma" });
      else if (/einnahm|ertrag|honorar|auftrag/.test(a)) R.einnahmen.push({ name: f.name, betrag: f.betrag, rhythmus: f.rhythmus, datum: f.datum, quelle: f.quelle, bereich: "firma" });
    });
    return R;
  }

  /* ---------------- demo data ---------------- */
  function demo() {
    var t = today(), o = function (n) { return iso(addDays(t, n)); };
    var Q = "Beispiel – keine echten Daten";
    return {
      meta: { demo: true, updated: iso(t), source: "Beispieldaten" },
      rechnungen: [
        { absender: "Krankenkasse – Prämie Januar", kategorie: "Versicherung", betrag: 312.4, faellig: o(20), status: "offen", quelle: Q, bereich: "privat" },
        { absender: "Handy-Anbieter", kategorie: "Telefon & Internet", betrag: 79.9, faellig: o(-4), status: "offen", quelle: Q, bereich: "privat" },
        { absender: "Steuern – Rate", kategorie: "Steuern", betrag: 450, faellig: o(35), status: "offen", quelle: Q, bereich: "privat" },
        { absender: "Radio/TV-Abgabe", kategorie: "Abgaben", betrag: 335, faellig: o(48), status: "prüfen", quelle: Q, bereich: "privat" },
        { absender: "Zahnarzt", kategorie: "Gesundheit", betrag: 186, faellig: o(-15), status: "bezahlt", quelle: Q, bereich: "privat" },
        { absender: "Druckerei (Firma)", kategorie: "Material", betrag: 240, faellig: o(12), status: "offen", quelle: Q, bereich: "firma" }
      ],
      abos: [
        { name: "Miete", kategorie: "Wohnen", betrag: 1450, rhythmus: "monatlich", jahr: 17400, verl: "", frist: "3 Monate", quelle: Q, bereich: "privat" },
        { name: "Krankenkasse", kategorie: "Versicherungen", betrag: 312.4, rhythmus: "monatlich", jahr: 3748.8, verl: o(21), frist: "30.11.", quelle: Q, bereich: "privat" },
        { name: "Hausratversicherung", kategorie: "Versicherungen", betrag: 240, rhythmus: "jährlich", jahr: 240, verl: o(110), frist: "3 Monate", quelle: Q, bereich: "privat" },
        { name: "Handy-Abo", kategorie: "Telefon & Internet", betrag: 49.9, rhythmus: "monatlich", jahr: 598.8, verl: "", frist: "2 Monate", quelle: Q, bereich: "privat" },
        { name: "Internet zuhause", kategorie: "Telefon & Internet", betrag: 59, rhythmus: "monatlich", jahr: 708, verl: "", frist: "1 Monat", quelle: Q, bereich: "privat" },
        { name: "Auto-Versicherung", kategorie: "Auto & Mobilität", betrag: 980, rhythmus: "jährlich", jahr: 980, verl: o(52), frist: "3 Monate", quelle: Q, bereich: "privat" },
        { name: "Halbtax", kategorie: "Auto & Mobilität", betrag: 190, rhythmus: "jährlich", jahr: 190, verl: o(40), frist: "", quelle: Q, bereich: "privat" },
        { name: "Fitness", kategorie: "Freizeit & Abos", betrag: 89, rhythmus: "monatlich", jahr: 1068, verl: o(75), frist: "1 Monat", quelle: Q, bereich: "privat" },
        { name: "Musik-Streaming", kategorie: "Freizeit & Abos", betrag: 13.95, rhythmus: "monatlich", jahr: 167.4, verl: "", frist: "", quelle: Q, bereich: "privat" },
        { name: "Video-Streaming", kategorie: "Freizeit & Abos", betrag: 20.9, rhythmus: "monatlich", jahr: 250.8, verl: "", frist: "", quelle: Q, bereich: "privat" },
        { name: "Design-Software", kategorie: "Firma", betrag: 110, rhythmus: "jährlich", jahr: 110, verl: o(28), frist: "", quelle: Q, bereich: "firma" },
        { name: "Webseite & Domain", kategorie: "Firma", betrag: 15, rhythmus: "monatlich", jahr: 180, verl: "", frist: "", quelle: Q, bereich: "firma" }
      ],
      einnahmen: [
        { name: "Lohn", betrag: 5200, rhythmus: "monatlich", datum: o(14), quelle: Q, bereich: "privat" },
        { name: "Nebenverdienst", betrag: 120, rhythmus: "monatlich", datum: o(-11), quelle: Q, bereich: "privat" },
        { name: "Auftrag Kundin (Firma)", betrag: 1200, rhythmus: "einmalig", datum: o(-30), quelle: Q, bereich: "firma" }
      ],
      steuern: [
        { punkt: "Lohnausweis 2026", status: "fehlt", woher: "kommt Jan/Feb vom Arbeitgeber", quelle: Q },
        { punkt: "Säule 3a Bescheinigung", status: "fehlt", woher: "Bank, meist im Januar", quelle: Q },
        { punkt: "Krankenkasse Prämienbescheinigung", status: "prüfen", woher: "Krankenkasse, Kundenportal", quelle: Q },
        { punkt: "Krankheitskosten", status: "prüfen", woher: "Rechnungen sammeln", quelle: Q },
        { punkt: "Weiterbildung TK", status: "vorhanden", woher: "Schulgeld-Bestätigung", quelle: Q },
        { punkt: "Bank- und Schuldenausweise per 31.12.", status: "fehlt", woher: "Banken, im Januar", quelle: Q },
        { punkt: "Auto", status: "prüfen", woher: "Fahrzeugausweis, Leasing/Kredit?", quelle: Q }
      ],
      firma: [
        { art: "Rechnung", name: "Druckerei (Firma)", kategorie: "Material", betrag: 240, rhythmus: "", jahr: null, datum: o(12), status: "offen", quelle: Q },
        { art: "Abo", name: "Design-Software", kategorie: "Software", betrag: 110, rhythmus: "jährlich", jahr: 110, datum: o(28), status: "", quelle: Q },
        { art: "Abo", name: "Webseite & Domain", kategorie: "Software", betrag: 15, rhythmus: "monatlich", jahr: 180, datum: "", status: "", quelle: Q },
        { art: "Einnahme", name: "Auftrag Kundin (Firma)", kategorie: "", betrag: 1200, rhythmus: "einmalig", jahr: null, datum: o(-30), status: "bezahlt", quelle: Q }
      ],
      kk: [
        { name: "Zahnarzt Kontrolle", betrag: 186, datum: o(-15), status: "noch schicken", rueck: null, quelle: Q },
        { name: "Physiotherapie (6x)", betrag: 432, datum: o(-40), status: "eingeschickt", rueck: null, quelle: Q },
        { name: "Hausarzt", betrag: 145.6, datum: o(-70), status: "zurück", rueck: 131.05, quelle: Q },
        { name: "Apotheke", betrag: 38.9, datum: o(-8), status: "noch schicken", rueck: null, quelle: Q }
      ],
      ziele: [
        { name: "Ferien Kroatien", ziel: 2500, gespart: 900, bis: iso(new Date(t.getFullYear() + 1, 6, 1)), quelle: Q },
        { name: "Notgroschen (3 Monate)", ziel: 6000, gespart: 2400, bis: iso(new Date(t.getFullYear() + 1, 11, 31)), quelle: Q }
      ],
      budget: [
        { name: "Tanken", betrag: 150, quelle: Q, bereich: "privat" },
        { name: "Lebensmittel", betrag: 450, quelle: Q, bereich: "privat" },
        { name: "Freizeit & Ausgang", betrag: 200, quelle: Q, bereich: "privat" }
      ],
      _demoExpanded: true
    };
  }

  /* ---------------- state ---------------- */
  var PEND = "fp-pending-v1";
  function getPending() { try { return JSON.parse(localStorage.getItem(PEND) || "[]"); } catch (e) { return []; } }
  function setPending(a) { localStorage.setItem(PEND, JSON.stringify(a)); }
  function pendKey(t, name, betrag) { return t + "|" + norm(name) + "|" + (betrag == null ? "" : Number(betrag).toFixed(2)); }
  function mergePending() {
    getPending().forEach(function (p) {
      var f = p.f, tag = { pending: true, pid: p.id, saved: !!p.exportedAt };
      if (p.t === "rechnung") D.rechnungen.push(Object.assign({ absender: f.name, kategorie: f.kategorie, betrag: f.betrag, faellig: f.datum, status: f.status || "offen", quelle: f.quelle, bereich: p.bereich }, tag));
      else if (p.t === "abo") { var fa = factor(f.rhythmus); D.abos.push(Object.assign({ name: f.name, kategorie: f.kategorie || "Übrige", betrag: f.betrag, rhythmus: f.rhythmus, jahr: f.betrag != null && fa != null ? f.betrag * fa : null, verl: f.datum, frist: f.frist, quelle: f.quelle, bereich: p.bereich }, tag)); }
      else if (p.t === "kk") (D.kk = D.kk || []).push(Object.assign({ name: f.name, betrag: f.betrag, datum: f.datum, status: f.status || "noch schicken", rueck: null, quelle: f.quelle }, tag));
      else if (p.t === "ziel") (D.ziele = D.ziele || []).push(Object.assign({ name: f.name, ziel: f.betrag, gespart: parseAmount(f.gespart) || 0, bis: f.datum, quelle: f.quelle }, tag));
      else if (p.t === "topf") (D.budget = D.budget || []).push(Object.assign({ name: f.name, betrag: f.betrag, quelle: f.quelle, bereich: p.bereich }, tag));
      else if (p.t === "einnahme") D.einnahmen.push(Object.assign({ name: f.name, betrag: f.betrag, rhythmus: f.rhythmus, datum: f.datum, quelle: f.quelle, bereich: p.bereich }, tag));
      if (p.bereich === "firma" && /rechnung|abo|einnahme/.test(p.t)) D.firma.push(Object.assign({ art: p.t === "rechnung" ? "Rechnung" : p.t === "abo" ? "Abo" : "Einnahme", name: f.name, kategorie: f.kategorie, betrag: f.betrag, rhythmus: f.rhythmus, datum: f.datum, status: f.status || "", quelle: f.quelle }, tag));
    });
  }
  var dueAll = false, catOpen = null, tasksAll = false;
  var RAW, D, filter = localStorage.getItem(FILTER_KEY) || "privat", tab = "home";
  function load() {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem(STORE) || "null"); } catch (e) { }
    var emb = window.FP_EMBED || null;
    if (!emb && window.FP_EMBED_XLSX && typeof XLSX !== "undefined") {
      try {
        var at = window.FP_EMBED_AT ? new Date(window.FP_EMBED_AT) : today();
        emb = fromWorkbook(XLSX.read(window.FP_EMBED_XLSX, { type: "base64", cellDates: true }), at);
        emb.meta.source = "Finanzen.xlsx (fest eingebaut)"; emb.meta.builtAt = window.FP_EMBED_AT || "";
      } catch (e) { emb = null; }
    }
    if (emb && stored && stored.meta && emb.meta && (stored.meta.importedAt || "") > (emb.meta.builtAt || "")) RAW = stored;
    else RAW = emb || stored || demo();
    D = RAW._demoExpanded ? JSON.parse(JSON.stringify(RAW)) : expand(RAW);
    mergePending();
    applyChanges();
  }
  /* lokale Änderungen (Status Krankenkasse, Abo-Check, Sparstand) */
  var CHG = "fp-changes-v1";
  function getChanges() { try { return JSON.parse(localStorage.getItem(CHG) || "{}"); } catch (e) { return {}; } }
  function setChange(key, feld, wert, info) { var c = getChanges(); c[key + "#" + feld] = { key: key, feld: feld, wert: wert, info: info, at: new Date().toISOString() }; localStorage.setItem(CHG, JSON.stringify(c)); }
  function applyChanges() {
    var c = getChanges(), byKey = {};
    Object.keys(c).forEach(function (k) { var x = c[k]; (byKey[x.key] = byKey[x.key] || []).push(x); });
    function ap(type, arr, nf, af) {
      arr.forEach(function (it) {
        var key = it._key || pendKey(type, it[nf], it[af]); it._key = key;
        var L = byKey[key]; if (type === "abo") it.check = "";
        if (!L) return;
        L.forEach(function (x) { if (x.feld === "check") it.check = x.wert; else { it[x.feld] = x.wert; it.changed = true; } });
        if (type === "abo") { var f = factor(it.rhythmus); if (it.betrag != null && f != null) it.jahr = it.betrag * f; }
      });
    }
    ap("rechnung", D.rechnungen, "absender", "betrag"); ap("abo", D.abos, "name", "betrag"); ap("einnahme", D.einnahmen, "name", "betrag");
    ap("kk", D.kk || [], "name", "betrag"); ap("ziel", D.ziele || [], "name", "ziel");
  }

  function inF(x) { return filter === "alle" || (x.bereich || "privat") === filter; }

  /* ---------------- computations ---------------- */
  function calc() {
    var t = today(), lim = addDays(t, 60);
    var abos = D.abos.filter(inF).filter(aktiv), rech = D.rechnungen.filter(inF), ein = D.einnahmen.filter(inF);
    var year = 0, unknown = 0;
    abos.forEach(function (a) { if (a.jahr != null && !isNaN(a.jahr)) year += a.jahr; else unknown++; });
    var due = [];
    rech.forEach(function (r) {
      if (r.status === "bezahlt") return; var d = fromIso(r.faellig);
      if (!d) { due.push({ date: null, title: r.absender, sub: "Rechnung · Datum prüfen", amt: r.betrag, over: false, kind: "Rechnung", t: "rechnung", key: r._key }); return; }
      if (d <= lim) due.push({ date: d, title: r.absender, sub: "Rechnung" + (r.status === "prüfen" ? " · prüfen" : ""), amt: r.betrag, over: d < t, kind: "Rechnung", bereich: r.bereich, t: "rechnung", key: r._key });
    });
    abos.forEach(function (a) {
      var v = fromIso(a.verl); if (!v) return;
      if (v >= t && v <= lim) due.push({ date: v, title: a.name, sub: "Verlängerung · " + (a.rhythmus || ""), amt: a.betrag, over: false, kind: "Verlängerung", bereich: a.bereich, t: "abo", key: a._key });
      var fd = fristDays(a.frist);
      if (fd) { var k = addDays(v, -Math.round(fd)); if (k >= t && k <= lim) due.push({ date: k, title: a.name, sub: "Letzter Tag zum Kündigen (Frist " + a.frist + ")", amt: null, over: false, kind: "Kündigungsfrist", bereich: a.bereich, t: "abo", key: a._key }); }
    });
    D.abos.filter(inF).forEach(function (a) {
      if (aktiv(a)) return; var e = fromIso(a.endet);
      if (e && e >= t && e <= lim) due.push({ date: e, title: a.name, sub: "Gekündigt · läuft an diesem Tag aus", amt: null, over: false, kind: "Abo endet", bereich: a.bereich, t: "abo", key: a._key });
    });
    due.sort(function (a, b) { return (a.date || 0) - (b.date || 0); });
    var overdue = due.filter(function (x) { return x.over; });
    var open = rech.filter(function (r) { return r.status !== "bezahlt"; });
    var openSum = open.reduce(function (s, r) { return s + (r.betrag || 0); }, 0);
    var inYear = 0;
    ein.forEach(function (e) { var f = factor(e.rhythmus); if (f && e.betrag != null) inYear += e.betrag * f; });
    var cats = {};
    var catIt = {};
    abos.forEach(function (a) { if (a.jahr == null || isNaN(a.jahr)) return; var k = a.kategorie || "Übrige"; cats[k] = (cats[k] || 0) + a.jahr; (catIt[k] = catIt[k] || []).push({ n: a.name, m: a.jahr / 12, rh: a.rhythmus, key: a._key, k: k }); });
    var catList = Object.keys(cats).map(function (k) { return { k: k, v: cats[k], items: catIt[k] }; }).sort(function (a, b) { return b.v - a.v; });
    if (catList.length > 6) { var rest = catList.slice(5).reduce(function (s, c) { return s + c.v; }, 0), ri = catList.slice(5).reduce(function (s, c) { return s.concat(c.items); }, []); catList = catList.slice(0, 5).concat([{ k: "Übrige", v: rest, other: true, items: ri }]); }
    catList.forEach(function (c) { c.items.sort(function (a, b) { return b.m - a.m; }); });
    var st = D.steuern.map(function (s) { var n = norm(s.status); return /vorhanden|da|ok|erledigt/.test(n) && !/nicht/.test(n) ? "ok" : /fehlt|fehlend/.test(n) ? "miss" : "chk"; });
    return { year: year, month: year / 12, unknown: unknown, due: due, overdue: overdue, open: open, openSum: openSum, inYear: inYear, cats: catList, tax: st };
  }

  /* ---------------- icons ---------------- */
  var I = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    repeat: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
    up: '<path d="M4 17l6-6 4 4 7-7"/><path d="M15 8h6v6"/>',
    tax: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    firm: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    pin: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
    menu: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 18v-6M9 15l3 3 3-3"/>'
  };
  function ic(n) { return '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + I[n] + "</svg>"; }

  /* ---------------- render ---------------- */
  function greet() { var h = new Date().getHours(); return h < 5 ? "Gute Nacht" : h < 11 ? "Guten Morgen" : h < 17 ? "Guten Tag" : h < 22 ? "Guten Abend" : "Gute Nacht"; }
  function chip(txt, cls) { return '<span class="chip ' + (cls || "") + '">' + esc(txt) + "</span>"; }
  function statusChip(s) { return s === "bezahlt" ? chip("✓ bezahlt", "good") : s === "offen" ? chip("● offen", "wine") : chip("? prüfen", "warn"); }
  function areaChip(b) { return filter === "alle" && b === "firma" ? chip("bomela", "firm") : ""; }
  function pendChip(x) { return x.pending ? (x.saved ? chip("gesichert · kommt beim Update in die Tabelle", "firm") : chip("✎ neu · noch nicht gesichert", "warn")) : ""; }
  function pendDel(x) { return x.pending ? '<button class="del" data-act="delp" data-id="' + esc(x.pid) + '" aria-label="Eigenen Eintrag entfernen">×</button>' : ""; }
  function srcLine(q) { return q ? '<div class="src">' + ic("pin") + "<span>" + esc(q) + "</span></div>" : ""; }
  function banner() {
    var uns = unsaved();
    var pb = uns ? '<div class="banner pend" data-act="pendlist" role="button" tabindex="0"><div><b>' + uns + (uns > 1 ? ' Eingaben' : ' Eingabe') + ' noch nicht in Finanzen.xlsx.</b> Gemeint sind deine neuen Einträge und Änderungen in der App, keine Belege. <u>Antippen zum Ansehen</u></div><button data-act="export">Sichern</button></div>' : "";
    if (!RAW.meta.demo) { var up = fromIso(RAW.meta.updated), age = up ? diffDays(today(), up) : 0; return pb + (age > 7 ? '<div class="banner"><div><b>Daten ' + age + ' Tage alt.</b> Lade die neueste Finanzen.xlsx, damit alles stimmt.</div><button data-act="sheet">Laden</button></div>' : ""); }
    return pb + _demoBanner();
  }
  function _demoBanner() {
    return '<div class="banner"><div><b>Beispieldaten.</b> Das sind noch nicht deine Zahlen. Lade deine Finanzen.xlsx, dann erscheinen hier deine echten Daten.</div><button data-act="sheet">Laden</button></div>';
  }

  function renderHome(c) {
    var name = filter === "firma" ? "bomela" : "Lea", B = budget(), S = kkSum(), Z = D.ziele || [];
    var zp = Z.length ? Math.round(Z.reduce(function (s2, z) { return s2 + zielCalc(z).pct; }, 0) / Z.length * 100) : null;
    var h = banner();
    var showFree = filter !== "firma" && B.income;
    h += '<section class="hero"><div class="ring"></div><div class="ring b"></div>' +
      '<div class="hello">' + greet() + ", " + esc(name) + "</div>" +
      '<div class="label">' + (showFree ? "Frei für dich pro Monat" : "Fixkosten pro Monat") + "</div>" +
      '<div class="big num"><small>CHF</small><span data-count="' + Math.max(0, showFree ? B.free : c.month) + '">' + chfShort(showFree ? B.free : c.month) + "</span></div>" +
      '<div class="sub">' + (showFree ? "<div>Einnahmen<b class=\"num\">CHF " + chfShort(B.income) + "</b></div><div>Fixkosten<b class=\"num\">CHF " + chfShort(c.month) + "</b></div><div>Zur Seite legen<b class=\"num\">CHF " + chfShort(B.resNow + B.goals) + "</b></div>"
        : "<div>Pro Jahr<b class=\"num\">CHF " + chfShort(c.year) + "</b></div>") + "</div>" +
      '<div class="stamp">⟳ Stand ' + dCH(fromIso(RAW.meta.updated)) + " · " + esc(RAW.meta.source) + "</div></section>";
    h += '<div class="tiles four">' +
      '<button class="tile' + (c.overdue.length ? " alert" : "") + '" data-go="rech"><div class="t">Überfällig</div><div class="v num">' + c.overdue.length + '</div><div class="s">' + (c.overdue.length ? "⚠︎ ansehen" : "✓ keine") + "</div></button>" +
      '<button class="tile" data-go="rech"><div class="t">Offen</div><div class="v num">' + c.open.length + '</div><div class="s num">CHF ' + chfShort(c.openSum) + "</div></button>" +
      (filter !== "firma" ? '<button class="tile" data-go="kk"><div class="t">Krankenk.</div><div class="v num">' + S.by["noch schicken"].n + '</div><div class="s">einschicken</div></button>' +
        '<button class="tile" data-go="ziele"><div class="t">Sparziele</div><div class="v num">' + (zp == null ? "–" : zp + "%") + '</div><div class="s">erreicht</div></button>'
        : '<button class="tile" data-go="abos"><div class="t">Abos</div><div class="v num">' + D.abos.filter(inF).length + '</div><div class="s">Firma</div></button><button class="tile" data-go="firma"><div class="t">bomela</div><div class="v num">›</div><div class="s">Übersicht</div></button>') + "</div>";
    h += geldCard();
    h += renderTasks();
    h += '<div class="grid two">';
    var dueSum = c.due.reduce(function (s3, x) { return s3 + (x.amt || 0); }, 0);
    h += '<section class="card"><h2>Nächste 60 Tage <span class="hint">' + c.due.length + " Einträge" + (dueSum ? " · CHF " + chfShort(dueSum) : "") + "</span></h2>";
    if (!c.due.length) h += '<div class="empty">Nichts fällig. Geniess es ✨</div>';
    else {
      h += '<ul class="due">';
      var lastG = "", t0 = today();
      c.due.slice(0, dueAll ? 999 : 8).forEach(function (x) {
        var d = x.date, dd = d ? diffDays(d, t0) : null;
        var g = !d ? "Datum fehlt" : x.over ? "Überfällig" : dd <= 7 ? "Nächste 7 Tage" : dd <= 30 ? "In 8 bis 30 Tagen" : "In 31 bis 60 Tagen";
        if (g !== lastG) { h += '<li class="grp' + (x.over ? " bad" : "") + '">' + g + "</li>"; lastG = g; }
        h += '<li class="' + (x.over ? "over" : "") + '" data-act="open" data-t="' + x.t + '" data-key="' + esc(x.key) + '" role="button" tabindex="0" title="Antippen zum Bearbeiten"><div class="cal">' + (d ? '<div class="d">' + d.getDate() + '</div><div class="m">' + MON[d.getMonth()] + "</div>" : '<div class="d">?</div><div class="m">prüfen</div>') + "</div>" +
          '<div><div class="ttl">' + esc(x.title) + '</div><div class="meta"><span class="when">' + (d ? (x.over ? "überfällig " + rel(d) : rel(d)) : "Datum fehlt") + "</span><span>" + esc(x.sub) + "</span>" + areaChip(x.bereich) + "</div></div>" +
          '<div class="amt num">' + (x.amt != null ? chf(x.amt) : (x.kind === "Kündigungsfrist" ? chip("Frist", "warn") : x.kind === "Abo endet" ? chip("endet", "good") : "")) + '<span class="go">›</span></div></li>';
      });
      h += "</ul>";
      if (c.due.length > 8) h += '<button class="btn ghost slim" data-act="dueall">' + (dueAll ? "Weniger anzeigen" : "Alle " + c.due.length + " anzeigen") + "</button>";
      h += '<div class="mini" style="margin-top:6px">Eintrag antippen = direkt zum Eintrag und bearbeiten.</div>';
    }
    h += '<button class="btn ghost" data-act="ics">📅 In iPhone-Kalender übernehmen</button></section>';
    if (filter !== "firma") h += renderBudget().replace('<section class="card budget">', '<section class="card budget" style="margin:0">');
    h += "</div>";
    h += '<div class="grid two" style="margin-top:14px">';
    h += '<section class="card"><h2>Fixkosten nach Kategorie <span class="hint">CHF ' + chfShort(c.month) + ' pro Monat</span></h2><div id="cat-box">' + donut(c) + "</div></section>";
    h += '<section class="card"><h2>Zahlungsplan <span class="hint">nächste 12 Monate</span></h2><div id="plan-box">' + renderPlan() + "</div></section>";
    h += "</div>";
    h += '<p class="note">Daten aus Finanzen.xlsx · läuft offline<br>Keine Steuer- oder Finanzberatung. Bei Unsicherheit «prüfen».</p>';
    return h;
  }

  function donut(c) {
    var total = c.cats.reduce(function (s, x) { return s + x.v; }, 0);
    if (!total) return '<div class="empty">Noch keine Fixkosten erfasst.</div>';
    var R = 78, r = 52, cx = 85, cy = 85, a0 = -Math.PI / 2, paths = "", gap = c.cats.length > 1 ? 0.025 : 0;
    c.cats.forEach(function (x, i) {
      var frac = x.v / total, a1 = a0 + frac * Math.PI * 2, s = a0 + gap / 2, e = a1 - gap / 2;
      if (frac >= 0.9999) { s = -Math.PI / 2; e = s + Math.PI * 2 - 0.0001; }
      var large = e - s > Math.PI ? 1 : 0;
      var p = "M" + (cx + R * Math.cos(s)) + "," + (cy + R * Math.sin(s)) + " A" + R + "," + R + " 0 " + large + " 1 " + (cx + R * Math.cos(e)) + "," + (cy + R * Math.sin(e)) +
        " L" + (cx + r * Math.cos(e)) + "," + (cy + r * Math.sin(e)) + " A" + r + "," + r + " 0 " + large + " 0 " + (cx + r * Math.cos(s)) + "," + (cy + r * Math.sin(s)) + "Z";
      paths += '<path d="' + p + '" fill="' + (x.other ? OTHER : PALETTE[i]) + '" data-i="' + i + '" data-act="cat" data-tip="' + esc(x.k) + ": CHF " + chfShort(x.v) + " / Jahr (" + Math.round(frac * 100) + '%)"/>';
      a0 = a1;
    });
    var svg = '<svg viewBox="0 0 170 170" role="img" aria-label="Fixkosten nach Kategorie">' + paths +
      '<text x="85" y="80" text-anchor="middle" class="dc-l">pro Monat</text><text x="85" y="102" text-anchor="middle" class="dc-v num">' + chfShort(total / 12) + "</text></svg>";
    var lg = '<ul class="legend">' + c.cats.map(function (x, i) {
      var col = x.other ? OTHER : PALETTE[i];
      var open = catOpen === x.k;
      return '<li data-i="' + i + '" data-act="cat" class="' + (open ? "open" : "") + '" role="button" tabindex="0" aria-expanded="' + open + '"><span class="sw" style="background:' + col + '"></span><span>' + esc(x.k) + ' <small class="cnt">' + x.items.length + '</small></span><span class="v num">' + chfShort(x.v / 12) + '<span class="p">' + Math.round(x.v / total * 100) + '%</span><span class="chev">›</span></span><span class="bar"><i style="width:' + (x.v / c.cats[0].v * 100) + "%;background:" + col + '"></i></span></li>' +
        (open ? '<li class="catx">' + x.items.map(function (it) { return '<button data-act="open" data-t="abo" data-key="' + esc(it.key) + '" style="--c:' + col + '"><span>' + esc(it.n) + (x.other ? ' <small>' + esc(it.k) + "</small>" : "") + '</span><span class="num">' + chf(it.m) + (it.rh && factor(it.rh) !== 12 ? '<small>' + esc(it.rh) + ", pro Monat gerechnet</small>" : "") + "</span></button>"; }).join("") + "</li>" : "");
    }).join("") + "</ul>";
    return '<div class="donut-wrap">' + svg + "<div>" + lg + '<div style="font-size:11px;color:var(--ink-3);margin:6px 6px 0">CHF pro Monat · Anteil · Kategorie antippen = sehen, was drin ist</div>' + (function () { var nb = D.abos.filter(inF).filter(aktiv).filter(function (a) { return a.jahr == null || isNaN(a.jahr); }).map(function (a) { return a.name; }), ng = D.abos.filter(inF).filter(function (a) { return !aktiv(a); }).length; return nb.length || ng ? '<div style="font-size:11px;color:var(--ink-3);margin:6px 6px 0">Nicht mitgezählt: ' + [nb.length ? nb.length + " ohne Betrag (" + esc(nb.slice(0, 4).join(", ")) + (nb.length > 4 ? " …" : "") + ")" : "", ng ? ng + " gekündigt" : ""].filter(Boolean).join(" · ") + "</div>" : ""; })() + '</div></div>';
  }

  var regState = { rech: { q: "", f: "alle" }, abos: { q: "", f: "alle" }, ein: { q: "", f: "alle" }, tax: { q: "", f: "alle" }, firma: { q: "", f: "alle" }, kk: { q: "", f: "alle" } };
  function regShell(id, title, totLabel, totVal, filters) {
    var st = regState[id];
    return banner() + '<div class="reg-head"><h2>' + title + '</h2><div class="tot">' + totLabel + "<b class=\"num\">" + totVal + "</b></div></div>" +
      '<label class="search">' + ic("search") + '<input type="search" placeholder="Suchen …" data-q="' + id + '" value="' + esc(st.q) + '" autocomplete="off"></label>' +
      (filters ? '<div class="filters">' + filters.map(function (f) { return '<button data-f="' + id + '" data-v="' + f[0] + '" aria-pressed="' + (st.f === f[0]) + '">' + f[1] + "</button>"; }).join("") + "</div>" : "") +
      '<div class="list" id="list-' + id + '"></div>';
  }
  function match(q, arr) { if (!q) return true; var n = norm(q); return norm(arr.join(" ")).indexOf(n) >= 0; }

  function listRech() {
    var st = regState.rech, t = today();
    var rows = D.rechnungen.filter(inF).filter(function (r) {
      var d = fromIso(r.faellig), over = r.status !== "bezahlt" && d && d < t;
      if (st.f === "ueber" && !over) return false;
      if (st.f !== "alle" && st.f !== "ueber" && r.status !== st.f) return false;
      return match(st.q, [r.absender, r.kategorie, r.quelle, r.status, r.betrag]);
    }).sort(function (a, b) { var p = function (r) { return r.status === "bezahlt" ? 1 : 0; }; return p(a) - p(b) || (a.faellig || "9").localeCompare(b.faellig || "9"); });
    return rows.map(function (r) {
      var d = fromIso(r.faellig), over = r.status !== "bezahlt" && d && d < t;
      return '<div class="item' + (over ? " over" : "") + (r.status === "bezahlt" ? " paid" : "") + '" id="' + itemId(r._key) + '"><div class="av" style="background:' + (over ? "var(--bad)" : hashColor(r.absender)) + '">' + esc(initials(r.absender)) + "</div>" +
        '<div><div class="ttl">' + esc(r.absender) + '</div><div class="meta">' + statusChip(r.status) + (over ? chip("⚠︎ überfällig", "bad") : "") + areaChip(r.bereich) + pendChip(r) + clipK(r._key) +
        "<span>fällig " + (d ? dCH(d) + " · " + rel(d) : "prüfen") + "</span>" + (r.status === "bezahlt" && r.bezahltAm ? "<span>· bezahlt am " + dCH(fromIso(r.bezahltAm)) + "</span>" : "") + "</div>" +
        '<div class="kkseg">' + (r.status !== "bezahlt" ? '<button class="paybtn" data-act="paid" data-key="' + esc(r._key) + '" data-name="' + esc(r.absender) + '" data-v="bezahlt">✓ Als bezahlt abhaken</button>'
          : (r.changed ? '<button data-act="paid" data-key="' + esc(r._key) + '" data-name="' + esc(r.absender) + '" data-v="offen">↺ doch nicht bezahlt</button>' : "")) +
        '<button data-act="edit" data-t="rechnung" data-key="' + esc(r._key) + '">✎ Bearbeiten</button></div>' +
        srcLine(r.quelle) + pendDel(r) + "</div>" +
        '<div class="amt num">' + chf(r.betrag) + (r.kategorie ? "<small>" + esc(r.kategorie) + "</small>" : "") + "</div></div>";
    });
  }
  function listAbos() {
    var st = regState.abos;
    var rows = D.abos.filter(inF).filter(function (a) {
      if (st.f === "__check") return a.check === "kündigen?" && aktiv(a);
      if (st.f === "__gek") return !aktiv(a);
      if (st.f !== "alle" && (a.kategorie || "Übrige") !== st.f) return false;
      return match(st.q, [a.name, a.kategorie, a.rhythmus, a.quelle, a.frist, a.status]);
    }).sort(function (a, b) { return (aktiv(a) ? 0 : 1) - (aktiv(b) ? 0 : 1) || (b.jahr || 0) - (a.jahr || 0); });
    return rows.map(function (a) {
      var v = fromIso(a.verl), gek = !aktiv(a), k = esc(a._key), ga = fromIso(a.gekAm), en = fromIso(a.endet);
      var info = gek ? chip("✂︎ gekündigt" + (ga ? " am " + dCH(ga) : ""), "good") + (en ? "<span>" + (en < today() ? "beendet " : "läuft bis ") + dCH(en) + "</span>" : "")
        : "<span>" + (v ? "verlängert " + dCH(v) : a.verlText ? esc(a.verlText) : "Verlängerung –") + "</span>" + (a.frist ? "<span>· Kündigung " + esc(a.frist) + "</span>" : "");
      var btns = gek ? '<div class="kkseg"><button data-act="edit" data-t="abo" data-key="' + k + '">✎ Bearbeiten</button><button data-act="ungek" data-key="' + k + '" data-name="' + esc(a.name) + '">↺ doch nicht gekündigt</button></div>'
        : '<div class="kkseg check" role="group" aria-label="Abo-Check">' + [["", "✓ brauche ich"], ["kündigen?", "🤔 kündigen?"]].map(function (x) { return '<button data-act="abochk" data-key="' + k + '" data-name="' + esc(a.name) + '" data-v="' + x[0] + '" aria-pressed="' + ((a.check || "") === x[0]) + '">' + x[1] + "</button>"; }).join("") +
          '<button class="gekbtn" data-act="gek" data-key="' + k + '">✂︎ gekündigt</button><button data-act="edit" data-t="abo" data-key="' + k + '">✎ Bearbeiten</button></div>';
      return '<div class="item' + (gek ? " ended" : "") + '" id="' + itemId(a._key) + '"><div class="av" style="background:' + (gek ? "var(--sand-2)" : hashColor(a.kategorie)) + '">' + esc(initials(a.name)) + "</div>" +
        '<div><div class="ttl">' + esc(a.name) + '</div><div class="meta">' + '<span class="chip cat" style="--c:' + (gek ? "var(--sand-2)" : hashColor(a.kategorie)) + '">' + esc(a.kategorie || "Übrige") + "</span>" + chip(a.rhythmus || "prüfen") + areaChip(a.bereich) + pendChip(a) + clipK(a._key) + info + "</div>" +
        btns + srcLine(a.quelle) + pendDel(a) + "</div>" +
        '<div class="amt num">' + chf(a.betrag) + "<small>" + (gek ? "zählt nicht mehr" : a.jahr != null ? "CHF " + chfShort(a.jahr) + " / Jahr" : "Jahr prüfen") + "</small></div></div>";
    });
  }
  function listEin() {
    var st = regState.ein;
    return D.einnahmen.filter(inF).filter(function (e) { return match(st.q, [e.name, e.rhythmus, e.quelle]); }).sort(function (a, b) { return (b.betrag || 0) - (a.betrag || 0); }).map(function (e) {
      var d = fromIso(e.datum);
      return '<div class="item"><div class="av" style="background:var(--good)">' + esc(initials(e.name)) + "</div>" +
        '<div><div class="ttl">' + esc(e.name) + '</div><div class="meta">' + (e.rhythmus ? chip(e.rhythmus) : "") + areaChip(e.bereich) + pendChip(e) + clip("einnahme", e.name, e.betrag) + (d ? "<span>" + dCH(d) + "</span>" : "") + "</div>" + srcLine(e.quelle) + pendDel(e) + "</div>" +
        '<div class="amt num" style="color:var(--good)">+ ' + chf(e.betrag) + "</div></div>";
    });
  }
  function listTax() {
    var st = regState.tax, c = calc();
    return D.steuern.map(function (s, i) { return { s: s, k: c.tax[i] }; }).filter(function (x) {
      if (st.f !== "alle" && x.k !== st.f) return false; return match(st.q, [x.s.punkt, x.s.woher, x.s.quelle, x.s.status]);
    }).map(function (x) {
      var s = x.s, sym = x.k === "ok" ? "✓" : x.k === "miss" ? "!" : "?", lab = x.k === "ok" ? chip("✓ vorhanden", "good") : x.k === "miss" ? chip("! fehlt", "bad") : chip("? prüfen", "warn");
      return '<div class="item tax-item ' + x.k + '"><div class="av">' + sym + "</div><div><div class=\"ttl\">" + esc(s.punkt) + '</div><div class="meta">' + lab + (s.woher ? "<span>" + esc(s.woher) + "</span>" : "") + "</div>" + srcLine(s.quelle) + "</div><div></div></div>";
    });
  }
  function listFirma() {
    var st = regState.firma;
    return D.firma.filter(function (f) { if (st.f !== "alle" && norm(f.art).indexOf(st.f) < 0) return false; return match(st.q, [f.art, f.name, f.kategorie, f.quelle, f.status]); }).map(function (f) {
      var d = fromIso(f.datum), inc = /einnahm|ertrag|honorar|auftrag/.test(norm(f.art));
      return '<div class="item"><div class="av" style="background:#6a5ad0">' + esc(initials(f.name)) + "</div>" +
        '<div><div class="ttl">' + esc(f.name) + '</div><div class="meta">' + chip(f.art || "prüfen", "firm") + pendChip(f) + clip(/einnahm|ertrag|honorar|auftrag/.test(norm(f.art)) ? "einnahme" : /abo|fix|lizenz|vertrag/.test(norm(f.art)) ? "abo" : "rechnung", f.name, f.betrag) + (f.status ? chip(f.status) : "") + (f.rhythmus ? "<span>" + esc(f.rhythmus) + "</span>" : "") + (d ? "<span>" + dCH(d) + "</span>" : "") + "</div>" + srcLine(f.quelle) + "</div>" +
        '<div class="amt num"' + (inc ? ' style="color:var(--good)">+ ' : ">") + chf(f.betrag) + "</div></div>";
    });
  }
  var LISTS = { rech: listRech, abos: listAbos, ein: listEin, tax: listTax, firma: listFirma, kk: listKK };
  function fillList(id) {
    var el = $("#list-" + id); if (!el) return;
    var items = LISTS[id]();
    el.innerHTML = items.length ? items.join("") : '<div class="empty" style="grid-column:1/-1">Keine Einträge gefunden.</div>';
  }

  function render() {
    var c = calc();
    $("#v-home").innerHTML = renderHome(c);
    var cats = []; D.abos.filter(inF).forEach(function (a) { var k = a.kategorie || "Übrige"; if (cats.indexOf(k) < 0) cats.push(k); });
    $("#v-rech").innerHTML = regShell("rech", "Rechnungen", "offen", "CHF " + chfShort(c.openSum), [["alle", "Alle"], ["offen", "Offen"], ["ueber", "Überfällig"], ["prüfen", "Prüfen"], ["bezahlt", "Bezahlt"]]);
    var ac = aboCheck(), ng = D.abos.filter(inF).filter(function (a) { return !aktiv(a); }).length;
    $("#v-abos").innerHTML = regShell("abos", "Abos & Fixkosten", "pro Jahr", "CHF " + chfShort(c.year), [["alle", "Alle"], ["__check", "🤔 Abo-Check" + (ac.n ? " (" + ac.n + ")" : "")], ["__gek", "✂︎ Gekündigt" + (ng ? " (" + ng + ")" : "")]].concat(cats.map(function (k) { return [k, k]; }))) +
      (ac.n ? '<p class="note">Markiert zum Überdenken: CHF ' + chfShort(ac.year) + " pro Jahr Sparpotenzial. Kündigen machst du selbst.</p>" : '<p class="note">Tipp: Markiere Abos mit «🤔 kündigen?», dann siehst du dein Sparpotenzial.</p>');
    $("#v-ziele").innerHTML = renderZieleView();
    $("#v-mehr").innerHTML = renderMehr();
    $("#v-geld").innerHTML = renderGeld();
    $("#v-kk").innerHTML = regShell("kk", "Krankenkasse", "noch einschicken", String(kkSum().by["noch schicken"].n), [["alle", "Alle"], ["noch schicken", "Noch schicken"], ["eingeschickt", "Eingeschickt"], ["zurück", "Zurück"]]).replace('<label class="search">', renderKKView() + '<label class="search">') +
      '<button class="btn primary" data-act="addkk" style="margin-top:12px">＋ Arztrechnung erfassen</button><p class="note">Status hier ändern. Mit «Sichern» kommt er beim Update in Finanzen.xlsx.</p>';
    var back = '<button class="back" data-go="mehr">‹ Mehr</button>';
    $("#v-ein").innerHTML = back + regShell("ein", "Einnahmen", "pro Jahr (regelmässig)", c.inYear ? "CHF " + chfShort(c.inYear) : "–", null);
    var ok = c.tax.filter(function (x) { return x === "ok"; }).length;
    $("#v-tax").innerHTML = back + regShell("tax", "Steuern 2026", "vorhanden", ok + " von " + c.tax.length, [["alle", "Alle"], ["miss", "Fehlt"], ["chk", "Prüfen"], ["ok", "Vorhanden"]]) +
      '<p class="note">Checkliste für die Steuererklärung (Kanton Solothurn). Keine Steuerberatung.</p>';
    var mc = missing().length;
    $("#v-check").innerHTML = '<button class="back" data-go="mehr">‹ Mehr</button><div class="reg-head"><h2>Prüfen</h2><div class="tot">Einträge<b class="num">' + mc + '</b></div></div><div class="list">' + (mc ? listCheck().join("") : '<div class="empty">Alles vollständig ✓</div>') + '</div><p class="note">Was du hier ergänzt, kommt mit «Sichern» beim nächsten Update in Finanzen.xlsx. Was du nicht weisst, lässt du leer, es wird nichts geraten.</p>';
    $("#v-firma").innerHTML = back + renderFirmaSum() + regShell("firma", "Firma bomela", "Einträge", String(D.firma.length), [["alle", "Alle"], ["rechnung", "Rechnungen"], ["abo", "Abos"], ["einnahme", "Einnahmen"]]) +
      '<p class="note">Getrennt von deinen privaten Finanzen.</p>';
    Object.keys(LISTS).forEach(fillList);
    var b = $("#badge"); if (b) { b.textContent = c.overdue.length; b.style.display = c.overdue.length ? "grid" : "none"; }
    var bk = $("#badge-kk"), nk = kkSum().by["noch schicken"].n; if (bk) { bk.textContent = nk; bk.style.display = nk ? "grid" : "none"; bk.style.background = "var(--s2)"; }
    $("#sub").textContent = "Stand " + dCH(fromIso(RAW.meta.updated));
    countUp();
  }

  function countUp() {
    $$("[data-count]").forEach(function (el) {
      var to = +el.getAttribute("data-count"); if (!to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      var t0 = performance.now(), dur = 900;
      (function f(t) { var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = chfShort(to * e); if (p < 1) requestAnimationFrame(f); })(t0);
    });
  }

  /* ---------------- interactions ---------------- */
  function setTab(t) {
    tab = t;
    $$(".view").forEach(function (v) { v.classList.toggle("on", v.id === "v-" + t); });
    var tb = { geld: "home", ein: "mehr", tax: "mehr", firma: "mehr", check: "mehr" }[t] || t;
    $$(".tabbar button").forEach(function (b) { b.setAttribute("aria-current", b.dataset.tab === tb ? "page" : "false"); });
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }
  function setFilter(f) {
    filter = f; localStorage.setItem(FILTER_KEY, f);
    var btns = $$(".seg button"), pill = $(".seg .pill");
    btns.forEach(function (b, i) { var on = b.dataset.filter === f; b.setAttribute("aria-pressed", on); if (on) { pill.style.width = b.offsetWidth + "px"; pill.style.transform = "translateX(" + b.offsetLeft + "px)"; } });
    render();
  }
  function toast(msg) { var t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove("on"); }, 2800); }
  function sheetOpen(sel) { $$(".sheet").forEach(function (x) { x.classList.toggle("on", x.matches(sel)); }); $("#sheet-bg").classList.add("on"); }
  function sheetClose() { $$(".sheet").forEach(function (x) { x.classList.remove("on"); }); $("#sheet-bg").classList.remove("on"); }
  function sheet(on) { if (on) { sheetInfo(); sheetOpen("#sheet"); } else sheetClose(); }
  function sheetInfo() {
    var lb = $("#lockbtns"); if (lb) lb.innerHTML = lockOn() ? '<button class="btn ghost" data-act="lockset">🔒 Code ändern</button><button class="btn ghost" data-act="lockoff">Code-Sperre ausschalten</button>' : '<button class="btn ghost" data-act="lockset">🔒 Code-Sperre einrichten</button>';
    $("#sheet-status").innerHTML = "Angezeigt: <b>" + esc(RAW.meta.source) + "</b><br>Stand: " + dCH(fromIso(RAW.meta.updated)) +
      (RAW.meta.importedAt ? "<br>Geladen am: " + new Date(RAW.meta.importedAt).toLocaleString("de-CH") : "") +
      "<br>Eigene Einträge: " + getPending().length + " (" + getPending().filter(function (p) { return !p.exportedAt; }).length + " ungesichert)" + "<br>Offline bereit: " + (navigator.serviceWorker && navigator.serviceWorker.controller ? "ja ✓" : location.protocol === "file:" ? "ja (Datei)" : "nach dem ersten Öffnen");
  }
  function importFile(file) {
    if (!file) return;
    if (typeof XLSX === "undefined") { toast("Excel-Leser fehlt. Bitte App einmal online öffnen."); return; }
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(fr.result), { type: "array", cellDates: true });
        var data = fromWorkbook(wb, file.lastModified ? new Date(file.lastModified) : today());
        data.meta.importedAt = new Date().toISOString();
        data.meta.source = file.name || "Finanzen.xlsx";
        var n = data.rechnungen.length + data.abos.length + data.einnahmen.length + data.steuern.length + data.firma.length;
        if (!n) { toast("Keine passenden Blätter gefunden. Bitte Finanzen.xlsx wählen."); return; }
        localStorage.setItem(STORE, JSON.stringify(data));
        var have = {}, E = expand(data);
        E.rechnungen.forEach(function (r) { have[pendKey("rechnung", r.absender, r.betrag)] = r.status; });
        E.abos.forEach(function (r) { have[pendKey("abo", r.name, r.betrag)] = r.status || 1; });
        E.einnahmen.forEach(function (r) { have[pendKey("einnahme", r.name, r.betrag)] = 1; });
        (E.budget || []).forEach(function (r) { have[pendKey("topf", r.name, r.betrag)] = 1; });
        (E.kk || []).forEach(function (r) { have[pendKey("kk", r.name, r.betrag)] = r.status; });
        (E.ziele || []).forEach(function (r) { have[pendKey("ziel", r.name, r.ziel)] = 1; });
        var before = getPending(), left = before.filter(function (p) { return !have[pendKey(p.t, p.f.name, p.f.betrag)]; });
        var chs = getChanges(); Object.keys(chs).forEach(function (k) { var x = chs[k]; if (x.feld === "status" && have[x.key] === x.wert) delete chs[k]; if (x.exportedAt && x.feld !== "check" && have[x.key] && x.feld !== "status") delete chs[k]; }); localStorage.setItem(CHG, JSON.stringify(chs));
        setPending(left);
        load(); render(); sheet(false); toast("✓ " + n + " Einträge geladen" + (before.length - left.length ? ", " + (before.length - left.length) + " eigene sind jetzt in der Tabelle" : "") + ".");
      } catch (e) { toast("Datei konnte nicht gelesen werden."); }
    };
    fr.readAsArrayBuffer(file);
  }

  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tab],[data-filter],[data-go],[data-act],[data-f],[data-addtype],[data-plan]"); if (!t) return;
      if (t.dataset.act === "pendlist" && e.target.closest("button[data-act=export]")) t = e.target.closest("button[data-act=export]");
      if (t.dataset.tab) setTab(t.dataset.tab);
      else if (t.dataset.filter) setFilter(t.dataset.filter);
      else if (t.dataset.go) setTab(t.dataset.go);
      else if (t.dataset.f) { regState[t.dataset.f].f = t.dataset.v; $$('[data-f="' + t.dataset.f + '"]').forEach(function (b) { b.setAttribute("aria-pressed", b === t); }); fillList(t.dataset.f); }
      else if (t.dataset.act === "sheet") sheet(true);
      else if (t.dataset.act === "close") sheet(false);
      else if (t.dataset.act === "pick") $("#file").click();
      else if (t.dataset.act === "umzugexp") umzugExport();
      else if (t.dataset.act === "umzugimp") $("#umzug-file").click();
      else if (t.dataset.act === "add") openAdd();
      else if (t.dataset.act === "addtopf") { addType = "topf"; openAdd(); }
      else if (t.dataset.act === "addkk") { addType = "kk"; openAdd(); }
      else if (t.dataset.act === "addziel") { addType = "ziel"; openAdd(); }
      else if (t.dataset.act === "kkst") { var y1 = scrollY; setChange(t.dataset.key, "status", t.dataset.v, t.dataset.name); load(); render(); setTab("kk"); scrollTo(0, y1); toast("Status: " + t.dataset.v); }
      else if (t.dataset.act === "abochk") { setChange(t.dataset.key, "check", t.dataset.v, t.dataset.name); var y = scrollY; load(); render(); scrollTo(0, y); }
      else if (t.dataset.act === "goal") openGoal(+t.dataset.i);
      else if (t.dataset.act === "goalsave") { var v = parseAmount($("#goal-in").value); if (v == null) { toast("Bitte Betrag eingeben."); return; } setChange(pendKey("ziel", editGoal.name, editGoal.ziel), "gespart", v, editGoal.name); load(); render(); sheetClose(); toast("✓ Sparstand gespeichert."); }
      else if (t.dataset.act === "ics") exportCalendar();
      else if (t.dataset.act === "open") openItem(t.dataset.t, t.dataset.key);
      else if (t.dataset.act === "edit") openEdit(t.dataset.t, t.dataset.key);
      else if (t.dataset.act === "gek") openEdit("abo", t.dataset.key, true);
      else if (t.dataset.act === "ungek") { var y3 = scrollY; setChange(t.dataset.key, "status", "läuft", t.dataset.name); load(); render(); setTab("abos"); scrollTo(0, y3); toast("Wieder als laufend markiert."); }
      else if (t.dataset.act === "editsave") saveEdit();
      else if (t.dataset.act === "cat") { var cl = calc().cats[+t.dataset.i]; if (cl) { catOpen = catOpen === cl.k ? null : cl.k; var b5 = $("#cat-box"); if (b5) b5.innerHTML = donut(calc()); } }
      else if (t.dataset.act === "geldsel") { geldSel = geldSel === +t.dataset.i ? null : +t.dataset.i; $("#v-geld").innerHTML = renderGeld(); }
      else if (t.dataset.act === "konto") openKonto();
      else if (t.dataset.act === "kontosave") { var kv = parseAmount($("#konto-in").value); if (kv == null) { toast("Bitte Betrag eingeben."); return; } setKonto(kv); sheetClose(); render(); toast("✓ Kontostand gespeichert (nur auf diesem Gerät)."); }
      else if (t.dataset.act === "kontodel") { setKonto(null); sheetClose(); render(); toast("Kontostand entfernt."); }
      else if (t.dataset.act === "tasksall") { tasksAll = !tasksAll; var y6 = scrollY; render(); scrollTo(0, y6); }
      else if (t.dataset.act === "dueall") { dueAll = !dueAll; var y4 = scrollY; render(); scrollTo(0, y4); }
      else if (t.dataset.act === "pendlist") openPendList();
      else if (t.dataset.act === "undochg") { var cc = getChanges(); t.dataset.k.split("\n").forEach(function (k5) { delete cc[k5]; }); localStorage.setItem(CHG, JSON.stringify(cc)); load(); render(); openPendList(); toast("Änderung rückgängig gemacht."); }
      else if (t.dataset.act === "delp2") { setPending(getPending().filter(function (p) { return p.id !== t.dataset.id; })); load(); render(); openPendList(); toast("Eintrag verworfen."); }
      else if (t.dataset.act === "pendgo") { sheetClose(); if (t.dataset.t === "rechnung" || t.dataset.t === "abo") openItem(t.dataset.t, t.dataset.key, true); else setTab({ kk: "kk", ziel: "ziele", einnahme: "ein", topf: "home" }[t.dataset.t] || "home"); }
      else if (t.dataset.act === "paid") { setChange(t.dataset.key, "status", t.dataset.v, t.dataset.name); var y0 = scrollY; load(); render(); setTab("rech"); scrollTo(0, y0); toast(t.dataset.v === "bezahlt" ? "✓ " + t.dataset.name + " ist bezahlt" : "Wieder offen"); }
      else if (t.dataset.act === "fix") openFix(+t.dataset.i);
      else if (t.dataset.act === "fixsave") saveFix();
      else if (t.dataset.act === "fixdup") { var dn2 = getDone(); dn2[fixItem.dup] = new Date().toISOString(); localStorage.setItem(DONE, JSON.stringify(dn2)); load(); render(); sheetClose(); toast("✓ Als korrekt markiert."); }
      else if (t.dataset.act === "done") { var dn = getDone(); dn[t.dataset.k] = new Date().toISOString(); localStorage.setItem(DONE, JSON.stringify(dn)); var li = t.closest("li"); li.classList.add("gone"); setTimeout(function () { var y = scrollY; render(); scrollTo(0, y); }, 350); }
      else if (t.dataset.act === "lockset") { sheetClose(); showLock("set"); }
      else if (t.dataset.act === "lockoff") { localStorage.removeItem(LOCK); sheetInfo(); toast("Code-Sperre ist aus."); }
      else if (t.dataset.act === "pin") pinKey(t.dataset.k);
      else if (t.dataset.act === "forgot") { $("#forgot").classList.toggle("on"); }
      else if (t.dataset.act === "reset") resetAll();
      else if (t.dataset.act === "beleg") openBeleg(t.dataset.key);
      else if (t.dataset.act === "attach") { attachKey = t.dataset.key; $("#attach-file").click(); }
      else if (t.dataset.act === "vclose") { $("#viewer").classList.remove("on"); }
      else if (t.dataset.act === "vdel") { belegDel(t.dataset.key).then(belegIndex).then(function () { $("#viewer").classList.remove("on"); render(); toast("Beleg aus der App entfernt (Original bleibt, wo es ist)."); }); }
      else if (t.dataset.plan) { planSel = +t.dataset.plan; $("#plan-box").innerHTML = renderPlan(); }
      else if (t.dataset.act === "export") exportPending();
      else if (t.dataset.act === "delp") { setPending(getPending().filter(function (p) { return p.id !== t.dataset.id; })); load(); render(); toast("Eigener Eintrag entfernt."); }
      else if (t.dataset.addtype) { addType = t.dataset.addtype; renderForm(); }
      else if (t.dataset.act === "demo") { localStorage.removeItem(STORE); RAW = demo(); D = RAW; render(); sheet(false); toast("Beispieldaten werden angezeigt."); }
    });
    document.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[role=button][data-act]")) { e.preventDefault(); e.target.click(); } });
    document.addEventListener("input", function (e) { var id = e.target.dataset && e.target.dataset.q; if (id) { regState[id].q = e.target.value; fillList(id); } });
    $("#addform").addEventListener("submit", saveAdd);
    $("#add-file").addEventListener("change", function (e) { var f = e.target.files[0]; $("#add-file-name").textContent = f ? "📎 " + f.name : "Foto oder PDF wählen"; });
    $("#attach-file").addEventListener("change", function (e) { var f = e.target.files[0]; e.target.value = ""; if (!f || !attachKey) return; attach(attachKey, f).then(function () { render(); toast("📎 Beleg angehängt. Bleibt nur auf diesem Gerät."); }); });
    $("#file").addEventListener("change", function (e) { importFile(e.target.files[0]); e.target.value = ""; });
    // donut hover / tap
    var tip = $("#tip");
    function hi(i) {
      $$(".donut-wrap path").forEach(function (p) { p.classList.toggle("dim", i != null && p.dataset.i != i); p.classList.toggle("hi", p.dataset.i == i); });
      $$(".legend li").forEach(function (l) { l.classList.toggle("hi", l.dataset.i == i); });
    }
    document.addEventListener("pointerover", function (e) {
      var p = e.target.closest(".donut-wrap path,.legend li");
      if (!p) { hi(null); tip.classList.remove("on"); return; }
      hi(p.dataset.i);
      var path = $('.donut-wrap path[data-i="' + p.dataset.i + '"]');
      if (path && e.target.tagName === "path") { tip.textContent = path.dataset.tip; tip.classList.add("on"); }
    });
    document.addEventListener("pointermove", function (e) { if (tip.classList.contains("on")) { tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12) + "px"; tip.style.top = (e.clientY - 38) + "px"; } });
    window.addEventListener("resize", function () { setFilter(filter); });
  }

  /* ---------------- Belege (nur auf dem Gerät, IndexedDB) ---------------- */
  var BELEGE = {}; // key -> {name,type,size}
  function idb() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej("no idb");
      var r = indexedDB.open("finanzen-belege", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("b"); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  function idbDo(mode, fn) { return idb().then(function (db) { return new Promise(function (res, rej) { var tx = db.transaction("b", mode), st = tx.objectStore("b"), out = fn(st); tx.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); }; tx.onerror = function () { rej(tx.error); }; }); }); }
  function belegPut(key, rec) { return idbDo("readwrite", function (st) { st.put(rec, key); }); }
  function belegGet(key) { return idbDo("readonly", function (st) { return st.get(key); }); }
  function belegDel(key) { return idbDo("readwrite", function (st) { st.delete(key); }); }
  function belegIndex() {
    return idbDo("readonly", function (st) { var out = {}; var c = st.openCursor(); c.onsuccess = function () { var cur = c.result; if (cur) { out[cur.key] = { name: cur.value.name, type: cur.value.type, size: cur.value.blob.size }; cur.continue(); } }; return { get result() { return out; } }; })
      .then(function (o) { BELEGE = o || {}; }).catch(function () { BELEGE = {}; });
  }
  function rowKey(t, name, betrag) { return pendKey(t, name, betrag); }
  function shrink(file) {
    if (!/^image\//.test(file.type) || /gif|svg/.test(file.type)) return Promise.resolve(file);
    return new Promise(function (res) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var m = 1800, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, m / Math.max(w, h));
        var cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
        cv.toBlob(function (b) { res(b && b.size < file.size ? b : file); }, "image/jpeg", 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(u); res(file); };
      img.src = u;
    });
  }
  function attach(key, file) {
    if (!file) return Promise.resolve();
    return shrink(file).then(function (b) {
      var ext = /pdf/.test(file.type) ? "pdf" : /^image/.test(b.type || file.type) ? "jpg" : (file.name.split(".").pop() || "dat");
      return belegPut(key, { name: (file.name || "Beleg").replace(/\.[^.]+$/, "") + "." + ext, type: b.type || file.type, blob: b, addedAt: new Date().toISOString() });
    }).then(belegIndex);
  }
  function openBeleg(key) {
    belegGet(key).then(function (r) {
      if (!r) return toast("Beleg nicht gefunden.");
      var u = URL.createObjectURL(r.blob), v = $("#viewer");
      $("#viewer-body").innerHTML = /^image/.test(r.type) ? '<img src="' + u + '" alt="Beleg">' : '<iframe src="' + u + '" title="Beleg"></iframe>';
      $("#viewer-open").href = u; $("#viewer-open").download = r.name; $("#viewer-name").textContent = r.name;
      $("#viewer-del").dataset.key = key;
      v.classList.add("on");
    });
  }
  function clip(t, name, betrag) {
    var k = rowKey(t, name, betrag), has = BELEGE[k];
    return has ? '<button class="chip clip" data-act="beleg" data-key="' + esc(k) + '">📎 Beleg</button>'
      : '<button class="chip clip add" data-act="attach" data-key="' + esc(k) + '">＋ Beleg</button>';
  }

  /* ---------------- Was ist zu tun? ---------------- */
  var DONE = "fp-done-v1";
  function getDone() { try { return JSON.parse(localStorage.getItem(DONE) || "{}"); } catch (e) { return {}; } }
  function dupes() {
    var g = {}, out = [];
    D.rechnungen.forEach(function (r) { if (r.betrag == null) return; var k = norm(r.absender) + "|" + r.betrag.toFixed(2); (g[k] = g[k] || []).push(r); });
    Object.keys(g).forEach(function (k) { if (g[k].length > 1) out.push(g[k][0]); });
    return out;
  }
  function missing() {
    var m = [], dn = getDone();
    D.rechnungen.forEach(function (r) { var w = []; if (r.betrag == null) w.push("betrag"); if (!r.faellig && r.status !== "bezahlt") w.push("faellig"); if (r.status === "prüfen") w.push("status"); if (w.length) m.push({ t: "rechnung", reg: "Rechnung", n: r.absender, b: r.betrag, w: w, go: "rech", it: r }); });
    D.abos.filter(aktiv).forEach(function (a) { var w = []; if (a.betrag == null) w.push("betrag"); if (factor(a.rhythmus) == null) w.push("rhythmus"); if (a.frist && fristDays(a.frist) && !a.verl) w.push("verl"); if (w.length) m.push({ t: "abo", reg: "Abo", n: a.name, b: a.betrag, w: w, go: "abos", it: a }); });
    D.einnahmen.forEach(function (e) { var w = []; if (e.betrag == null) w.push("betrag"); if (!e.rhythmus) w.push("rhythmus"); if (w.length) m.push({ t: "einnahme", reg: "Einnahme", n: e.name, b: e.betrag, w: w, go: "ein", it: e }); });
    (D.kk || []).forEach(function (k) { if (k.status === "prüfen") m.push({ t: "kk", reg: "Krankenkasse", n: k.name, b: k.betrag, w: ["status"], go: "kk", it: k }); });
    dupes().forEach(function (r) { var k = "dup" + norm(r.absender) + r.betrag; if (!dn[k]) m.push({ t: "rechnung", reg: "Rechnung", n: r.absender, b: r.betrag, w: ["doppelt"], go: "rech", dup: k, it: r }); });
    return m;
  }

  function yearDates() {
    var t = today(), y = t.getFullYear(), L = [];
    [[new Date(y, 10, 30), "Krankenkasse wechseln? Kündigung muss bis heute bei der Kasse sein (Grundversicherung)", "kkwechsel"],
     [new Date(y, 11, 31), "Säule 3a: letzte Einzahlung fürs Jahr " + y + " (Maximalbetrag bei der Bank prüfen)", "3a"],
     [new Date(y, 2, 31), "Steuererklärung Kanton Solothurn einreichen oder Fristverlängerung beantragen (Frist prüfen)", "steuer"]].forEach(function (x) {
      var d = x[0]; if (d < t) d = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate());
      if (diffDays(d, t) <= 45) L.push({ d: d, txt: x[1], k: x[2] + d.getFullYear() });
    });
    return L;
  }
  function tasks() {
    var t = today(), T = [], ch = getChanges();
    if (RAW.meta.demo) T.push({ k: "demo", ic: "📂", txt: "Deine Finanzen.xlsx laden (jetzt sind Beispieldaten drin)", act: "sheet", prio: 0 });
    else { var up = fromIso(RAW.meta.updated); if (up && diffDays(t, up) > 7) T.push({ k: "stale" + RAW.meta.updated, ic: "🔄", txt: "Daten sind " + diffDays(t, up) + " Tage alt. Neue Finanzen.xlsx laden", act: "sheet", prio: 1 }); }
    D.rechnungen.forEach(function (r) {
      if (r.status === "bezahlt") return; var d = fromIso(r.faellig); if (!d) return; var n = diffDays(d, t);
      if (n < 0) T.push({ k: "pay" + r.absender + r.faellig, ic: "⚠︎", txt: "Zahlen: " + r.absender + " " + chf(r.betrag) + " (überfällig seit " + (-n) + " Tagen)", open: ["rechnung", r._key], bad: true, prio: 0 });
      else if (n <= 7) T.push({ k: "pay" + r.absender + r.faellig, ic: "💸", txt: "Zahlen bis " + dCH(d) + ": " + r.absender + " " + chf(r.betrag), open: ["rechnung", r._key], prio: 2 });
    });
    (D.kk || []).forEach(function (k) { if (k.status === "noch schicken") T.push({ k: "kk" + k.name + k.betrag, ic: "🩺", txt: "An Krankenkasse schicken: " + k.name + " " + chf(k.betrag), go: "kk", prio: 3 }); });
    D.abos.filter(aktiv).forEach(function (a) { var v = fromIso(a.verl), fd = fristDays(a.frist); if (!v || !fd) return; var kd = addDays(v, -Math.round(fd)), n = diffDays(kd, t); if (n >= 0 && n <= 30) T.push({ k: "kd" + a.name + a.verl, ic: "✂︎", txt: "Entscheiden bis " + dCH(kd) + ": " + a.name + " behalten oder kündigen?", open: ["abo", a._key], prio: 2 }); });
    var miss = D.steuern.filter(function (s2) { return /fehlt/.test(norm(s2.status)); }).length;
    if (miss && filter !== "firma") T.push({ k: "tax" + miss, ic: "🧾", txt: miss + " Steuerunterlagen fehlen noch", go: "tax", prio: 4 });
    var uns = unsaved();
    if (uns) T.push({ k: "save" + uns, ic: "💾", txt: uns + (uns > 1 ? " Eingaben" : " Eingabe") + " noch nicht in Finanzen.xlsx (keine Belege) · ansehen", act: "pendlist", prio: 1 });
    var m = missing(); if (m.length) T.push({ k: "miss" + m.length, ic: "🔎", txt: m.length + " Einträge prüfen (Angaben fehlen" + (m.some(function (x) { return x.dup; }) ? " oder doppelt" : "") + ")", go: "check", prio: 3 });
    yearDates().forEach(function (y2) { T.push({ k: "yd" + y2.k, ic: "📌", txt: dCH(y2.d) + ": " + y2.txt, prio: 4 }); });
    var done = getDone();
    return T.filter(function (x) { return !done[x.k]; }).sort(function (a, b) { return a.prio - b.prio; });
  }
  function renderTasks() {
    var T = tasks();
    var h = '<section class="card todo-card"><h2>Was ist zu tun? <span class="hint">' + (T.length ? T.length + " offen" : "alles erledigt") + "</span></h2>";
    if (!T.length) return h + '<div class="empty">🎉 Nichts zu tun. Alles im Griff.</div></section>';
    var lim = tasksAll ? 99 : 4;
    h += '<ul class="tasks">' + T.slice(0, lim).map(function (x) {
      var tgt = x.open ? ' data-act="open" data-t="' + x.open[0] + '" data-key="' + esc(x.open[1]) + '"' : x.go ? ' data-go="' + x.go + '"' : x.act ? ' data-act="' + x.act + '"' : "";
      return '<li class="' + (x.bad ? "bad" : "") + '"><button class="tick" data-act="done" data-k="' + esc(x.k) + '" aria-label="Erledigt"></button><span class="ti">' + x.ic + '</span><button class="tt"' + tgt + ">" + esc(x.txt) + "</button></li>";
    }).join("") + "</ul>";
    if (T.length > 4) h += '<button class="btn ghost slim" data-act="tasksall">' + (tasksAll ? "Weniger anzeigen" : "Alle " + T.length + " anzeigen") + "</button>";
    return h + '<div class="mini" style="margin-top:6px">Kreis antippen = erledigt. Zahlen, kündigen und einschicken machst du selbst.</div></section>';
  }
  var FLAB = { betrag: "Betrag", faellig: "Fälligkeitsdatum", status: "Status", rhythmus: "Rhythmus", verl: "Verlängerungsdatum", doppelt: "doppelt? gleicher Absender und Betrag" };
  var CHECKS = [];
  function listCheck() {
    CHECKS = missing();
    return CHECKS.map(function (m, i) {
      var it = m.it, known = [];
      if (it.betrag != null) known.push(chf(it.betrag));
      if (it.faellig) known.push("fällig " + dCH(fromIso(it.faellig)));
      if (it.rhythmus) known.push(it.rhythmus);
      if (it.quelle) known.push("Quelle: " + it.quelle);
      return '<div class="item chk"><div class="av" style="background:var(--warn)">?</div><div><div class="ttl">' + esc(m.n) + '</div><div class="meta">' + chip(m.reg) + '<span class="miss">' + (m.dup ? "⚠︎ " : "fehlt: ") + esc(m.w.map(function (w) { return FLAB[w]; }).join(", ")) + "</span></div>" +
        (known.length ? '<div class="src"><span>' + esc(known.join(" · ")) + "</span></div>" : "") +
        '<div class="kkseg"><button class="paybtn" data-act="fix" data-i="' + i + '">' + (m.dup ? "Ansehen und entscheiden" : "✎ Jetzt ergänzen") + "</button></div></div><div></div></div>";
    });
  }
  var fixItem = null;
  function openFix(i) {
    var m = CHECKS[i]; if (!m) return; fixItem = m;
    $("#fix-t").textContent = m.n; $("#fix-info").textContent = m.reg + (m.it.quelle ? " · Quelle: " + m.it.quelle : "");
    var F = "";
    if (m.dup) F = '<p>Diese Rechnung kommt zweimal vor (gleicher Absender und Betrag). Schau in der Quelle nach. Wenn es zwei echte Rechnungen sind, tippe auf «Ist korrekt». Wenn eine doppelt ist, schreib es mir beim nächsten Update, dann bereinige ich die Tabelle.</p><button class="btn primary" data-act="fixdup">Ist korrekt, nicht doppelt</button>';
    else F = m.w.map(function (w) {
      var inp = w === "betrag" ? '<input name="betrag" inputmode="decimal" placeholder="0.00">'
        : (w === "faellig" || w === "verl") ? '<input name="' + w + '" type="date">'
        : w === "rhythmus" ? '<select name="rhythmus">' + (m.t === "einnahme" ? ["monatlich", "jährlich", "einmalig"] : ["monatlich", "quartalsweise", "halbjährlich", "jährlich"]).map(function (o) { return "<option>" + o + "</option>"; }).join("") + "</select>"
        : '<select name="status">' + (m.t === "kk" ? ["noch schicken", "eingeschickt", "zurück"] : ["offen", "bezahlt"]).map(function (o) { return "<option>" + o + "</option>"; }).join("") + "</select>";
      return '<label class="fld"><span>' + FLAB[w] + "</span>" + inp + "</label>";
    }).join("") + '<button class="btn primary" data-act="fixsave">Speichern</button>';
    $("#fix-body").innerHTML = F + '<button class="btn ghost" data-act="close">Abbrechen</button>';
    sheetOpen("#fixsheet");
  }
  function saveFix() {
    var m = fixItem, key = pendKey(m.t, m.n, m.b), n = 0;
    $$("#fix-body [name]").forEach(function (el) {
      var v = el.value; if (!v) return;
      if (el.name === "betrag") { v = parseAmount(v); if (v == null) return; }
      setChange(key, el.name, v, m.n); n++;
    });
    if (!n) { toast("Bitte etwas eintragen."); return; }
    load(); render(); sheetClose(); toast("✓ Ergänzt. Mit «Sichern» kommt es in die Tabelle.");
  }


  /* ---------------- Krankenkasse ---------------- */
  var KKS = [["noch schicken", "var(--s1)", "✉︎"], ["eingeschickt", "var(--s2)", "⏳"], ["zurück", "var(--good)", "✓"], ["prüfen", "var(--s7)", "?"]];
  function kkSum() {
    var by = {}; KKS.forEach(function (k) { by[k[0]] = { n: 0, v: 0 }; });
    (D.kk || []).forEach(function (k) { var b = by[k.status] || by["prüfen"]; b.n++; b.v += k.betrag || 0; });
    var rueck = (D.kk || []).reduce(function (s, k) { return s + (k.status === "zurück" ? (k.rueck || 0) : 0); }, 0);
    return { by: by, n: (D.kk || []).length, rueck: rueck };
  }
  function kkBar(S) {
    var tot = S.n || 1;
    return '<div class="stack kk">' + KKS.filter(function (k) { return S.by[k[0]].n; }).map(function (k) { return '<i style="flex:' + S.by[k[0]].n / tot + ";background:" + k[1] + '"></i>'; }).join("") + "</div>" +
      '<ul class="legend blg">' + KKS.filter(function (k) { return S.by[k[0]].n || k[0] !== "prüfen"; }).map(function (k) {
        return '<li><span class="sw" style="background:' + k[1] + '"></span><span>' + k[2] + " " + (k[0] === "zurück" ? "zurückbezahlt" : k[0]) + '</span><span class="v num">' + S.by[k[0]].n + '<span class="p">CHF ' + chfShort(S.by[k[0]].v) + "</span></span></li>";
      }).join("") + "</ul>";
  }
  function renderKKCard() {
    var S = kkSum(), todo = S.by["noch schicken"].n;
    return '<section class="card" style="margin-top:14px"><h2>Krankenkasse <span class="hint">Rückforderungen</span></h2>' +
      (S.n ? (todo ? '<div class="todo">✉︎ <b>' + todo + "</b> " + (todo > 1 ? "Rechnungen" : "Rechnung") + " noch einschicken</div>" : '<div class="todo ok">✓ Alles eingeschickt</div>') + kkBar(S)
        : '<div class="empty">Noch keine Arztrechnungen. Mit ＋ → Krankenkasse erfassen.</div>') +
      '<button class="btn ghost" data-go="kk">Alle ansehen und Status ändern</button></section>';
  }
  function listKK() {
    var st = regState.kk;
    return (D.kk || []).filter(function (k) { if (st.f !== "alle" && k.status !== st.f) return false; return match(st.q, [k.name, k.quelle, k.status, k.betrag]); })
      .sort(function (a, b) { var o = { "noch schicken": 0, "prüfen": 1, "eingeschickt": 2, "zurück": 3 }; return (o[a.status] - o[b.status]) || (b.datum || "").localeCompare(a.datum || ""); })
      .map(function (k) {
        var key = pendKey("kk", k.name, k.betrag), d = fromIso(k.datum), meta = KKS.filter(function (x) { return x[0] === k.status; })[0] || KKS[3];
        return '<div class="item"><div class="av" style="background:' + meta[1] + '">' + meta[2] + "</div>" +
          '<div><div class="ttl">' + esc(k.name) + '</div><div class="meta">' + pendChip(k) + (d ? "<span>" + dCH(d) + "</span>" : "") + (k.status === "zurück" && k.rueck != null ? "<span>· zurück CHF " + chfShort(k.rueck) + "</span>" : "") + "</div>" +
          '<div class="kkseg" role="group" aria-label="Status">' + ["noch schicken", "eingeschickt", "zurück"].map(function (x) { return '<button data-act="kkst" data-key="' + esc(key) + '" data-name="' + esc(k.name) + '" data-v="' + x + '" aria-pressed="' + (k.status === x) + '">' + x + "</button>"; }).join("") + "</div>" + srcLine(k.quelle) + "</div>" +
          '<div class="amt num">' + chf(k.betrag) + "</div></div>";
      });
  }

  /* ---------------- Sparziele ---------------- */
  function zielCalc(z) {
    var t = today(), bis = fromIso(z.bis), rest = Math.max(0, (z.ziel || 0) - (z.gespart || 0)), months = bis ? Math.max(1, (bis.getFullYear() - t.getFullYear()) * 12 + bis.getMonth() - t.getMonth()) : null;
    return { rest: rest, months: months, pm: months ? rest / months : null, pct: z.ziel ? Math.min(1, (z.gespart || 0) / z.ziel) : 0, bis: bis };
  }
  function renderZiele() {
    var Z = D.ziele || [];
    var h = '<section class="card" style="margin-top:14px"><h2>Sparziele <span class="hint">' + Z.length + " Ziele</span></h2>";
    if (!Z.length) h += '<div class="empty">Noch keine Sparziele. Lege eins mit ＋ an oder im Blatt «Sparziele» in Finanzen.xlsx.</div>';
    h += Z.map(function (z, i) {
      var c = zielCalc(z);
      return '<button class="goal" data-act="goal" data-i="' + i + '"><div class="gh"><b>' + esc(z.name) + '</b><span class="num">' + Math.round(c.pct * 100) + '%</span></div>' +
        '<div class="gbar"><i style="width:' + c.pct * 100 + '%"></i></div>' +
        '<div class="gs num">CHF ' + chfShort(z.gespart) + " von " + chfShort(z.ziel) + (c.bis ? " · bis " + MON[c.bis.getMonth()] + " " + c.bis.getFullYear() : "") + "</div>" +
        '<div class="gp">' + (c.rest <= 0 ? "🎉 Geschafft!" : c.pm != null ? "Leg <b class=\"num\">CHF " + chfShort(c.pm) + "</b> pro Monat zur Seite" : "Datum fehlt, prüfen") + (z.pending ? " · neu" : z.changed ? " · Stand geändert" : "") + "</div></button>";
    }).join("");
    h += '<button class="btn ghost" data-act="addziel">＋ Sparziel hinzufügen</button></section>';
    return h;
  }

  function renderZieleView() {
    var Z = D.ziele || [], tot = Z.reduce(function (s2, z) { return s2 + (z.ziel || 0); }, 0), sp = Z.reduce(function (s2, z) { return s2 + (z.gespart || 0); }, 0);
    var pm = Z.reduce(function (s2, z) { return s2 + (zielCalc(z).pm || 0); }, 0);
    return banner() + '<div class="reg-head"><h2>Sparziele</h2><div class="tot">pro Monat sparen<b class="num">CHF ' + chfShort(pm) + "</b></div></div>" +
      (Z.length ? '<div class="card" style="margin-bottom:12px"><div class="gh2"><span>Gesamt gespart</span><b class="num">CHF ' + chfShort(sp) + " von " + chfShort(tot) + '</b></div><div class="gbar big"><i style="width:' + (tot ? Math.min(100, sp / tot * 100) : 0) + '%"></i></div></div>' : "") +
      renderZiele().replace('<section class="card" style="margin-top:14px">', '<section class="card">') + '<p class="note">Antippen, um den Sparstand zu ändern. Die Beträge pro Monat zählen im Monatsbudget mit.</p>';
  }
  function renderKKView() {
    var S = kkSum();
    return '<div class="card" style="margin:4px 0 12px">' + (S.n ? kkBar(S) : '<div class="empty">Noch keine Arztrechnungen erfasst.</div>') +
      (S.rueck ? '<div class="mini">Bisher zurückerhalten: CHF ' + chfShort(S.rueck) + "</div>" : "") + "</div>";
  }
  function renderMehr() {
    var c = calc(), ok = c.tax.filter(function (x) { return x === "ok"; }).length, mc = missing().length;
    var item = function (go, ic, t, sub) { return '<button class="menu-i" data-go="' + go + '"><span class="mi">' + ic + '</span><span><b>' + t + "</b><small>" + sub + '</small></span><span class="chev">›</span></button>'; };
    return '<div class="reg-head"><h2>Mehr</h2></div><div class="menu">' +
      item("geld", "⚖︎", "Geht\u2019s auf?", "Reicht das Geld in den nächsten 6 Monaten?") +
      item("ein", "📈", "Einnahmen", "Lohn, Taggelder und mehr") +
      item("tax", "🧾", "Steuern 2026", ok + " von " + c.tax.length + " Unterlagen vorhanden") +
      item("firma", "💼", "Firma bomela", "Einnahmen, Ausgaben, Ergebnis") +
      item("check", "🔎", "Prüfen", mc ? mc + " Einträge brauchen Angaben" : "alles vollständig") +
      '<button class="menu-i" data-act="sheet"><span class="mi">⚙︎</span><span><b>Daten & Einstellungen</b><small>Finanzen.xlsx laden, sichern, Kalender, Code-Sperre</small></span><span class="chev">›</span></button>' +
      "</div>";
  }

  /* ---------------- Abo-Check ---------------- */
  function aboCheck() { var l = D.abos.filter(inF).filter(function (a) { return a.check === "kündigen?" && aktiv(a); }); return { n: l.length, year: l.reduce(function (s, a) { return s + (a.jahr || 0); }, 0) }; }

  /* ---------------- Firma-Übersicht ---------------- */
  function renderFirmaSum() {
    var y = today().getFullYear(), inc = 0, out = 0, months = [];
    for (var m = 0; m < 12; m++) months.push({ i: 0, o: 0 });
    D.firma.forEach(function (f) {
      var a = norm(f.art), isInc = /einnahm|ertrag|honorar|auftrag/.test(a), fa = factor(f.rhythmus), d = fromIso(f.datum);
      if (fa && fa >= 4 && f.betrag != null) { var per = f.betrag * fa / 12; months.forEach(function (mm) { if (isInc) mm.i += per; else mm.o += per; }); if (isInc) inc += per * 12; else out += per * 12; return; }
      if (d && d.getFullYear() === y && f.betrag != null) { if (isInc) { inc += f.betrag; months[d.getMonth()].i += f.betrag; } else { out += f.betrag; months[d.getMonth()].o += f.betrag; } return; }
      if (fa && f.betrag != null) { var yr = f.betrag * fa; if (isInc) inc += yr; else out += yr; }
    });
    var res = inc - out;
    return '<section class="card" style="margin-bottom:14px"><h2>bomela ' + y + ' <span class="hint">kurz und klar</span></h2><div class="tiles" style="margin:0">' +
      '<div class="tile"><div class="t">Einnahmen</div><div class="v num" style="color:var(--good)">' + chfShort(inc) + '</div><div class="s">CHF</div></div>' +
      '<div class="tile"><div class="t">Ausgaben</div><div class="v num">' + chfShort(out) + '</div><div class="s">CHF</div></div>' +
      '<div class="tile' + (res < 0 ? " alert" : "") + '"><div class="t">Ergebnis</div><div class="v num"' + (res >= 0 ? ' style="color:var(--good)"' : "") + ">" + (res < 0 ? "− " : "") + chfShort(Math.abs(res)) + '</div><div class="s">' + (res >= 0 ? "Gewinn" : "Verlust") + "</div></div></div>" +
      '<div class="mini" style="margin-top:10px">Datierte Einträge aus ' + y + ' plus Abos aufs Jahr gerechnet. Keine Buchhaltung, bei Unsicherheit prüfen.</div></section>';
  }

  /* ---------------- Kalender (.ics) ---------------- */
  function icsDate(d) { return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); }
  function icsEsc(t) { return String(t).replace(/[\\;,]/g, function (c) { return "\\" + c; }).replace(/\n/g, "\\n"); }
  function hashStr(t) { var h = 5381; for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function exportCalendar() {
    if (RAW.meta.demo) { toast("Erst deine Finanzen.xlsx laden. Beispiel-Termine kommen nicht in den Kalender."); return; }
    var t = today(), ev = [], now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    function add(d, title, desc, alarmDays) {
      if (!d || d < t) return;
      var uid = "fp-" + hashStr(title + icsDate(d)) + "@finanzen";
      ev.push(["BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + now, "DTSTART;VALUE=DATE:" + icsDate(d), "DTEND;VALUE=DATE:" + icsDate(addDays(d, 1)), "SUMMARY:" + icsEsc(title), "DESCRIPTION:" + icsEsc(desc), "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(title), "TRIGGER:-P6DT15H", "END:VALARM",
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(title), "TRIGGER:PT9H", "END:VALARM", "END:VEVENT"].join("\r\n"));
    }
    D.rechnungen.forEach(function (r) { if (r.status !== "bezahlt") add(fromIso(r.faellig), "💸 Zahlen: " + r.absender + (r.betrag != null ? " (CHF " + chfShort(r.betrag) + ")" : ""), "Rechnung fällig. Quelle: " + (r.quelle || "-"), 3); });
    D.abos.filter(aktiv).forEach(function (a) {
      var v = fromIso(a.verl); if (!v) return;
      add(v, "🔁 Verlängerung: " + a.name, "Abo verlängert sich. Betrag: " + chf(a.betrag), 3);
      var fd = fristDays(a.frist); if (fd) add(addDays(v, -Math.round(fd)), "✂︎ Letzter Tag zum Kündigen: " + a.name, "Kündigungsfrist " + a.frist + ". Nur kündigen, wenn du das willst.", 7);
    });
    (D.kk || []).forEach(function (k) { if (k.status === "noch schicken") { var d = addDays(fromIso(k.datum) || t, 14); if (d < t) d = addDays(t, 1); add(d, "🩺 Krankenkasse einschicken: " + k.name, "Rechnung an die Krankenkasse schicken.", 0); } });
    if (!ev.length) { toast("Keine kommenden Termine."); return; }
    var ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Finanzen//DE", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Finanzen"].concat(ev, ["END:VCALENDAR"]).join("\r\n");
    var blob = new Blob([ics], { type: "text/calendar" }), name = "Finanzen-Termine.ics";
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast("📅 " + ev.length + " Termine. Tippe auf «Alle hinzufügen».");
  }

  /* ---------------- Code-Sperre ---------------- */
  var LOCK = "fp-lock-v1", lockedAt = 0;
  function pinHash(pin) { return "h" + hashStr("finanzen:" + pin + ":salz") + hashStr(pin + "!finanzen"); }
  function lockOn() { return !!localStorage.getItem(LOCK); }
  var pinBuf = "", pinMode = "unlock", pinFirst = "";
  function showLock(mode) {
    pinMode = mode; pinBuf = ""; pinFirst = "";
    $("#lock-t").textContent = mode === "unlock" ? "Code eingeben" : mode === "set" ? "Neuen Code wählen (4 Ziffern)" : "Code wiederholen";
    drawDots(); $("#lock").classList.add("on");
  }
  function drawDots(err) { $("#lock-dots").innerHTML = [0, 1, 2, 3].map(function (i) { return '<i class="' + (i < pinBuf.length ? "on" : "") + '"></i>'; }).join(""); $("#lock-dots").classList.toggle("err", !!err); }
  function pinKey(k) {
    if (k === "del") { pinBuf = pinBuf.slice(0, -1); drawDots(); return; }
    if (k === "cancel") { if (pinMode !== "unlock") $("#lock").classList.remove("on"); return; }
    if (pinBuf.length >= 4) return; pinBuf += k; drawDots();
    if (pinBuf.length < 4) return;
    setTimeout(function () {
      if (pinMode === "unlock") { if (pinHash(pinBuf) === localStorage.getItem(LOCK)) { $("#lock").classList.remove("on"); } else { pinBuf = ""; drawDots(true); } }
      else if (pinMode === "set") { pinFirst = pinBuf; pinBuf = ""; pinMode = "confirm"; $("#lock-t").textContent = "Code wiederholen"; drawDots(); }
      else if (pinMode === "confirm") { if (pinBuf === pinFirst) { localStorage.setItem(LOCK, pinHash(pinBuf)); $("#lock").classList.remove("on"); sheetInfo(); toast("🔒 Code-Sperre ist an."); } else { pinBuf = ""; pinMode = "set"; $("#lock-t").textContent = "Stimmt nicht. Neuen Code wählen"; drawDots(true); } }
    }, 120);
  }
  function resetAll() {
    ["fp-data-v1", "fp-pending-v1", CHG, LOCK, DONE, "fp-konto-v1"].forEach(function (k) { localStorage.removeItem(k); });
    try { indexedDB.deleteDatabase("finanzen-belege"); } catch (e) { }
    location.reload();
  }

  /* ---------------- Bearbeiten-Sheet (Sparstand) ---------------- */
  var editGoal = null;
  function openGoal(i) {
    var z = (D.ziele || [])[i]; if (!z) return; editGoal = z;
    $("#goal-t").textContent = z.name; $("#goal-in").value = z.gespart || 0;
    var c = zielCalc(z); $("#goal-info").textContent = "Ziel CHF " + chfShort(z.ziel) + (c.bis ? " bis " + dCH(c.bis) : "") + ".";
    sheetOpen("#goalsheet");
  }

  /* ---------------- Monatsbudget ---------------- */
  function budget() {
    var t = today(), ein = D.einnahmen.filter(inF), abos = D.abos.filter(inF).filter(aktiv);
    var income = 0, incUnknown = 0;
    ein.forEach(function (e) { var f = factor(e.rhythmus); if (f && e.betrag != null) income += e.betrag * f / 12; else if (f !== 0) incUnknown++; });
    var fix = 0, res = [], resAvg = 0, unknown = [];
    abos.forEach(function (a) {
      var f = factor(a.rhythmus);
      if (a.betrag == null || f == null) { unknown.push(a.name); return; }
      if (f === 12 || f === 52) { fix += f === 12 ? a.betrag : a.betrag * 52 / 12; return; }
      if (f === 0) return;
      var avg = a.betrag * f / 12, v = fromIso(a.verl), months = null, now = avg;
      if (v) { months = Math.max(1, (v.getFullYear() - t.getFullYear()) * 12 + v.getMonth() - t.getMonth()); now = Math.max(avg, a.betrag / months); }
      resAvg += avg;
      res.push({ n: a.name, betrag: a.betrag, rh: a.rhythmus, v: v, months: months, avg: avg, now: now });
    });
    D.rechnungen.filter(inF).forEach(function (r) {
      if (r.status === "bezahlt" || r.betrag == null) return; var d = fromIso(r.faellig); if (!d || d < t) return;
      var months = Math.max(1, (d.getFullYear() - t.getFullYear()) * 12 + d.getMonth() - t.getMonth());
      if (months <= 1) return; // diesen Monat: aus dem laufenden Budget
      res.push({ n: r.absender, betrag: r.betrag, rh: "einmalig", v: d, months: months, avg: 0, now: r.betrag / months, once: true });
    });
    res.sort(function (a, b) { return b.now - a.now; });
    var resNow = res.reduce(function (s, x) { return s + x.now; }, 0);
    var pots = (D.budget || []).filter(inF), potSum = pots.reduce(function (s, p) { return s + (p.betrag || 0); }, 0);
    var goals = filter === "firma" ? 0 : (D.ziele || []).reduce(function (s, z) { var c = zielCalc(z); return s + (c.pm || 0); }, 0);
    return { income: income, incUnknown: incUnknown, fix: fix, res: res, resNow: resNow, resAvg: resAvg, pots: pots, potSum: potSum, goals: goals, free: income - fix - resNow - potSum - goals, unknown: unknown };
  }
  function renderBudget() {
    var B = budget();
    var h = '<section class="card budget"><h2>Monatsbudget <span class="hint">pro Monat</span></h2>';
    if (!B.income) h += '<div class="banner" style="margin:0 0 12px">Keine regelmässigen Einnahmen gefunden. Trage deinen Lohn im Blatt «Einnahmen» mit Rhythmus «monatlich» ein. Bis dahin: <b>prüfen</b>.</div>';
    var segs = [["Fixkosten", B.fix, "var(--s1)"], ["Zur Seite legen", B.resNow, "var(--s2)"], ["Budget-Töpfe", B.potSum, "var(--s3)"], ["Sparziele", B.goals, "var(--s5)"], ["Frei für dich", Math.max(0, B.free), "var(--s4)"]];
    var tot = Math.max(B.income, B.fix + B.resNow + B.potSum + B.goals) || 1;
    h += '<div class="free"><div class="fl">Frei für dich</div><div class="fv num' + (B.free < 0 ? " neg" : "") + '">CHF ' + chfShort(B.free) + '</div><div class="fs">von CHF ' + chfShort(B.income) + " Einnahmen im Monat</div></div>";
    h += '<div class="stack">' + segs.filter(function (s) { return s[1] > 0; }).map(function (s) { return '<i style="flex:' + s[1] / tot + ";background:" + s[2] + '" data-tip="' + s[0] + ": CHF " + chfShort(s[1]) + '"></i>'; }).join("") + "</div>";
    h += '<ul class="legend blg">' + segs.map(function (s, i) { return '<li><span class="sw" style="background:' + s[2] + '"></span><span>' + s[0] + '</span><span class="v num">' + (i === 4 && B.free < 0 ? "− " + chfShort(-B.free) : chfShort(s[1])) + "</span></li>"; }).join("") + "</ul>";
    if (B.free < 0) h += '<div class="warnline">⚠︎ Es fehlen CHF ' + chfShort(-B.free) + " pro Monat. Prüfe Töpfe oder Abos.</div>";
    // Rücklagen
    h += '<details class="bd"><summary><span>Zur Seite legen</span><b class="num">CHF ' + chfShort(B.resNow) + " / Monat</b></summary>" +
      '<p class="mini">Für Zahlungen, die nicht jeden Monat kommen (Jahresprämien, Steuern …). So viel pro Monat aufs Sparkonto, damit bei Fälligkeit alles da ist. Langfristig im Schnitt CHF ' + chfShort(B.resAvg) + " pro Monat.</p>" +
      (B.res.length ? '<ul class="plist">' + B.res.map(function (x) {
        return "<li><span>" + esc(x.n) + "<small>CHF " + chfShort(x.betrag) + " · " + esc(x.rh) + (x.v ? " · fällig " + MON[x.v.getMonth()] + " " + x.v.getFullYear() + " (in " + x.months + " Mt.)" : " · Datum fehlt, Schnitt gerechnet") + '</small></span><span class="num">' + chf(x.now) + "</span></li>";
      }).join("") + "</ul>" : '<div class="empty">Keine unregelmässigen Zahlungen.</div>') + "</details>";
    // Töpfe
    h += '<details class="bd"><summary><span>Budget-Töpfe</span><b class="num">CHF ' + chfShort(B.potSum) + " / Monat</b></summary>" +
      (B.pots.length ? '<ul class="plist">' + B.pots.map(function (p) { return "<li><span>" + esc(p.name) + (p.pending ? "<small>neu in der App</small>" : p.quelle ? "<small>" + esc(p.quelle) + "</small>" : "") + '</span><span class="num">' + chf(p.betrag) + "</span></li>"; }).join("") + "</ul>"
        : '<div class="empty">Noch keine Töpfe. Lege sie im Blatt «Budget» in Finanzen.xlsx an (Topf, Betrag pro Monat) oder hier mit ＋.</div>') +
      '<button class="btn ghost" data-act="addtopf" style="margin-top:8px">＋ Topf hinzufügen (z.B. Tanken)</button></details>';
    if (B.unknown.length) h += '<div class="mini" style="margin-top:8px">Nicht eingerechnet, Betrag oder Rhythmus fehlt: ' + B.unknown.map(esc).join(", ") + " (prüfen)</div>";
    h += '<div class="mini" style="margin-top:6px">Rechnungen, die diesen Monat fällig sind, zahlst du aus dem laufenden Monat. Keine Finanzberatung.</div></section>';
    return h;
  }

  /* ---------------- Zahlungsplan ---------------- */
  function plan() {
    var t = today(), start = new Date(t.getFullYear(), t.getMonth(), 1), months = [];
    for (var i = 0; i < 12; i++) months.push({ d: new Date(start.getFullYear(), start.getMonth() + i, 1), sum: 0, items: [] });
    var undated = [];
    function idx(d) { return (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth(); }
    D.abos.filter(inF).filter(aktiv).forEach(function (a) {
      var f = factor(a.rhythmus), b = a.betrag; if (b == null || !f) return;
      if (f === 12 || f === 52) { var per = f === 12 ? b : b * 52 / 12; months.forEach(function (m) { m.sum += per; m.items.push({ n: a.name, v: per, k: "Abo · " + a.rhythmus }); }); return; }
      var v = fromIso(a.verl); if (!v) { undated.push({ n: a.name, v: b, k: a.rhythmus }); return; }
      var step = 12 / f;
      for (var j = -24; j < 24; j++) { var x = idx(v) + j * step; if (x >= 0 && x < 12) { months[x].sum += b; months[x].items.push({ n: a.name, v: b, k: "Abo · " + a.rhythmus }); } }
    });
    D.rechnungen.filter(inF).forEach(function (r) {
      if (r.status === "bezahlt" || r.betrag == null) return; var d = fromIso(r.faellig); if (!d) return;
      var x = Math.max(0, idx(d)); if (x < 12) { months[x].sum += r.betrag; months[x].items.push({ n: r.absender, v: r.betrag, k: d < t ? "Rechnung · überfällig" : "Rechnung", over: d < t }); }
    });
    months.forEach(function (m) { m.items.sort(function (a, b) { return b.v - a.v; }); });
    return { months: months, undated: undated };
  }
  var planSel = 0;
  function renderPlan() {
    var P = plan(), max = Math.max.apply(null, P.months.map(function (m) { return m.sum; }).concat([1]));
    var avg = P.months.reduce(function (s, m) { return s + m.sum; }, 0) / 12;
    var h = '<div class="plan" role="list">' + P.months.map(function (m, i) {
      var hi = m.sum > avg * 1.15;
      return '<button class="pm' + (i === planSel ? " sel" : "") + (hi ? " peak" : "") + '" data-plan="' + i + '" role="listitem" aria-label="' + MON[m.d.getMonth()] + " CHF " + chfShort(m.sum) + '">' +
        '<span class="pv num">' + (m.sum >= 1000 ? (m.sum / 1000).toFixed(1).replace(".0", "") + "k" : chfShort(m.sum)) + '</span><span class="pb"><i style="height:' + Math.max(4, m.sum / max * 100) + '%"></i></span><span class="pl">' + MON[m.d.getMonth()] + "</span></button>";
    }).join("") + "</div>";
    var m = P.months[planSel];
    h += '<div class="pdetail"><div class="pdh"><b>' + m.d.toLocaleDateString("de-CH", { month: "long", year: "numeric" }) + '</b><span class="num">CHF ' + chfShort(m.sum) + "</span></div>" +
      (m.items.length ? '<ul class="plist">' + m.items.map(function (x) { return '<li class="' + (x.over ? "over" : "") + '"><span>' + esc(x.n) + "<small>" + esc(x.k) + '</small></span><span class="num">' + chf(x.v) + "</span></li>"; }).join("") + "</ul>" : '<div class="empty">Nichts geplant.</div>') + "</div>";
    if (P.undated.length) h += '<div class="mini" style="margin-top:8px">Ohne Datum, darum nicht eingeplant: ' + P.undated.map(function (x) { return esc(x.n); }).join(", ") + " (prüfen)</div>";
    h += '<div class="mini" style="margin-top:6px">Dunkle Balken = teurere Monate als üblich. Monatliche Abos sind jeden Monat drin.</div>';
    return h;
  }

  /* ---------------- eigene Einträge ---------------- */
  var addType = "rechnung", attachKey = null;
  var FORMS = {
    rechnung: [["name", "Absender", "text", "z.B. Krankenkasse"], ["betrag", "Betrag in CHF", "num"], ["datum", "Fällig am", "date"], ["status", "Status", "sel", ["offen", "bezahlt", "prüfen"]], ["kategorie", "Kategorie", "text", "z.B. Versicherung"], ["quelle", "Quelle / Notiz", "text", "z.B. Brief vom 3.12."]],
    abo: [["name", "Name", "text", "z.B. Fitness"], ["betrag", "Betrag in CHF", "num"], ["rhythmus", "Rhythmus", "sel", ["monatlich", "quartalsweise", "halbjährlich", "jährlich"]], ["kategorie", "Kategorie", "text", "z.B. Freizeit & Abos"], ["datum", "Nächste Verlängerung", "date"], ["frist", "Kündigungsfrist", "text", "z.B. 3 Monate"], ["quelle", "Quelle / Notiz", "text", ""]],
    kk: [["name", "Arzt / Leistung", "text", "z.B. Zahnarzt"], ["betrag", "Rechnungsbetrag in CHF", "num"], ["datum", "Datum der Rechnung", "date"], ["status", "Status", "sel", ["noch schicken", "eingeschickt", "zurück"]], ["quelle", "Notiz", "text", ""]],
    ziel: [["name", "Sparziel", "text", "z.B. Ferien Kroatien"], ["betrag", "Zielbetrag in CHF", "num"], ["gespart", "Schon gespart in CHF", "text", "0"], ["datum", "Bis wann", "date"], ["quelle", "Notiz", "text", ""]],
    topf: [["name", "Budget-Topf", "text", "z.B. Tanken"], ["betrag", "Betrag pro Monat in CHF", "num"], ["quelle", "Notiz", "text", ""]],
    einnahme: [["name", "Bezeichnung", "text", "z.B. Lohn"], ["betrag", "Betrag in CHF", "num"], ["rhythmus", "Rhythmus", "sel", ["einmalig", "monatlich", "jährlich"]], ["datum", "Datum", "date"], ["quelle", "Quelle / Notiz", "text", ""]]
  };
  function renderForm() {
    $$("[data-addtype]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.addtype === addType); });
    $("#add-fields").innerHTML = FORMS[addType].map(function (f) {
      var inp = f[2] === "sel" ? '<select name="' + f[0] + '">' + f[3].map(function (o) { return "<option>" + o + "</option>"; }).join("") + "</select>"
        : '<input name="' + f[0] + '" ' + (f[2] === "num" ? 'inputmode="decimal" placeholder="0.00"' : f[2] === "date" ? 'type="date"' : 'placeholder="' + esc(f[3] || "") + '"') + (f[0] === "name" ? " required" : "") + ">";
      return '<label class="fld"><span>' + f[1] + "</span>" + inp + "</label>";
    }).join("");
  }
  function openAdd() { renderForm(); $("#add-bereich").value = filter === "firma" ? "firma" : "privat"; sheetOpen("#addsheet"); }
  function saveAdd(e) {
    e.preventDefault();
    var fd = new FormData($("#addform")), f = {};
    FORMS[addType].forEach(function (x) { f[x[0]] = clean(fd.get(x[0]) || ""); });
    if (!f.name) { toast("Bitte einen Namen eingeben."); return; }
    f.betrag = parseAmount(f.betrag);
    if (!f.quelle) f.quelle = "Eingabe in der App am " + dCH(today());
    var bf = $("#add-file").files[0];
    var list = getPending();
    list.push({ id: "app-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: addType, bereich: $("#add-bereich").value, f: f, createdAt: new Date().toISOString() });
    setPending(list);
    attach(rowKey(addType, f.name, f.betrag), bf).then(function () { $("#add-file").value = ""; $("#add-file-name").textContent = "Foto oder PDF wählen"; load(); render(); sheetClose(); toast("✓ Gespeichert" + (bf ? " mit Beleg" : "") + ". Denk ans Sichern für die Tabelle."); });
  }
  var FELD = { status: "Status", check: "Abo-Check", gespart: "Gespart", betrag: "Betrag", faellig: "fällig am", verl: "nächste Verlängerung", rhythmus: "Rhythmus", frist: "Kündigungsfrist", gekAm: "gekündigt am", endet: "läuft bis", bezahltAm: "bezahlt am" };
  var REG = { rechnung: "Rechnungen", abo: "Abos & Fixkosten", einnahme: "Einnahmen", topf: "Budget", kk: "Krankenkasse", ziel: "Sparziele" };
  function exportPending() {
    var list = getPending(), ch = getChanges(), chl = Object.keys(ch).map(function (k) { return ch[k]; }).filter(function (x) { return !x.exportedAt; });
    if (!list.length && !chl.length) { toast("Nichts Neues zum Sichern."); return; }
    _export(list, function () { var c = getChanges(), now = new Date().toISOString(); Object.keys(c).forEach(function (k) { c[k].exportedAt = c[k].exportedAt || now; }); localStorage.setItem(CHG, JSON.stringify(c)); }, chl);
  }
  function _export(list, after, chl) {
    var out = { typ: "finanzplaner-eintraege", version: 1, erstellt: new Date().toISOString(), hinweis: "Nur Eingaben aus der App (keine Belege). Wird beim nächsten Update in Finanzen.xlsx übernommen und danach gelöscht.",
      eintraege: list.map(function (p) {
        var f = p.f, row = p.t === "rechnung" ? { "Absender": f.name, "Betrag in CHF": f.betrag, "fällig am": f.datum, "Status": f.status, "Kategorie": f.kategorie, "Quelle": f.quelle }
          : p.t === "abo" ? { "Name": f.name, "Kategorie": f.kategorie, "Betrag": f.betrag, "Rhythmus": f.rhythmus, "Kosten pro Jahr": f.betrag != null && factor(f.rhythmus) ? f.betrag * factor(f.rhythmus) : null, "nächste Verlängerung": f.datum, "Kündigungsfrist": f.frist, "Quelle": f.quelle }
          : p.t === "kk" ? { "Arzt / Leistung": f.name, "Betrag": f.betrag, "Datum": f.datum, "Status": f.status, "Rückerstattung": null, "Quelle": f.quelle }
          : p.t === "ziel" ? { "Ziel": f.name, "Zielbetrag": f.betrag, "Gespart": parseAmount(f.gespart) || 0, "Bis": f.datum, "Quelle": f.quelle }
          : p.t === "topf" ? { "Topf": f.name, "Betrag pro Monat": f.betrag, "Quelle": f.quelle }
          : { "Bezeichnung": f.name, "Betrag": f.betrag, "Rhythmus": f.rhythmus, "Datum": f.datum, "Quelle": f.quelle };
        return { id: p.id, blatt: p.bereich === "firma" && /rechnung|abo|einnahme/.test(p.t) ? "Firma bomela" : REG[p.t], art: p.bereich === "firma" && /rechnung|abo|einnahme/.test(p.t) ? { rechnung: "Rechnung", abo: "Abo", einnahme: "Einnahme" }[p.t] : undefined, bereich: p.bereich, erfasst: p.createdAt, werte: row };
      }),
      aenderungen: (chl || []).map(function (x) { var q = x.key.split("|"); return { blatt: { kk: "Krankenkasse", abo: "Abos & Fixkosten", ziel: "Sparziele", rechnung: "Rechnungen", einnahme: "Einnahmen" }[q[0]], eintrag: x.info || q[1], betrag: q[2], feld: FELD[x.feld] || x.feld, neuer_wert: x.wert, geaendert: x.at }; }) };
    var name = "Finanzen-Neu-" + iso(today()) + "-" + String(new Date().getHours()).padStart(2, "0") + String(new Date().getMinutes()).padStart(2, "0") + ".json";
    var blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    function done() { after(); sheetClose(); var now = new Date().toISOString(); setPending(getPending().map(function (p) { p.exportedAt = p.exportedAt || now; return p; })); load(); render(); }
    var file = null; try { file = new File([blob], name, { type: "application/json" }); } catch (e) { }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).then(function () { done(); toast("✓ Gesichert. Ordner: iCloud Drive → Finanzen"); }).catch(function () { });
      return;
    }
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    done(); toast("✓ Datei erstellt. Bitte in iCloud Drive → Finanzen ablegen.");
  }


  /* ---------------- Übertragen auf ein neues Icon / Gerät ---------------- */
  function b64FromBlob(b) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1] || ""); }; r.onerror = function () { res(""); }; r.readAsDataURL(b); }); }
  function blobFromB64(d, type) { var bin = atob(d), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: type || "application/octet-stream" }); }
  function umzugExport() {
    var ls = {};
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^fp-/.test(k) && k !== "fp-lock-v1") ls[k] = localStorage.getItem(k); }
    var all = idbDo("readonly", function (st) { var out = []; var c = st.openCursor(); c.onsuccess = function () { var cur = c.result; if (cur) { out.push({ k: cur.key, v: cur.value }); cur.continue(); } }; return { get result() { return out; } }; }).catch(function () { return []; });
    all.then(function (rows) {
      return Promise.all((rows || []).map(function (r) { return b64FromBlob(r.v.blob).then(function (d) { return { k: r.k, name: r.v.name, type: r.v.type, addedAt: r.v.addedAt, data: d }; }); }));
    }).then(function (bel) {
      var out = { typ: "finanzplaner-uebertragung", version: 1, erstellt: new Date().toISOString(), hinweis: "Nur zum Übertragen auf ein neues App-Icon. Nach dem Laden kannst du diese Datei löschen.", speicher: ls, belege: bel };
      var name = "Finanzen-Uebertragung-" + iso(today()) + ".json";
      var blob = new Blob([JSON.stringify(out)], { type: "application/json" }), file = null;
      try { file = new File([blob], name, { type: "application/json" }); } catch (e) { }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).then(function () { toast("✓ Übertragung gesichert (" + bel.length + " Belege). Jetzt im neuen Icon laden."); }).catch(function () { });
        return;
      }
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast("✓ Übertragungsdatei erstellt (" + bel.length + " Belege).");
    });
  }
  function umzugImport(file) {
    var r = new FileReader();
    r.onload = function () {
      var o; try { o = JSON.parse(r.result); } catch (e) { return toast("Diese Datei kann ich nicht lesen."); }
      if (!o || o.typ !== "finanzplaner-uebertragung") return toast("Das ist keine Übertragungsdatei. Bitte «Finanzen-Uebertragung-….json» wählen.");
      Object.keys(o.speicher || {}).forEach(function (k) { if (/^fp-/.test(k) && k !== "fp-lock-v1") localStorage.setItem(k, o.speicher[k]); });
      var bel = o.belege || [];
      Promise.all(bel.map(function (b) { return belegPut(b.k, { name: b.name, type: b.type, blob: blobFromB64(b.data, b.type), addedAt: b.addedAt }); }))
        .catch(function () { }).then(belegIndex).then(function () { load(); render(); sheetClose(); toast("✓ Alles übernommen (" + bel.length + " Belege). Code-Sperre bitte neu einstellen."); });
    };
    r.readAsText(file);
  }
  document.addEventListener("change", function (e) { if (e.target && e.target.id === "umzug-file" && e.target.files[0]) { umzugImport(e.target.files[0]); e.target.value = ""; } });

  /* ---------------- Eintrag öffnen & bearbeiten ---------------- */
  function itemId(key) { return "it-" + hashStr(String(key || "")); }
  function clipK(k) {
    return BELEGE[k] ? '<button class="chip clip" data-act="beleg" data-key="' + esc(k) + '">📎 Beleg</button>'
      : '<button class="chip clip add" data-act="attach" data-key="' + esc(k) + '">＋ Beleg</button>';
  }
  function findItem(t, key) { return (t === "rechnung" ? D.rechnungen : D.abos).filter(function (x) { return x._key === key; })[0] || null; }
  function flashItem(key) {
    var el = document.getElementById(itemId(key)); if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }
  function openItem(t, key, noEdit) {
    var reg = t === "rechnung" ? "rech" : "abos", it = findItem(t, key);
    regState[reg].q = ""; regState[reg].f = "alle";
    if (it && !inF(it)) setFilter("alle"); else render();
    setTab(reg);
    setTimeout(function () { flashItem(key); if (!noEdit && it) setTimeout(function () { openEdit(t, key); }, 420); }, 60);
  }
  var EDF = {
    rechnung: [["betrag", "Betrag in CHF", "num"], ["faellig", "Fällig am", "date"], ["status", "Status", "sel", ["offen", "bezahlt", "prüfen"]], ["bezahltAm", "Bezahlt am (falls du es weisst)", "date", "", "payf"]],
    abo: [["status", "Status", "sel", ["läuft", "gekündigt"]], ["gekAm", "Gekündigt am", "date", "", "gekf"], ["endet", "Läuft noch bis (letzter Tag, falls bekannt)", "date", "", "gekf"],
      ["betrag", "Betrag in CHF", "num"], ["rhythmus", "Rhythmus", "sel", ["monatlich", "quartalsweise", "halbjährlich", "jährlich"]], ["verl", "Nächste Verlängerung", "date", "", "runf"], ["frist", "Kündigungsfrist", "text", "z.B. 3 Monate", "runf"]]
  };
  var editCtx = null;
  function curVal(it, t, f) {
    if (t === "abo" && f === "status") return aktiv(it) ? "läuft" : "gekündigt";
    var v = it[f]; if (v == null) return ""; if (f === "betrag") return String(v); return String(v);
  }
  function editToggle() {
    var st = $("#fix-body [name=status]"); if (!st) return;
    $$("#fix-body .gekf").forEach(function (el) { el.style.display = st.value === "gekündigt" ? "" : "none"; });
    $$("#fix-body .runf").forEach(function (el) { el.style.display = st.value === "gekündigt" ? "none" : ""; });
    $$("#fix-body .payf").forEach(function (el) { el.style.display = st.value === "bezahlt" ? "" : "none"; });
  }
  function openEdit(t, key, gek) {
    var it = findItem(t, key); if (!it) { toast("Eintrag nicht gefunden."); return; }
    editCtx = { t: t, key: key, it: it };
    var name = t === "rechnung" ? it.absender : it.name;
    $("#fix-t").textContent = name;
    $("#fix-info").textContent = (t === "rechnung" ? "Rechnung" : "Abo / Fixkosten") + (it.quelle ? " · Quelle: " + it.quelle : "");
    var F = EDF[t].map(function (f) {
      var cur = curVal(it, t, f[0]), val = cur;
      if (gek && f[0] === "status") val = "gekündigt";
      if (gek && f[0] === "gekAm" && !cur) val = iso(today());
      var inp;
      if (f[2] === "sel") { var opts = f[3].slice(); if (cur && opts.indexOf(cur) < 0) opts.unshift(cur); inp = '<select name="' + f[0] + '" data-o="' + esc(cur) + '">' + opts.map(function (o) { return "<option" + (o === val ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>"; }
      else inp = '<input name="' + f[0] + '" data-o="' + esc(cur) + '" value="' + esc(val) + '"' + (f[2] === "date" ? ' type="date"' : f[2] === "num" ? ' inputmode="decimal" placeholder="0.00"' : ' placeholder="' + esc(f[3] || "") + '"') + ">";
      return '<label class="fld' + (f[4] ? " " + f[4] : "") + '"><span>' + f[1] + "</span>" + inp + "</label>";
    }).join("");
    var hint = t === "abo" ? '<p class="mini">Gekündigte Abos zählen nicht mehr zu deinen Fixkosten. Kündigen selbst machst du beim Anbieter.</p>' : '<p class="mini">Bezahlt markierte Rechnungen verschwinden aus «offen» und «überfällig».</p>';
    $("#fix-body").innerHTML = F + hint + '<button class="btn primary" data-act="editsave">Speichern</button><button class="btn ghost" data-act="close">Abbrechen</button>';
    var st = $("#fix-body [name=status]"); if (st) st.addEventListener("change", editToggle);
    editToggle();
    sheetOpen("#fixsheet");
  }
  function saveEdit() {
    var c = editCtx; if (!c) return;
    var name = c.t === "rechnung" ? c.it.absender : c.it.name, n = 0, gekNow = false;
    $$("#fix-body [name]").forEach(function (el) {
      var o = el.dataset.o || "", v = el.value.trim();
      if (el.closest(".fld").style.display === "none") return;
      if (el.name === "betrag") { if (!v) return; var a = parseAmount(v); if (a == null) return; if (o && Math.abs(a - parseFloat(o)) < 0.005) return; setChange(c.key, "betrag", a, name); n++; return; }
      if (v === o) return;
      if (el.name === "status" && v === "gekündigt") gekNow = true;
      setChange(c.key, el.name, v, name); n++;
    });
    sheetClose();
    if (!n) { toast("Nichts geändert."); return; }
    var reg = c.t === "rechnung" ? "rech" : "abos";
    load(); render(); setTab(reg);
    setTimeout(function () { flashItem(c.key); }, 60);
    toast(gekNow ? "✂︎ Als gekündigt eingetragen. Mit «Sichern» kommt es in Finanzen.xlsx." : "✓ Gespeichert. Mit «Sichern» kommt es in Finanzen.xlsx.");
  }

  /* ---------------- Was noch nicht gesichert ist ---------------- */
  var TYPL = { rechnung: "Rechnung", abo: "Abo", einnahme: "Einnahme", kk: "Krankenkasse", ziel: "Sparziel", topf: "Budget-Topf" };
  function showVal(feld, v) {
    if (feld === "check") return v ? "🤔 kündigen?" : "✓ brauche ich";
    if (v === "" || v == null) return "(leer)";
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return dCH(fromIso(v));
    if (feld === "betrag" || feld === "gespart") return chf(v);
    return String(v);
  }
  function unsavedGroups() {
    var C = getChanges(), G = {}, order = [];
    Object.keys(C).filter(function (k) { return !C[k].exportedAt; }).sort(function (a, b) { return (C[a].at || "").localeCompare(C[b].at || ""); }).forEach(function (k) {
      var x = C[k]; if (!G[x.key]) { G[x.key] = { key: x.key, info: x.info, ks: [], parts: [] }; order.push(x.key); }
      G[x.key].ks.push(k); G[x.key].parts.push((FELD[x.feld] || x.feld) + " → " + showVal(x.feld, x.wert));
    });
    return order.map(function (k) { return G[k]; });
  }
  function unsaved() { return getPending().filter(function (p) { return !p.exportedAt; }).length + unsavedGroups().length; }
  function openPendList() {
    var P = getPending().filter(function (p) { return !p.exportedAt; });
    var rows = P.map(function (p) {
      return '<li><div class="pl-t"><b>' + esc(p.f.name) + "</b><small>Neuer Eintrag · " + TYPL[p.t] + (p.f.betrag != null ? " · " + chf(p.f.betrag) : "") + " · erfasst " + dCH(new Date(p.createdAt)) + "</small></div>" +
        '<div class="pl-a"><button data-act="pendgo" data-t="' + p.t + '" data-key="' + esc(pendKey(p.t, p.f.name, p.f.betrag)) + '">Ansehen</button><button data-act="delp2" data-id="' + esc(p.id) + '">Verwerfen</button></div></li>';
    }).concat(unsavedGroups().map(function (g) {
      var q = g.key.split("|"), t = q[0];
      return '<li><div class="pl-t"><b>' + esc(g.info || q[1]) + "</b><small>Änderung · " + (TYPL[t] || t) + " · " + esc(g.parts.join(", ")) + "</small></div>" +
        '<div class="pl-a"><button data-act="pendgo" data-t="' + t + '" data-key="' + esc(g.key) + '">Ansehen</button><button data-act="undochg" data-k="' + esc(g.ks.join("\n")) + '">Rückgängig</button></div></li>';
    }));
    $("#fix-t").textContent = "Noch nicht in Finanzen.xlsx";
    $("#fix-info").textContent = "";
    $("#fix-body").innerHTML = (rows.length ? '<ul class="pendlist">' + rows.join("") + "</ul>" : '<div class="empty">Alles gesichert ✓</div>') +
      '<div class="explain"><b>Was heisst «Sichern»?</b> Hier sind nur deine <b>Eingaben in der App</b> (neue Einträge, «bezahlt», «gekündigt», ergänzte Angaben). <b>Belege (📎 Fotos/PDFs) gehören nicht dazu</b>: die bleiben nur auf diesem Gerät und werden nirgends gespeichert.<br><br>' +
      'Beim Sichern entsteht eine kleine Datei «Finanzen-Neu-….json». Leg sie in <b>iCloud Drive → Finanzen</b> ab. Beim nächsten Update übertrage ich sie in Finanzen.xlsx (nichts wird überschrieben) und lösche danach nur diese kleine Datei.</div>' +
      (rows.length ? '<button class="btn primary" data-act="export">Jetzt sichern</button>' : "") + '<button class="btn ghost" data-act="close">Schliessen</button>';
    sheetOpen("#fixsheet");
  }

  /* ---------------- Geht's auf? ---------------- */
  var geldSel = null;
  function geld() {
    var P = plan(), B = budget(), t = today(), N = 6, start = new Date(t.getFullYear(), t.getMonth(), 1);
    function idx(d) { return (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth(); }
    var M = [], kum = 0;
    for (var i = 0; i < N; i++) M.push({ d: P.months[i].d, ein: 0, einIt: [], aus: P.months[i].sum, ausIt: P.months[i].items, pots: B.potSum });
    D.einnahmen.filter(inF).forEach(function (e) {
      var f = factor(e.rhythmus), b = e.betrag; if (b == null || f == null) return;
      if (f === 12 || f === 52) { var per = f === 12 ? b : b * 52 / 12; M.forEach(function (m) { m.ein += per; m.einIt.push({ n: e.name, v: per, k: e.rhythmus }); }); return; }
      var d = fromIso(e.datum); if (!d) return;
      if (f === 0) { var x = idx(d); if (x >= 0 && x < N) { M[x].ein += b; M[x].einIt.push({ n: e.name, v: b, k: "einmalig" }); } return; }
      var step = 12 / f; for (var j = -24; j < 24; j++) { var y = idx(d) + j * step; if (y >= 0 && y < N) { M[y].ein += b; M[y].einIt.push({ n: e.name, v: b, k: e.rhythmus }); } }
    });
    var K = getKonto();
    if (K) {
      kum = K.betrag; var m0 = M[0]; m0.rest = true; m0.ein = 0; m0.einIt = []; m0.pots = 0;
      m0.ausIt = m0.ausIt.filter(function (x) { return /^Rechnung/.test(x.k); }); m0.aus = m0.ausIt.reduce(function (s5, x) { return s5 + x.v; }, 0);
    }
    M.forEach(function (m) {
      m.saldo = m.ein - m.aus - m.pots; kum += m.saldo; m.kum = kum;
      if (K) m.st = m.kum < 0 ? "fehlt" : (m.saldo < 0 || m.kum < (m.ein || 1000) * 0.1) ? "knapp" : "ok";
      else m.st = m.saldo >= 0 ? (m.ein && m.saldo < m.ein * 0.05 ? "knapp" : "ok") : (m.kum >= 0 ? "knapp" : "fehlt");
    });
    return { M: M, B: B, K: K, bad: M.filter(function (m) { return m.st === "fehlt"; }), tight: M.filter(function (m) { return m.st === "knapp"; }), noInc: !M.some(function (m) { return m.ein > 0; }) };
  }
  var KONTO = "fp-konto-v1";
  function getKonto() { try { var k = JSON.parse(localStorage.getItem(KONTO) || "{}")[filter === "firma" ? "firma" : "privat"]; return k && k.betrag != null ? k : null; } catch (e) { return null; } }
  function setKonto(v) { var all = {}; try { all = JSON.parse(localStorage.getItem(KONTO) || "{}"); } catch (e) { } var f = filter === "firma" ? "firma" : "privat"; if (v == null) delete all[f]; else all[f] = { betrag: v, datum: iso(today()) }; localStorage.setItem(KONTO, JSON.stringify(all)); }
  function openKonto() {
    var K = getKonto();
    $("#fix-t").textContent = filter === "firma" ? "Kontostand bomela" : "Kontostand heute";
    $("#fix-info").textContent = "";
    $("#fix-body").innerHTML = '<p>Schau im E-Banking nach und trag den Betrag ein, der heute auf deinem Konto ist. Er bleibt <b>nur auf diesem Gerät</b>, kommt nicht in Finanzen.xlsx und wird nirgends hin geschickt.</p>' +
      '<label class="fld"><span>Kontostand in CHF</span><input id="konto-in" inputmode="decimal" placeholder="0.00" value="' + (K ? esc(String(K.betrag)) : "") + '"></label>' +
      '<button class="btn primary" data-act="kontosave">Speichern</button>' + (K ? '<button class="btn ghost" data-act="kontodel">Kontostand entfernen</button>' : "") + '<button class="btn ghost" data-act="close">Abbrechen</button>';
    sheetOpen("#fixsheet");
  }
  function monName(d) { return d.toLocaleDateString("de-CH", { month: "long", year: "numeric" }); }
  function geldTips(G) {
    var T = [], t = today(), first = G.bad[0] || G.tight[0];
    if (G.noInc) T.push({ ic: "📈", t: "Einnahmen eintragen", d: "Ich finde keine regelmässigen Einnahmen. Trage deinen Lohn oder das Taggeld unter «Einnahmen» mit Rhythmus «monatlich» ein, sonst kann die Rechnung nicht stimmen.", go: "ein" });
    if (first) {
      var big = first.ausIt.filter(function (x) { return !/monatlich|wöchentlich/.test(x.k); }).slice(0, 3);
      big.forEach(function (x) {
        var mo = idx2(first.d); if (mo >= 2) T.push({ ic: "🐷", t: "Für " + x.n + " vorsparen", d: "CHF " + chfShort(x.v) + " sind im " + MON[first.d.getMonth()] + " fällig. Legst du ab jetzt CHF " + chfShort(x.v / mo) + " pro Monat zur Seite, ist das Geld dann da." });
        else if (/Rechnung/.test(x.k) && x.v >= 200) T.push({ ic: "📞", t: "Ratenzahlung oder Aufschub für " + x.n, d: "Bei grösseren Rechnungen (CHF " + chfShort(x.v) + ") kannst du beim Absender fragen, ob du in Raten oder später zahlen darfst. Lieber vorher fragen als eine Mahnung bekommen." });
      });
    }
    var ac = aboCheck();
    if (ac.n) T.push({ ic: "✂︎", t: ac.n + " Abos sind als «kündigen?» markiert", d: "Wenn du sie kündigst, sparst du etwa CHF " + chfShort(ac.year / 12) + " pro Monat (CHF " + chfShort(ac.year) + " im Jahr).", go: "abos" });
    else {
      var fz = D.abos.filter(inF).filter(aktiv).filter(function (a) { return factor(a.rhythmus) === 12 && a.betrag != null && /freizeit|abo|streaming|unterhalt|app|software/i.test(a.kategorie || ""); }).sort(function (a, b) { return b.betrag - a.betrag; }).slice(0, 3);
      if (fz.length) T.push({ ic: "🤔", t: "Abos überprüfen", d: "Brauchst du alle? Zum Beispiel " + fz.map(function (a) { return a.name + " (CHF " + chfShort(a.betrag) + ")"; }).join(", ") + ". Markiere sie unter Abos mit «🤔 kündigen?», dann siehst du, wie viel du sparen könntest.", go: "abos" });
    }
    if (G.B.potSum > 0 && (G.bad.length || G.tight.length)) T.push({ ic: "🧺", t: "Budget-Töpfe etwas kleiner", d: "Deine Töpfe sind CHF " + chfShort(G.B.potSum) + " pro Monat. 10 % weniger bringen CHF " + chfShort(G.B.potSum * 0.1) + " pro Monat." });
    var kk = (D.kk || []).filter(function (k) { return k.status === "noch schicken"; });
    if (kk.length && filter !== "firma") T.push({ ic: "🩺", t: kk.length + " Arztrechnungen einschicken", d: "Zusammen CHF " + chfShort(kk.reduce(function (s, k) { return s + (k.betrag || 0); }, 0)) + ". Je nach Franchise bekommst du einen Teil von der Krankenkasse zurück.", go: "kk" });
    var Z = (D.ziele || []).filter(function (z) { return (zielCalc(z).pm || 0) > 0; });
    if (Z.length && G.bad.length && filter !== "firma") T.push({ ic: "⏸", t: "Sparziele kurz pausieren", d: "Für deine Sparziele bräuchtest du etwa CHF " + chfShort(Z.reduce(function (s, z) { return s + zielCalc(z).pm; }, 0)) + " pro Monat. In einem knappen Monat ist es okay, einmal weniger zu sparen.", go: "ziele" });
    return T;
  }
  function idx2(d) { var t = today(); return (d.getFullYear() - t.getFullYear()) * 12 + d.getMonth() - t.getMonth(); }
  function geldCard() {
    var G = geld(), first = G.bad[0] || G.tight[0];
    var cls = G.noInc || G.bad.length ? "bad" : G.tight.length ? "warn" : "ok";
    var title = G.noInc ? "Einnahmen fehlen" : G.bad.length ? "Im " + monName(G.bad[0].d) + " fehlen CHF " + chfShort(G.K ? -G.bad[0].kum : -G.bad[0].saldo) : G.tight.length ? "Im " + monName(G.tight[0].d) + " wird es knapp" : "Die nächsten 6 Monate gehen auf";
    var sub = G.noInc ? "Ohne Einnahmen kann ich nicht rechnen. Antippen für Details." : G.bad.length ? (G.bad.length > 1 ? G.bad.length + " Monate gehen nicht auf. " : "") + (!G.K && G.bad[0].kum > G.bad[0].saldo ? "Mit dem Überschuss der Monate davor fehlen noch CHF " + chfShort(-G.bad[0].kum) + ". " : "") + "Antippen für Tipps." : G.tight.length ? "Geht nur mit dem Geld, das du vorher übrig hast. Antippen für Tipps." : "Einnahmen decken Zahlungen und Budget. Antippen für die Monate.";
    return '<button class="geldcard ' + cls + '" data-go="geld"><span class="gi">' + (cls === "ok" ? "✓" : "!") + '</span><span class="gt"><small>Geht’s auf?</small><b>' + esc(title) + "</b><span>" + sub + '</span></span><span class="mini6">' + G.M.map(function (m) { return '<i class="' + m.st + '" title="' + MON[m.d.getMonth()] + '"></i>'; }).join("") + '</span><span class="chev">›</span></button>';
  }
  function renderGeld() {
    var G = geld(), max = Math.max.apply(null, G.M.map(function (m) { return Math.max(m.ein, m.aus + m.pots); }).concat([1]));
    var h = '<button class="back" data-go="home">‹ Übersicht</button><div class="reg-head"><h2>Geht’s auf?</h2><div class="tot">nächste 6 Monate<b class="num' + (G.bad.length ? " neg" : "") + '">' + (G.bad.length ? G.bad.length + " ⚠︎" : "✓") + "</b></div></div>";
    var K = G.K, kAge = K ? diffDays(today(), fromIso(K.datum)) : 0;
    h += '<button class="konto' + (K ? "" : " empty") + '" data-act="konto"><span class="ki">🏦</span><span><small>' + (filter === "firma" ? "Kontostand bomela" : "Kontostand") + "</small>" +
      (K ? '<b class="num">CHF ' + chfShort(K.betrag) + "</b><em" + (kAge > 14 ? ' class="old"' : "") + ">Stand " + dCH(fromIso(K.datum)) + (kAge > 14 ? " · bitte aktualisieren" : "") + "</em>"
        : "<b>Kontostand eintragen</b><em>Dann rechne ich ab deinem echten Kontostand. Bleibt nur auf diesem Gerät.</em>") + '</span><span class="chev">✎</span></button>';
    h += '<p class="note" style="text-align:left;margin:0 2px 12px">' + (K ? "Ab deinem Kontostand: zuerst die offenen Rechnungen bis Ende " + MON[G.M[0].d.getMonth()] + ", dann pro Monat Einnahmen minus Zahlungen und Budget-Töpfe. Rechts klein: so viel ist danach noch auf dem Konto." : "Pro Monat: Einnahmen minus alle Zahlungen (Abos, Rechnungen, Jahresprämien) minus deine Budget-Töpfe.") + " Monat antippen für Details.</p>";
    h += '<div class="months">' + G.M.map(function (m, i) {
      var open = geldSel === i, out = m.aus + m.pots;
      var lab = G.K ? (m.kum >= 0 ? "Konto: " : "Konto: −") + chfShort(Math.abs(m.kum)) : m.st === "ok" ? "✓ geht auf" : m.st === "knapp" ? (m.saldo < 0 ? "knapp, nur mit Reserve" : "knapp") : "fehlt";
      return '<div class="mo ' + m.st + (open ? " open" : "") + '"><button class="moh" data-act="geldsel" data-i="' + i + '" aria-expanded="' + open + '"><span class="mn"><b>' + MON[m.d.getMonth()] + "</b><small>" + (m.rest ? "Rest" : m.d.getFullYear()) + "</small></span>" +
        '<span class="bars"><span class="br in' + (m.ein / max < 0.3 ? " lo" : "") + '" style="--w:' + (m.ein / max * 100) + '%"><i style="width:' + (m.ein / max * 100) + '%"></i><em>+ ' + chfShort(m.ein) + '</em></span><span class="br out' + (out / max < 0.3 ? " lo" : "") + '" style="--w:' + (out / max * 100) + '%"><i style="width:' + (out / max * 100) + '%"></i><em>− ' + chfShort(out) + "</em></span></span>" +
        '<span class="sal"><b class="num">' + (m.saldo >= 0 ? "+" : "−") + " " + chfShort(Math.abs(m.saldo)) + "</b><small>" + lab + "</small></span></button>" +
        (open ? '<div class="mod">' +
          '<div class="modh">Einnahmen <b class="num">CHF ' + chfShort(m.ein) + "</b></div>" + (m.einIt.length ? '<ul class="plist">' + m.einIt.map(function (x) { return "<li><span>" + esc(x.n) + "<small>" + esc(x.k || "") + '</small></span><span class="num">' + chf(x.v) + "</span></li>"; }).join("") + "</ul>" : '<div class="empty">Keine Einnahmen erfasst.</div>') +
          '<div class="modh">Zahlungen <b class="num">CHF ' + chfShort(m.aus) + "</b></div>" + (m.ausIt.length ? '<ul class="plist">' + m.ausIt.map(function (x) { return '<li class="' + (x.over ? "over" : "") + '"><span>' + esc(x.n) + "<small>" + esc(x.k) + '</small></span><span class="num">' + chf(x.v) + "</span></li>"; }).join("") + "</ul>" : "") +
          '<div class="modh">Budget-Töpfe <b class="num">CHF ' + chfShort(m.pots) + "</b></div>" +
          '<div class="modh tot">Bleibt ' + (m.saldo < 0 ? "<span class=neg>es fehlen</span>" : "übrig") + ' <b class="num">CHF ' + chfShort(Math.abs(m.saldo)) + "</b></div>" +
          (G.K ? '<div class="mini">Auf dem Konto danach: ' + (m.kum >= 0 ? "" : "−") + "CHF " + chfShort(Math.abs(m.kum)) + "</div>" : i > 0 ? '<div class="mini">Zusammengezählt seit ' + MON[G.M[0].d.getMonth()] + ": " + (m.kum >= 0 ? "+" : "−") + " CHF " + chfShort(Math.abs(m.kum)) + "</div>" : "") + "</div>" : "") + "</div>";
    }).join("") + "</div>";
    var T = geldTips(G);
    h += '<section class="card" style="margin-top:14px"><h2>' + (G.bad.length || G.tight.length || G.noInc ? "So könntest du es lösen" : "Tipps, damit es so bleibt") + "</h2>" +
      (T.length ? '<ul class="tips">' + T.map(function (x) { return "<li" + (x.go ? ' data-go="' + x.go + '" role="button" tabindex="0"' : "") + '><span class="ti">' + x.ic + "</span><span><b>" + esc(x.t) + "</b><small>" + esc(x.d) + "</small></span>" + (x.go ? '<span class="chev">›</span>' : "") + "</li>"; }).join("") + "</ul>" : '<div class="empty">Alles im grünen Bereich. 🎉</div>') + "</section>";
    h += '<p class="note">' + (G.K ? "Gerechnet ab deinem Kontostand und mit den Daten aus Finanzen.xlsx. Erspartes auf anderen Konten ist nicht drin." : "Gerechnet mit den Daten aus Finanzen.xlsx. Ohne Kontostand zählt nur, was pro Monat rein- und rausgeht.") + " Keine Finanzberatung.</p>";
    return h;
  }

  /* ---------------- boot ---------------- */
  load(); bind();
  setFilter(filter); setTab("home");
  if (lockOn()) showLock("unlock");
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) lockedAt = Date.now();
    else if (lockOn() && lockedAt && Date.now() - lockedAt > 60000 && !$("#lock").classList.contains("on")) showLock("unlock");
  });
  belegIndex().then(render);
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(function () { });
})();
