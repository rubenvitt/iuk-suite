import { describe, expect, it } from "vitest";
import { apiSchluessel } from "../_db/schema";
import { ADMIN, IUK, GRUPPE } from "./testAkteure";
import { bearerAus, schluesselHash, schluesselPruefen } from "./schluessel";
import { testDb } from "./testDb";
import { bereichAnlegen, schluesselAnlegen, schluesselListe, schluesselWiderrufen, seiteAendern, seiteAnlegen, seitenLesen } from "./vorgaenge";

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  const drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav] });
  return { db, funk, drohnen };
}

describe("API-Schlüssel", () => {
  it("Klartext nur beim Anlegen, gespeichert als SHA-256 mit Anfang `wk_` plus vier", () => {
    const { db, funk } = aufbau();
    const { schluessel, klartext } = schluesselAnlegen(db, ADMIN, { name: "Lagemonitor", recht: "lesen", bereichIds: [funk.id] });
    expect(klartext).toMatch(/^wk_[A-Za-z0-9_-]{43}$/);
    expect(schluessel.anfang).toBe(klartext.slice(0, 7));
    const zeile = db.select().from(apiSchluessel).get()!;
    expect(zeile.hash).toBe(schluesselHash(klartext));
    expect(JSON.stringify(zeile)).not.toContain(klartext);
    expect(JSON.stringify(schluesselListe(db, ADMIN))).not.toContain(klartext.slice(7));
  });

  it("prüfen: aus dem Bearer-Kopf, mit Recht und Bereichen; falsch oder fremd → null", () => {
    const { db, funk } = aufbau();
    const { klartext } = schluesselAnlegen(db, ADMIN, { name: "Plan", recht: "schreiben", bereichIds: [funk.id] });
    expect(bearerAus(`Bearer ${klartext}`)).toBe(klartext);
    expect(bearerAus(`bearer ${klartext}`)).toBeNull();
    expect(bearerAus(`Bearer ${klartext} `)).toBeNull();
    expect(schluesselPruefen(db, klartext, 1000)).toEqual({ art: "schluessel", id: expect.any(String), name: "Plan", recht: "schreiben", bereichIds: [funk.id] });
    expect(schluesselPruefen(db, `${klartext.slice(0, -1)}${klartext.endsWith("A") ? "E" : "A"}`, 1000)).toBeNull();
    expect(schluesselPruefen(db, "wk_kurz", 1000)).toBeNull();
    expect(schluesselPruefen(db, null, 1000)).toBeNull();
  });

  it("vermerkt „zuletzt benutzt“ höchstens einmal je Minute", () => {
    const { db, funk } = aufbau();
    const { klartext } = schluesselAnlegen(db, ADMIN, { name: "Plan", recht: "lesen", bereichIds: [funk.id] });
    schluesselPruefen(db, klartext, 100_000);
    schluesselPruefen(db, klartext, 130_000);
    expect(schluesselListe(db, ADMIN)[0].zuletztAm).toBe(100_000);
    schluesselPruefen(db, klartext, 160_000);
    expect(schluesselListe(db, ADMIN)[0].zuletztAm).toBe(160_000);
  });

  it("widerrufen wirkt sofort und endgültig", () => {
    const { db, funk } = aufbau();
    const { schluessel, klartext } = schluesselAnlegen(db, ADMIN, { name: "Plan", recht: "lesen", bereichIds: [funk.id] });
    schluesselWiderrufen(db, ADMIN, schluessel.id);
    expect(schluesselPruefen(db, klartext, 1)).toBeNull();
    expect(schluesselListe(db, ADMIN)[0].widerrufenAm).not.toBeNull();
    expect(() => schluesselWiderrufen(db, ADMIN, schluessel.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("wirkt nur in seinen Bereichen und schreibt nur mit Recht `schreiben`", () => {
    const { db, funk, drohnen } = aufbau();
    const lesend = schluesselPruefen(db, schluesselAnlegen(db, ADMIN, { name: "L", recht: "lesen", bereichIds: [funk.id] }).klartext, 1)!;
    const seite = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    expect(seitenLesen(db, lesend, funk.id)).toHaveLength(1);
    expect(() => seitenLesen(db, lesend, drohnen.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seiteAendern(db, lesend, seite.id, { revision: 1, inhalt: "x" })).toThrow(expect.objectContaining({ code: "verboten" }));
  });

  it("anlegen verlangt Name und mindestens einen vorhandenen Bereich", () => {
    const { db } = aufbau();
    expect(() => schluesselAnlegen(db, ADMIN, { name: "X", recht: "lesen", bereichIds: [] })).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(() => schluesselAnlegen(db, ADMIN, { name: "X", recht: "lesen", bereichIds: [crypto.randomUUID()] })).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(() => schluesselAnlegen(db, ADMIN, { name: "X", recht: "alles", bereichIds: [] })).toThrow(expect.objectContaining({ code: "ungueltig" }));
  });
});
