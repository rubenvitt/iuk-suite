import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbstimmenDb } from "../_db/client";
import { ergebnisFuer, ladeWahl, lesbareCodes } from "../_lib/wahl/abfragen";
import type { Stimmzettel } from "../_lib/wahl/stimmzettel";
import { erzeugeAuszaehlschluessel, verschluesseleStimmzettel, zettelSchluessel } from "../_lib/wahl/urne/krypto";
import { testDb } from "../_lib/testDb";

const h = vi.hoisted(() => ({
  db: null as unknown as AbstimmenDb,
  ip: "203.0.113.1",
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "abstimmen.localtest.me", "cf-connecting-ip": h.ip, "x-forwarded-for": h.ip }),
}));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("../_db/client", () => ({ getDb: () => h.db }));

import {
  auszaehlen, codesNachlegen, codeUngueltig, ergebnisOeffentlichSetzen, stimmeAbgeben, stimmzettelOeffnen, urneLaden, wahlAnlegen,
  wahlBearbeiten, wahlLoeschen, wahlOeffnen, wahlSchliessen,
} from "./wahl";
import { offeneTestWahl, zaehleTestWahl } from "../_lib/wahl/testWahl";

const LEITUNG = { user: { id: "sub-leitung", name: "Wahl Leitung", email: "l@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremde Person", email: "f@example.org", groups: ["abstimmen-nutzer"] } };

type Roh = { $client: { prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown; run(...p: unknown[]): unknown } } };
const roh = () => (h.db as unknown as Roh).$client;

const vorher = process.env.AUTH_SECRET;
beforeAll(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterAll(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });

let ipZaehler = 0;
beforeEach(() => {
  h.db = testDb();
  h.ip = `203.0.113.${(ipZaehler += 1)}`;
  h.auth.mockResolvedValue(LEITUNG);
});

function daten<T>(r: { ok: true; daten: T } | { ok: false; fehler: string }): T {
  if (!r.ok) throw new Error(r.fehler);
  return r.daten;
}

async function offeneWahl(opt: { kandidaten?: string[]; plaetze?: number; frist?: number | null; codes?: number } = {}) {
  const { id } = daten(await wahlAnlegen({
    titel: "Wahl der Jugendsprecher:in",
    plaetze: opt.plaetze ?? 2,
    reihenfolge: "eingabe",
    kandidaten: (opt.kandidaten ?? ["Anna", "Ben", "Cem"]).map((name) => ({ name })),
    frist: opt.frist ?? null,
  }));
  const schluessel = await erzeugeAuszaehlschluessel();
  daten(await wahlOeffnen(id, schluessel.oeffentlich, opt.codes ?? 5));
  const codes = (await lesbareCodes(h.db, id)).map((c) => c.code as string);
  const wahl = ladeWahl(h.db, id)!;
  return { id, schluessel, codes, wahl };
}

async function chiffre(z: Stimmzettel, oeffentlich: string, wahlId: string) {
  return verschluesseleStimmzettel(z, oeffentlich, wahlId);
}

async function zettelSchluesselFuer(id: string, privat: string) {
  const urne = daten(await urneLaden(id));
  return Promise.all(urne.map(async (u) => ({ urneId: u.id, zettelSchluessel: (await zettelSchluessel(u.chiffre, privat, id)) as string })));
}

function status(id: string): string {
  return (roh().prepare("SELECT status FROM wahlen WHERE id = ?").get(id) as { status: string }).status;
}

function urneZeilen(id: string): number {
  return (roh().prepare("SELECT count(*) AS n FROM wahl_urne WHERE wahl_id = ?").get(id) as { n: number }).n;
}

