import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AbstimmenDb } from "../../_db/client";
import { testDb } from "../testDb";
import {
  beteiligung, ergebnisFuer, ergebnisZeichen, ladeWahl, oeffentlichesErgebnis, leseWahlcode, lesbareCodes, urneFuerAuszaehlung, wahlenFuer, wahlFuerCode, wahlPerBeamer,
} from "./abfragen";
import { legeWahlAn, neueCodes, type WahlEingabe } from "./schreiben";
import { offeneTestWahl, setzeErgebnisOeffentlich, zaehleTestWahl } from "./testWahl";

type Roh = { $client: { prepare(sql: string): { get(...p: unknown[]): unknown; run(...p: unknown[]): unknown } } };

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });

let db: AbstimmenDb;
const roh = () => (db as unknown as Roh).$client;
beforeEach(() => { db = testDb(); });

const EINGABE: WahlEingabe = {
  titel: "Jugendsprecher:in",
  plaetze: 1,
  reihenfolge: "alphabetisch",
  kandidaten: [{ name: "Zoe" }, { name: "Ärne" }, { name: "Ben", zusatz: "Gruppe 2" }],
};

async function offen(besitzer = "sub-a", anzahl = 3): Promise<{ id: string; codes: string[] }> {
  const id = legeWahlAn(db, besitzer, EINGABE);
  const schreibe = await neueCodes(id, anzahl);
  db.transaction((tx) => schreibe(tx));
  roh().prepare("UPDATE wahlen SET status = 'offen', oeffentlicher_schluessel = 'pk' WHERE id = ?").run(id);
  return { id, codes: (await lesbareCodes(db, id)).map((c) => c.code as string) };
}

describe("leseWahlcode", () => {
  it("kanonisiert und verwirft Weißraum jeder Art", () => {
    expect(leseWahlcode(" k7qm 3xrp 9tdf\n")).toBe("K7QM-3XRP-9TDF");
    expect(leseWahlcode("x".repeat(500))).toBeNull();
    expect(leseWahlcode("")).toBeNull();
  });
});

describe("ladeWahl", () => {
  it("Kandidierende in Anzeige-Reihenfolge (alphabetisch, deutsch) und die Wahlart", () => {
    const id = legeWahlAn(db, "sub-a", EINGABE);
    const w = ladeWahl(db, id)!;
    expect(w.kandidaten.map((k) => k.name)).toEqual(["Ärne", "Ben", "Zoe"]);
    expect(w.kandidaten[1].zusatz).toBe("Gruppe 2");
    expect(w.art).toBe("auswahl");
    expect(w.status).toBe("entwurf");
    expect(w.beamerGeheimnis).toHaveLength(24);
    expect(ladeWahl(db, "gibt-es-nicht")).toBeNull();
  });

  it("wie eingegeben", () => {
    const id = legeWahlAn(db, "sub-a", { ...EINGABE, reihenfolge: "eingabe" });
    expect(ladeWahl(db, id)!.kandidaten.map((k) => k.name)).toEqual(["Zoe", "Ärne", "Ben"]);
  });
});

describe("wahlFuerCode", () => {
  it("Status des Codes: frei, benutzt, ungültig; unbekannt → null", async () => {
    const { id, codes } = await offen();
    expect(await wahlFuerCode(db, codes[0].toLowerCase())).toMatchObject({ wahlId: id, codeStatus: "frei", status: "offen", art: "auswahl", oeffentlicherSchluessel: "pk" });
    roh().prepare("UPDATE wahl_codes SET verbraucht = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 1").run(id);
    roh().prepare("UPDATE wahl_codes SET ungueltig = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 2").run(id);
    expect((await wahlFuerCode(db, codes[0]))?.codeStatus).toBe("benutzt");
    expect((await wahlFuerCode(db, codes[1]))?.codeStatus).toBe("ungueltig");
    expect(await wahlFuerCode(db, "AAAA-AAAA-AAAA")).toBeNull();
    expect(await wahlFuerCode(db, "Unsinn")).toBeNull();
  });
});

describe("wahlenFuer", () => {
  it("eigene Wahlen; Admins sehen alle", async () => {
    const a = legeWahlAn(db, "sub-a", EINGABE, 1000);
    const b = legeWahlAn(db, "sub-b", EINGABE, 2000);
    expect(wahlenFuer(db, { sub: "sub-a", name: null, istAdmin: false }).map((w) => w.id)).toEqual([a]);
    expect(wahlenFuer(db, { sub: "sub-x", name: null, istAdmin: true }).map((w) => w.id)).toEqual([b, a]);
  });
});

