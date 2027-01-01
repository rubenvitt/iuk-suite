import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { eintrag, eintragSchritt } from "../_db/schema";
import { ladeEinsatz, ladeGeraet } from "./daten";
import { anlassVermerken, geraetAnlegen, neueId, planSpeichern, pruefungAbschliessen } from "./schreiben";
import { START } from "./startbestand";
import { ladeAmGeraet } from "./telefon";
import { testDb } from "./testDb";

/**
 * IDA-369, IDA-520: Schritte vor der Verwendung und nach der Benutzung. „Wird eingesetzt“ bzw. „Zurück“ macht sie
 * fällig, bis jemand sie abhakt; die Schritte nach Plan bleiben davon unberührt.
 */
const HEUTE = "2026-11-06";
let uhr = Date.UTC(2026, 10, 6, 8);
const k = () => ({ jetzt: (uhr += 60_000), heute: HEUTE, wer: "Helfer A" });

function mitLaptop() {
  const db = testDb();
  const S = { konfig: neueId(), laedt: neueId(), akku: neueId(), tasche: neueId() };
  const basis = { hinweis: "", monate: null, stunden: null, anlass: null };
  planSpeichern(db, START.art.it, {
    name: "IT und Netzwerk", ikone: "computer", stundenPflicht: false, kiste: false, pruefungen: [],
    schritte: [
      { ...basis, id: S.konfig, text: "Konfiguration sichern", monate: 3 },
      { ...basis, id: S.laedt, text: "Startet und lädt", anlass: "einsatz" },
      { ...basis, id: S.akku, text: "Akku laden", anlass: "rueckkehr" },
      { ...basis, id: S.tasche, text: "Tasche vollständig", anlass: "rueckkehr" },
    ],
  }, undefined, k());
  const id = geraetAnlegen(db, {
    vorlage: null, gruppeId: START.gruppe.iuk, artId: START.art.it, name: "Laptop 1", hersteller: "", typ: "", hinweise: "", pruefanleitung: "",
    seriennr: "", hiorgId: "", ortArt: "lager", ort: "Lager", fahrzeugId: null, fach: "", stunden: null,
  }, k());
  const fertig = (art: "wartung" | "einsatz" | "rueckkehr" | undefined, ...ids: string[]) => pruefungAbschliessen(db, id, {
    sendung: neueId(), art, stunden: null, antworten: ids.map((punktId) => ({ punktId, ok: true, text: "" })), ergebnis: "ok", notiz: "",
  }, new Map(), k());
  return { db, id, S, fertig };
}

const stand = (db: ReturnType<typeof testDb>, id: string, art: string) => ladeGeraet(db, id, HEUTE)!.staende.find((f) => f.vorlage.id === art)!;

describe("Schritte vor und nach dem Einsatz (IDA-369)", () => {
  it("„Wird eingesetzt“ macht die Schritte vorher fällig, bis sie abgehakt sind; „Zurück“ die nachher", () => {
    const { db, id, S, fertig } = mitLaptop();
    expect(stand(db, id, "einsatz")).toMatchObject({ stufe: "ok", text: "vor jeder Verwendung" });
    expect(ladeGeraet(db, id, HEUTE)!.imEinsatz).toBe(false);

    anlassVermerken(db, id, "einsatz", k());
    expect(stand(db, id, "einsatz")).toMatchObject({ stufe: "ueberfaellig", text: "eingesetzt am 06.11.2026" });
    expect(stand(db, id, "rueckkehr").stufe).toBe("ok");
    expect(ladeGeraet(db, id, HEUTE)!.imEinsatz).toBe(true);

    // Ohne Auswahl läuft am Gerät die fällige, mit ihren Schritten.
    const am = ladeAmGeraet(db, id, HEUTE)!;
    expect(am.pruefung?.vorlage.id).toBe("einsatz");
    expect(am.checkliste.map((p) => p.text)).toEqual(["Startet und lädt"]);
    fertig(undefined, S.laedt);
    expect(stand(db, id, "einsatz").stufe).toBe("ok");
    expect(db.select().from(eintrag).where(eq(eintrag.typ, "pruefung")).get()!).toMatchObject({ titel: "Vor Verwendung", pruefartId: null });
    expect(db.select({ s: eintragSchritt.checkpunktId }).from(eintragSchritt).all()).toEqual([{ s: S.laedt }]);

    anlassVermerken(db, id, "rueckkehr", k());
    expect(stand(db, id, "rueckkehr")).toMatchObject({ stufe: "ueberfaellig", text: "zurück am 06.11.2026" });
    expect(stand(db, id, "einsatz").stufe).toBe("ok");
    expect(ladeAmGeraet(db, id, HEUTE)!.checkliste.map((p) => p.text)).toEqual(["Akku laden", "Tasche vollständig"]);
  });

  it("nur ein Teil erledigt: der Rest bleibt nach dem Einsatz fällig", () => {
    const { db, id, S, fertig } = mitLaptop();
    anlassVermerken(db, id, "einsatz", k());
    anlassVermerken(db, id, "rueckkehr", k());
    fertig("rueckkehr", S.akku);
    expect(stand(db, id, "rueckkehr")).toMatchObject({ stufe: "ueberfaellig", schritte: [S.tasche] });
  });

  it("vom Einsatztag, aber vor dem Einsatz erledigt: hebt ihn nicht auf", () => {
    const { db, id, S, fertig } = mitLaptop();
    fertig("einsatz", S.laedt);
    anlassVermerken(db, id, "einsatz", k());
    expect(stand(db, id, "einsatz").stufe).toBe("ueberfaellig");
  });

  it("im Einsatz: seit wann und bei wem, bis es zurück ist (Abgleich mit IDA-372)", () => {
    const { db, id } = mitLaptop();
    expect(ladeEinsatz(db, id)).toBeNull();
    const einsatz = k();
    anlassVermerken(db, id, "einsatz", einsatz);
    expect(ladeEinsatz(db, id)).toEqual({ seit: einsatz.jetzt, wer: "Helfer A" });
    anlassVermerken(db, id, "rueckkehr", k());
    expect(ladeEinsatz(db, id)).toBeNull();
  });

  it("doppelt getippt und „Zurück“ ohne Einsatz schreiben nichts", () => {
    const { db, id } = mitLaptop();
    anlassVermerken(db, id, "rueckkehr", k());
    anlassVermerken(db, id, "einsatz", k());
    anlassVermerken(db, id, "einsatz", k());
    expect(db.select({ typ: eintrag.typ }).from(eintrag).where(eq(eintrag.geraetId, id)).all()).toEqual([{ typ: "einsatz" }]);
  });

  it("die gewählte Wartung nimmt nur ihre Schritte", () => {
    const { db, id, S, fertig } = mitLaptop();
    const am = ladeAmGeraet(db, id, HEUTE, "wartung")!;
    expect(am.checkliste.map((p) => p.text)).toEqual(["Konfiguration sichern"]);
    expect(am.punkteJe).toEqual({ wartung: 1, einsatz: 1, rueckkehr: 2 });
    expect(() => fertig("wartung", S.konfig, S.akku)).toThrow(/Wartungsplan hat sich geändert/);
    fertig("wartung", S.konfig);
    expect(db.select().from(eintrag).where(eq(eintrag.typ, "pruefung")).get()!.titel).toBe("Wartung: Vierteljahr");
    expect(stand(db, id, "wartung").faelligAm).toBe("2027-02-06");
  });
});