describe("Rundlauf: anlegen → öffnen → abgeben → schließen → auszählen", () => {
  it("zählt im Server und schreibt das Ergebnis erst bei „ausgezählt“ frei", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    const [anna, ben] = wahl.kandidaten.map((k) => k.id);
    expect(wahl.art).toBe("auswahl");

    for (const [i, z] of ([
      { art: "auswahl", gewaehlt: [anna, ben] },
      { art: "auswahl", gewaehlt: [anna] },
      { art: "auswahl", enthaltung: true },
    ] as Stimmzettel[]).entries()) {
      expect(await stimmeAbgeben(codes[i], await chiffre(z, schluessel.oeffentlich, id))).toEqual({ ok: true, daten: null });
    }
    expect(ergebnisFuer(h.db, id)).toBeNull();
    daten(await wahlSchliessen(id));
    expect(ergebnisFuer(h.db, id)).toBeNull();

    daten(await auszaehlen(id, await zettelSchluesselFuer(id, schluessel.privat)));
    expect(status(id)).toBe("ausgezaehlt");
    const e = ergebnisFuer(h.db, id)!;
    expect(e).toMatchObject({ abgegeben: 3, ungueltig: 0, enthaltungen: 1, gleichstand: false });
    expect(e.zeilen.map((z) => [z.kandidatId, z.stimmen, z.gewaehlt])).toEqual([[anna, 2, true], [ben, 1, true], [wahl.kandidaten[2].id, 0, false]]);
    expect(urneZeilen(id)).toBe(0);
    const zettel = roh().prepare("SELECT inhalt FROM wahl_stimmzettel WHERE wahl_id = ?").all(id) as { inhalt: string }[];
    expect(zettel).toHaveLength(3);
  });

  it("ein für die Wahl ungültiger Zettel zählt als ungültig, statt die Auszählung zu blockieren", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    const anna = wahl.kandidaten[0].id;
    await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", gewaehlt: [anna] }, schluessel.oeffentlich, id));
    await stimmeAbgeben(codes[1], await chiffre({ art: "auswahl", gewaehlt: ["gibt-es-nicht"] }, schluessel.oeffentlich, id));
    daten(await wahlSchliessen(id));
    daten(await auszaehlen(id, await zettelSchluesselFuer(id, schluessel.privat)));
    expect(ergebnisFuer(h.db, id)).toMatchObject({ abgegeben: 2, ungueltig: 1 });
    expect(roh().prepare("SELECT count(*) AS n FROM wahl_stimmzettel WHERE wahl_id = ?").get(id)).toEqual({ n: 1 });
  });

  it("eine leere Urne lässt sich auszählen", async () => {
    const { id, schluessel } = await offeneWahl();
    daten(await wahlSchliessen(id));
    daten(await auszaehlen(id, await zettelSchluesselFuer(id, schluessel.privat)));
    expect(ergebnisFuer(h.db, id)).toMatchObject({ abgegeben: 0, ungueltig: 0 });
  });
});