describe("beteiligung, Urne, Beamer, Ergebnis", () => {
  it("Beteiligung zählt verbrauchte und nicht ungültige Codes", async () => {
    const { id } = await offen("sub-a", 4);
    roh().prepare("UPDATE wahl_codes SET verbraucht = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 1").run(id);
    roh().prepare("UPDATE wahl_codes SET ungueltig = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 2").run(id);
    expect(beteiligung(db, id)).toEqual({ abgegeben: 1, ausgegeben: 3 });
  });

  it("urneFuerAuszaehlung liefert nur id und chiffre der Wahl", async () => {
    const { id } = await offen();
    const andere = (await offen()).id;
    roh().prepare("INSERT INTO wahl_urne (id, wahl_id, chiffre) VALUES ('b', ?, 'x'), ('a', ?, 'y'), ('c', ?, 'z')").run(id, id, andere);
    expect(urneFuerAuszaehlung(db, id)).toEqual([{ id: "a", chiffre: "y" }, { id: "b", chiffre: "x" }]);
  });

  it("Beamer: falsches Geheimnis → null; vor der Auszählung kein Ergebnis", async () => {
    const { id } = await offen();
    const geheimnis = ladeWahl(db, id)!.beamerGeheimnis;
    expect(wahlPerBeamer(db, "x".repeat(24))).toBeNull();
    expect(wahlPerBeamer(db, "kurz")).toBeNull();
    expect(wahlPerBeamer(db, geheimnis)).toMatchObject({ status: "offen", beteiligung: { abgegeben: 0, ausgegeben: 3 }, ergebnis: null });
  });

  it("ergebnisFuer nur bei „ausgezählt“ — ein gespeichertes Ergebnis bei anderem Zustand bleibt verborgen", async () => {
    const { id } = await offen();
    const inhalt = JSON.stringify({ abgegeben: 0, ungueltig: 0, enthaltungen: 0, zeilen: [], gleichstand: false });
    roh().prepare("INSERT INTO wahl_ergebnis (wahl_id, inhalt, ausgezaehlt_am) VALUES (?, ?, 1)").run(id, inhalt);
    expect(ergebnisFuer(db, id)).toBeNull();
    roh().prepare("UPDATE wahlen SET status = 'ausgezaehlt' WHERE id = ?").run(id);
    expect(ergebnisFuer(db, id)).toEqual(JSON.parse(inhalt));
  });

  it("Frist abgelaufen → gilt als geschlossen", async () => {
    const { id } = await offen();
    roh().prepare("UPDATE wahlen SET frist = 1 WHERE id = ?").run(id);
    expect(ladeWahl(db, id)!.status).toBe("geschlossen");
    expect(ladeWahl(db, id)!.gespeicherterStatus).toBe("offen");
  });
});

describe("oeffentlichesErgebnis / ergebnisZeichen", () => {
  it("eigenes Zeichen, nicht das Beamer-Geheimnis; nur ausgezählt und mit Schalter an", async () => {
    const w = await offeneTestWahl(db, "sub-a", 4);
    const zeichen = await ergebnisZeichen(w.id);
    expect(zeichen.startsWith(`${w.id}-`)).toBe(true);
    expect(zeichen).not.toContain(w.beamerGeheimnis);
    expect(await ergebnisZeichen(w.id)).toBe(zeichen);

    setzeErgebnisOeffentlich(db, w.id, true);
    expect(await oeffentlichesErgebnis(db, zeichen)).toBeNull();
    zaehleTestWahl(db, w);
    expect(await oeffentlichesErgebnis(db, zeichen)).toMatchObject({ wahl: { ausgegeben: 4 }, ergebnis: { abgegeben: 3 } });
    expect(await oeffentlichesErgebnis(db, w.beamerGeheimnis)).toBeNull();
    expect(wahlPerBeamer(db, zeichen)).toBeNull();
    setzeErgebnisOeffentlich(db, w.id, false);
    expect(await oeffentlichesErgebnis(db, zeichen)).toBeNull();
  });

  it("ein Zeichen gilt nur für seine Wahl", async () => {
    const a = await offeneTestWahl(db);
    const b = await offeneTestWahl(db);
    for (const w of [a, b]) { zaehleTestWahl(db, w); setzeErgebnisOeffentlich(db, w.id, true); }
    const mac = (await ergebnisZeichen(a.id)).slice(37);
    expect(await oeffentlichesErgebnis(db, `${b.id}-${mac}`)).toBeNull();
  });
});