describe("stimmeAbgeben", () => {
  it("derselbe Code zweimal gleichzeitig → genau eine Stimme in der Urne", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    const z: Stimmzettel = { art: "auswahl", gewaehlt: [wahl.kandidaten[0].id] };
    const [a, b] = await Promise.all([chiffre(z, schluessel.oeffentlich, id), chiffre(z, schluessel.oeffentlich, id)]);
    const ergebnisse = await Promise.all([stimmeAbgeben(codes[0], a), stimmeAbgeben(codes[0], b)]);
    expect(ergebnisse.filter((r) => r.ok)).toHaveLength(1);
    expect(ergebnisse.filter((r) => !r.ok)).toEqual([{ ok: false, fehler: "Dieser Code wurde schon benutzt." }]);
    expect(urneZeilen(id)).toBe(1);
  });

  it("erkennt den Code abgetippt: klein, mit Leerzeichen, Tab und geschütztem Leerzeichen", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    const getippt = `  ${codes[0].toLowerCase().replace(/-/g, " ")}\t\n`;
    const r = await stimmeAbgeben(getippt, await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, wahl.id));
    expect(r.ok).toBe(true);
    expect(urneZeilen(id)).toBe(1);
  });

  it("Frist abgelaufen, während der Stimmzettel offen war → „Die Wahl ist beendet.“, Ergebnis bleibt verborgen", async () => {
    const { id, schluessel, codes } = await offeneWahl({ frist: Date.now() + 60_000 });
    const c = await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id);
    roh().prepare("UPDATE wahlen SET frist = ? WHERE id = ?").run(Date.now() - 1, id);
    expect(await stimmeAbgeben(codes[0], c)).toEqual({ ok: false, fehler: "Die Wahl ist beendet." });
    expect(urneZeilen(id)).toBe(0);
    expect(ergebnisFuer(h.db, id)).toBeNull();
    // Die Abgabe schreibt den Zustand nicht fest; erst die Verwaltung.
    expect(status(id)).toBe("offen");
    expect(ladeWahl(h.db, id)!.status).toBe("geschlossen");
  });

  it("geschlossene Wahl → beendet; unbekannter Code → unbekannt; beschädigte Chiffre → abgelehnt", async () => {
    const { id, schluessel, codes } = await offeneWahl();
    const c = await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id);
    expect(await stimmeAbgeben("AAAA-AAAA-AAAA", c)).toEqual({ ok: false, fehler: "Diesen Code kennen wir nicht." });
    expect(await stimmeAbgeben("Unsinn", c)).toEqual({ ok: false, fehler: "Diesen Code kennen wir nicht." });
    expect((await stimmeAbgeben(codes[0], "v1.kaputt")).ok).toBe(false);
    expect(urneZeilen(id)).toBe(0);
    daten(await wahlSchliessen(id));
    expect(await stimmeAbgeben(codes[0], c)).toEqual({ ok: false, fehler: "Die Wahl ist beendet." });
  });

  it("ungültig gemachter Code wird abgelehnt", async () => {
    const { id, schluessel, codes } = await offeneWahl();
    daten(await codeUngueltig(id, 1));
    const r = await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id));
    expect(r.ok).toBe(false);
    expect(urneZeilen(id)).toBe(0);
  });

  it("sperrt nach 10 falschen Codes je IP", async () => {
    const { id, schluessel, codes } = await offeneWahl();
    const c = await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id);
    for (let i = 0; i < 10; i++) await stimmeAbgeben("AAAA-AAAA-AAAA", c);
    expect(await stimmeAbgeben(codes[0], c)).toEqual({ ok: false, fehler: "Zu viele Versuche. Bitte warte ein paar Minuten." });
    expect(urneZeilen(id)).toBe(0);
  });

  it("das Audit der Abgabe ist anonym: kein Akteur, kein Bezug, nur der Tag der Wahlerstellung", async () => {
    const { id, schluessel, codes } = await offeneWahl();
    const c = await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id);
    const bis = (roh().prepare("SELECT max(rowid) AS r FROM audit_outbox").get() as { r: number }).r;
    daten(await stimmeAbgeben(codes[0], c));
    const zeilen = roh().prepare("SELECT * FROM audit_outbox WHERE rowid > ?").all(bis) as Record<string, unknown>[];
    expect(zeilen.map((z) => z.object_type).sort()).toEqual(["wahl_codes", "wahl_urne"]);
    const erstellt = (roh().prepare("SELECT erstellt FROM wahlen WHERE id = ?").get(id) as { erstellt: number }).erstellt;
    for (const z of zeilen) {
      expect(JSON.parse(z.actor as string)).toEqual({ kind: "anonymous" });
      expect(z.object_ref).toBeNull();
      expect(z.correlation_id).toBeNull();
      expect(z.occurred_at).toBe(Math.floor(erstellt / 86_400_000) * 86_400_000);
    }
    expect(JSON.stringify(zeilen)).not.toMatch(/sub-leitung|Leitung|203\.0\.113/);
  });
});

describe("auszaehlen lehnt ab und lässt alles stehen", () => {
  it("Zettelschlüssel aus einem fremden privaten Schlüssel → „passt nicht“, Status bleibt geschlossen", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    for (const code of codes.slice(0, 2)) {
      await stimmeAbgeben(code, await chiffre({ art: "auswahl", gewaehlt: [wahl.kandidaten[0].id] }, schluessel.oeffentlich, id));
    }
    daten(await wahlSchliessen(id));
    const fremd = await erzeugeAuszaehlschluessel();
    expect(await auszaehlen(id, await zettelSchluesselFuer(id, fremd.privat))).toEqual({ ok: false, fehler: "Dieser Schlüssel passt nicht zu dieser Wahl." });
    expect(status(id)).toBe("geschlossen");
    expect(urneZeilen(id)).toBe(2);
    expect(ergebnisFuer(h.db, id)).toBeNull();
  });

  it("ein fehlender oder doppelter Zettel → Fehler", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    for (const code of codes.slice(0, 2)) {
      await stimmeAbgeben(code, await chiffre({ art: "auswahl", gewaehlt: [wahl.kandidaten[0].id] }, schluessel.oeffentlich, id));
    }
    daten(await wahlSchliessen(id));
    const alle = await zettelSchluesselFuer(id, schluessel.privat);
    expect((await auszaehlen(id, alle.slice(1))).ok).toBe(false);
    expect((await auszaehlen(id, [alle[0], alle[0]])).ok).toBe(false);
    expect(status(id)).toBe("geschlossen");
    expect(urneZeilen(id)).toBe(2);
  });

  it("vor dem Schließen nicht", async () => {
    const { id } = await offeneWahl();
    expect((await auszaehlen(id, [])).ok).toBe(false);
    expect((await urneLaden(id)).ok).toBe(false);
  });
});

describe("Verwaltung", () => {
  it("fremde Person ohne Admin-Recht → Forbidden", async () => {
    const { id } = await offeneWahl();
    h.auth.mockResolvedValue(FREMD);
    await expect(wahlSchliessen(id)).rejects.toThrow("Forbidden");
    await expect(urneLaden(id)).rejects.toThrow("Forbidden");
    await expect(codesNachlegen(id, 1)).rejects.toThrow("Forbidden");
    expect(status(id)).toBe("offen");
  });

  it("ohne Sitzung → Forbidden", async () => {
    h.auth.mockResolvedValue(null);
    await expect(wahlAnlegen({ titel: "x", plaetze: 1, reihenfolge: "eingabe", kandidaten: [] })).rejects.toThrow("Forbidden");
  });

  it("lesbareCodes: verbrauchte und ungültige ohne Klartext", async () => {
    const { id, schluessel, codes } = await offeneWahl({ codes: 3 });
    await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id));
    daten(await codeUngueltig(id, 2));
    expect(await codeUngueltig(id, 1)).toEqual({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    const liste = await lesbareCodes(h.db, id);
    expect(liste.map((c) => [c.nummer, c.code, c.verbraucht, c.ungueltig])).toEqual([
      [1, null, true, false],
      [2, null, false, true],
      [3, codes[2], false, false],
    ]);
    expect(roh().prepare("SELECT count(*) AS n FROM wahl_codes WHERE lesbar IS NOT NULL").get()).toEqual({ n: 1 });
  });

  it("AUTH_SECRET rotiert: lesbareCodes wirft nicht, freie Codes sind `unlesbar`, die Wahl lässt sich schließen", async () => {
    const { id, schluessel, codes } = await offeneWahl({ codes: 3 });
    await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id));
    const alt = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "ein-ganz-anderes-geheimnis";
    try {
      const liste = await lesbareCodes(h.db, id);
      expect(liste.map((c) => [c.nummer, c.code, c.unlesbar])).toEqual([
        [1, null, false],
        [2, null, true],
        [3, null, true],
      ]);
      daten(await wahlSchliessen(id));
      expect(status(id)).toBe("geschlossen");
    } finally {
      process.env.AUTH_SECRET = alt;
    }
  });

  it("codesNachlegen nummeriert weiter", async () => {
    const { id } = await offeneWahl({ codes: 2 });
    daten(await codesNachlegen(id, 3));
    expect((await lesbareCodes(h.db, id)).map((c) => c.nummer)).toEqual([1, 2, 3, 4, 5]);
  });

  it("wahlOeffnen: nur Entwurf, mindestens eine Person, 1..500 Codes, gültiger Schlüssel", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const leer = daten(await wahlAnlegen({ titel: "Leer", plaetze: 1, reihenfolge: "eingabe", kandidaten: [] })).id;
    expect((await wahlOeffnen(leer, s.oeffentlich, 5)).ok).toBe(false);
    const id = daten(await wahlAnlegen({ titel: "Eine", plaetze: 1, reihenfolge: "eingabe", kandidaten: [{ name: "Anna" }] })).id;
    expect((await wahlOeffnen(id, s.oeffentlich, 0)).ok).toBe(false);
    expect((await wahlOeffnen(id, s.oeffentlich, 501)).ok).toBe(false);
    expect((await wahlOeffnen(id, s.privat, 5)).ok).toBe(false);
    expect((await wahlOeffnen(id, s.oeffentlich, 5)).ok).toBe(true);
    expect((await wahlOeffnen(id, s.oeffentlich, 5)).ok).toBe(false);
    expect(roh().prepare("SELECT count(*) AS n FROM wahl_codes").get()).toEqual({ n: 5 });
  });

  it("wahlBearbeiten nur im Entwurf; ersetzt die Kandidierenden", async () => {
    const id = daten(await wahlAnlegen({ titel: "A", plaetze: 1, reihenfolge: "eingabe", kandidaten: [{ name: "Anna" }] })).id;
    daten(await wahlBearbeiten(id, { titel: "B", plaetze: 1, reihenfolge: "alphabetisch", kandidaten: [{ name: "Zoe" }, { name: "Ben", zusatz: "Gruppe 2" }] }));
    const w = ladeWahl(h.db, id)!;
    expect(w.titel).toBe("B");
    expect(w.kandidaten.map((k) => [k.name, k.zusatz])).toEqual([["Ben", "Gruppe 2"], ["Zoe", null]]);
    daten(await wahlOeffnen(id, (await erzeugeAuszaehlschluessel()).oeffentlich, 1));
    expect((await wahlBearbeiten(id, { titel: "C", plaetze: 1, reihenfolge: "eingabe", kandidaten: [{ name: "X" }] })).ok).toBe(false);
  });

  it("Grenzen: höchstens 20 Kandidierende, mindestens ein Platz, Stimmzettel muss in die Urne passen", async () => {
    const namen = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Person ${i + 1}` }));
    expect((await wahlAnlegen({ titel: "x", plaetze: 1, reihenfolge: "eingabe", kandidaten: namen(21) })).ok).toBe(false);
    expect((await wahlAnlegen({ titel: "x", plaetze: 0, reihenfolge: "eingabe", kandidaten: namen(2) })).ok).toBe(false);
    expect((await wahlAnlegen({ titel: "x", plaetze: 3, reihenfolge: "eingabe", kandidaten: namen(20) })).ok).toBe(true);
    // 20 Personen einzeln (je Ja/Nein/Enthaltung) passen dank kurzer Kandidaten-IDs in die 1024 Byte der Urne.
    expect((await wahlAnlegen({ titel: "x", plaetze: 20, reihenfolge: "eingabe", kandidaten: namen(20) })).ok).toBe(true);
  });
});

describe("ergebnisOeffentlichSetzen", () => {
  it("erst nach der Auszählung; an und wieder aus", async () => {
    const w = await offeneTestWahl(h.db);
    expect(await ergebnisOeffentlichSetzen(w.id, true)).toEqual({ ok: false, fehler: "Das Ergebnis lässt sich erst nach der Auszählung teilen." });
    expect(ladeWahl(h.db, w.id)!.ergebnisOeffentlich).toBe(false);
    zaehleTestWahl(h.db, w);
    expect(await ergebnisOeffentlichSetzen(w.id, true)).toEqual({ ok: true, daten: null });
    expect(ladeWahl(h.db, w.id)!.ergebnisOeffentlich).toBe(true);
    expect(await ergebnisOeffentlichSetzen(w.id, false)).toEqual({ ok: true, daten: null });
    expect(ladeWahl(h.db, w.id)!.ergebnisOeffentlich).toBe(false);
  });

  it("fremde Person → Forbidden, nichts ändert sich; unbekannte Wahl → Fehler", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    h.auth.mockResolvedValue(FREMD);
    await expect(ergebnisOeffentlichSetzen(w.id, true)).rejects.toThrow("Forbidden");
    expect(ladeWahl(h.db, w.id)!.ergebnisOeffentlich).toBe(false);
    h.auth.mockResolvedValue(LEITUNG);
    expect(await ergebnisOeffentlichSetzen("gibt-es-nicht", true)).toEqual({ ok: false, fehler: "Diese Wahl gibt es nicht." });
  });
});

describe("wahlLoeschen", () => {
  const ADMIN = { user: { id: "sub-admin", name: "Admin", email: "a@example.org", groups: ["abstimmen-admin"] } };
  const NICHT_JETZT = "Eine Wahl lässt sich nur als Entwurf oder nach der Auszählung löschen.";

  it("Entwurf: gelöscht; die Zeile „gelöscht“ im Audit-Ausgang überlebt und nennt nur die handelnde Person", async () => {
    const { id } = daten(await wahlAnlegen({ titel: "Testentwurf", plaetze: 1, reihenfolge: "eingabe", kandidaten: [{ name: "Anna" }] }));
    expect(await wahlLoeschen(id)).toEqual({ ok: true, daten: null });
    expect(ladeWahl(h.db, id)).toBeNull();
    const zeile = roh().prepare("SELECT * FROM audit_outbox WHERE action = 'delete' AND object_type = 'wahlen'").get() as Record<string, unknown>;
    expect(zeile).toBeDefined();
    expect(JSON.parse(zeile.actor as string)).toEqual({ kind: "user", id: "sub-leitung", name: "Wahl Leitung" });
  });

  it("ausgezählt: alles weg, auch das Ergebnis; Audit von Codes und Zetteln bleibt anonym; der alte Code ist unbekannt", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", gewaehlt: [wahl.kandidaten[0].id] }, schluessel.oeffentlich, id));
    daten(await wahlSchliessen(id));
    daten(await auszaehlen(id, await zettelSchluesselFuer(id, schluessel.privat)));
    const bis = (roh().prepare("SELECT max(rowid) AS r FROM audit_outbox").get() as { r: number }).r;

    expect(await wahlLoeschen(id)).toEqual({ ok: true, daten: null });

    for (const t of ["wahl_codes", "wahl_urne", "wahl_stimmzettel", "wahl_ergebnis", "wahl_kandidaten"]) {
      expect(roh().prepare(`SELECT count(*) AS n FROM ${t} WHERE wahl_id = ?`).get(id)).toEqual({ n: 0 });
    }
    expect(ergebnisFuer(h.db, id)).toBeNull();
    const anonym = roh().prepare("SELECT * FROM audit_outbox WHERE rowid > ? AND object_type IN ('wahl_codes','wahl_urne','wahl_stimmzettel')").all(bis) as Record<string, unknown>[];
    expect(anonym.length).toBeGreaterThan(0);
    for (const z of anonym) {
      expect(JSON.parse(z.actor as string)).toEqual({ kind: "anonymous" });
      expect(z.object_ref).toBeNull();
    }
    expect(await stimmeAbgeben(codes[1], await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id)))
      .toEqual({ ok: false, fehler: "Diesen Code kennen wir nicht." });
  });

  it("solange die Wahl offen oder geschlossen und nicht ausgezählt ist: abgelehnt, nichts gelöscht", async () => {
    const { id } = await offeneWahl();
    expect(await wahlLoeschen(id)).toEqual({ ok: false, fehler: NICHT_JETZT });
    daten(await wahlSchliessen(id));
    expect(await wahlLoeschen(id)).toEqual({ ok: false, fehler: NICHT_JETZT });
    expect(status(id)).toBe("geschlossen");
    expect(roh().prepare("SELECT count(*) AS n FROM wahl_codes WHERE wahl_id = ?").get(id)).toEqual({ n: 5 });
  });

  it("fremde Person → Forbidden, nichts gelöscht; Modul-Admin darf; unbekannte Wahl → Fehler", async () => {
    const w = await offeneTestWahl(h.db);
    zaehleTestWahl(h.db, w);
    h.auth.mockResolvedValue(FREMD);
    await expect(wahlLoeschen(w.id)).rejects.toThrow("Forbidden");
    expect(ladeWahl(h.db, w.id)).not.toBeNull();
    h.auth.mockResolvedValue(ADMIN);
    expect(await wahlLoeschen(w.id)).toEqual({ ok: true, daten: null });
    expect(await wahlLoeschen("gibt-es-nicht")).toEqual({ ok: false, fehler: "Diese Wahl gibt es nicht." });
  });
});

describe("stimmzettelOeffnen: der Code kommt nur im Rumpf, die Action sagt, ob es einen Stimmzettel gibt", () => {
  it("offene Wahl, freier Code: Titel, Namen in Anzeige-Reihenfolge, Schlüssel und der Code in der einen Schreibweise", async () => {
    const { id, schluessel, codes, wahl } = await offeneWahl();
    const getippt = ` ${codes[0].toLowerCase().replace(/-/g, " ")} `;
    expect(daten(await stimmzettelOeffnen(getippt))).toEqual({
      code: codes[0],
      wahlId: id,
      titel: "Wahl der Jugendsprecher:in",
      beschreibung: "",
      art: wahl.art,
      plaetze: 2,
      kandidaten: wahl.kandidaten,
      oeffentlicherSchluessel: schluessel.oeffentlich,
    });
  });

  it("unbekannter oder formloser Code: dieselbe ruhige Meldung, keine Wahl verraten", async () => {
    await offeneWahl();
    for (const code of ["AAAA-AAAA-AAAA", "Unsinn", "%E0%A4%A", "", 42 as unknown as string]) {
      expect(await stimmzettelOeffnen(code), String(code)).toEqual({ ok: false, fehler: "Diesen Code kennen wir nicht." });
    }
  });

  it("benutzt, ungültig, noch nicht offen, beendet — je mit dem Satz der Abgabe", async () => {
    const { id, schluessel, codes } = await offeneWahl();
    daten(await stimmeAbgeben(codes[0], await chiffre({ art: "auswahl", enthaltung: true }, schluessel.oeffentlich, id)));
    daten(await codeUngueltig(id, 2));
    expect(await stimmzettelOeffnen(codes[0])).toEqual({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    expect(await stimmzettelOeffnen(codes[1])).toEqual({ ok: false, fehler: "Dieser Code ist nicht mehr gültig." });

    roh().prepare("UPDATE wahlen SET status = 'entwurf' WHERE id = ?").run(id);
    expect(await stimmzettelOeffnen(codes[2])).toEqual({ ok: false, fehler: "Die Wahl hat noch nicht begonnen." });

    roh().prepare("UPDATE wahlen SET status = 'offen' WHERE id = ?").run(id);
    daten(await wahlSchliessen(id));
    expect(await stimmzettelOeffnen(codes[2])).toEqual({ ok: false, fehler: "Die Wahl ist beendet." });
  });

  it("abgelaufene Frist zählt als beendet, auch wenn die Datenbank noch „offen“ trägt", async () => {
    const { id, codes } = await offeneWahl();
    roh().prepare("UPDATE wahlen SET frist = ? WHERE id = ?").run(Date.now() - 1000, id);
    expect(await stimmzettelOeffnen(codes[0])).toEqual({ ok: false, fehler: "Die Wahl ist beendet." });
    expect(status(id)).toBe("offen");
  });

  it("liest nur: kein verbrauchter Code, keine Urnenzeile, keine Audit-Zeile", async () => {
    const { id, codes } = await offeneWahl();
    const bis = (roh().prepare("SELECT max(rowid) AS r FROM audit_outbox").get() as { r: number }).r;
    daten(await stimmzettelOeffnen(codes[0]));
    daten(await stimmzettelOeffnen(codes[0]));
    expect(urneZeilen(id)).toBe(0);
    expect((await lesbareCodes(h.db, id))[0]).toMatchObject({ verbraucht: false });
    expect(roh().prepare("SELECT count(*) AS n FROM audit_outbox WHERE rowid > ?").get(bis)).toEqual({ n: 0 });
  });
});
