import { describe, expect, it } from "vitest";
import { bereiche } from "../_db/schema";
import { aufrufStatistik, FREIGABE_TOKEN_MUSTER, freigabeHash } from "./freigabe";
import { ADMIN, IUK, GRUPPE } from "./testAkteure";
import { testDb } from "./testDb";
import {
  bereichAnlegen, bereichVerwalten, dateiLesen, freigabeAufrufZaehlen, freigabeAusschalten, freigabeEinschalten, freigabeNeuErzeugen,
  freigabeOeffnen, seiteAnlegen, seiteLesen, seitenLesen, suchen,
} from "./vorgaenge";

const TAG = 86_400_000;
const T0 = Date.UTC(2026, 11, 28, 12);

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesen: [GRUPPE.iuk], schreiben: [GRUPPE.iuk] });
  const drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  return { db, funk, drohnen };
}

describe("Freigabelink", () => {
  it("ausgeschaltet öffnet nichts; eingeschaltet öffnet genau den Bereich, nur lesend", () => {
    const { db, funk, drohnen } = aufbau();
    expect(bereichVerwalten(db, ADMIN, funk.id).freigabe).toMatchObject({ an: false, token: null });
    const v = freigabeEinschalten(db, ADMIN, funk.id, null, T0);
    const token = v.freigabe.token!;
    expect(token).toMatch(FREIGABE_TOKEN_MUSTER);
    expect(v.freigabeAktiv).toBe(true);

    const offen = freigabeOeffnen(db, token, T0)!;
    expect(offen.bereich).toMatchObject({ id: funk.id, darfSchreiben: false });
    const seite = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Neu nach dem Freigeben" });
    expect(seitenLesen(db, offen.akteur, funk.id).map((s) => s.id)).toEqual([seite.id]);
    expect(() => seitenLesen(db, offen.akteur, drohnen.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seiteAnlegen(db, offen.akteur, { bereichId: funk.id, titel: "X" })).toThrow(expect.objectContaining({ code: "verboten" }));
  });

  it("falsch geformt, unbekannt, abgeschaltet → null; wieder an = derselbe Link", () => {
    const { db, funk } = aufbau();
    const token = freigabeEinschalten(db, ADMIN, funk.id, null, T0).freigabe.token!;
    expect(freigabeOeffnen(db, "kurz", T0)).toBeNull();
    expect(freigabeOeffnen(db, "A".repeat(24), T0)).toBeNull();
    expect(freigabeOeffnen(db, `${token}x`, T0)).toBeNull();
    freigabeAusschalten(db, ADMIN, funk.id, T0);
    expect(freigabeOeffnen(db, token, T0)).toBeNull();
    expect(freigabeEinschalten(db, ADMIN, funk.id, null, T0).freigabe.token).toBe(token);
    expect(freigabeOeffnen(db, token, T0)).not.toBeNull();
  });

  it("30 und 90 Tage laufen ab Einschalten ab; unbegrenzt nie", () => {
    const { db, funk } = aufbau();
    const v = freigabeEinschalten(db, ADMIN, funk.id, 30, T0);
    expect(v.freigabe).toMatchObject({ gueltigTage: 30, ablaufAm: T0 + 30 * TAG, abgelaufen: false });
    const token = v.freigabe.token!;
    expect(freigabeOeffnen(db, token, T0 + 30 * TAG - 1)).not.toBeNull();
    expect(freigabeOeffnen(db, token, T0 + 30 * TAG)).toBeNull();
    expect(bereichVerwalten(db, ADMIN, funk.id, T0 + 31 * TAG).freigabe).toMatchObject({ abgelaufen: true });
    expect(bereichVerwalten(db, ADMIN, funk.id, T0 + 31 * TAG).freigabeAktiv).toBe(false);
    freigabeEinschalten(db, ADMIN, funk.id, 90, T0 + 31 * TAG);
    expect(freigabeOeffnen(db, token, T0 + 120 * TAG)).not.toBeNull();
    expect(freigabeOeffnen(db, token, T0 + 121 * TAG)).toBeNull();
    freigabeEinschalten(db, ADMIN, funk.id, null, T0);
    expect(freigabeOeffnen(db, token, T0 + 10_000 * TAG)).not.toBeNull();
    expect(() => freigabeEinschalten(db, ADMIN, funk.id, 7, T0)).toThrow(expect.objectContaining({ code: "ungueltig" }));
  });

  it("neu erzeugen macht den alten Link sofort ungültig und behält die Gültigkeit", () => {
    const { db, funk } = aufbau();
    const alt = freigabeEinschalten(db, ADMIN, funk.id, 90, T0).freigabe.token!;
    const neu = freigabeNeuErzeugen(db, ADMIN, funk.id, undefined, T0 + TAG);
    expect(neu.freigabe.token).not.toBe(alt);
    expect(neu.freigabe).toMatchObject({ gueltigTage: 90, ablaufAm: T0 + 91 * TAG });
    expect(freigabeOeffnen(db, alt, T0 + TAG)).toBeNull();
    expect(freigabeOeffnen(db, neu.freigabe.token!, T0 + TAG)).not.toBeNull();
  });

  it("gesucht wird über den Hash, der Token steht nur für die Anzeige am Bereich", () => {
    const { db, funk } = aufbau();
    const token = freigabeEinschalten(db, ADMIN, funk.id, null, T0).freigabe.token!;
    const zeile = db.select().from(bereiche).all().find((b) => b.id === funk.id)!;
    expect(zeile.freigabeHash).toBe(freigabeHash(token));
  });

  it("zählt Aufrufe je Tag ohne Personenbezug: letzte 30 Tage und letzter Aufruf", () => {
    const { db, funk } = aufbau();
    const token = freigabeEinschalten(db, ADMIN, funk.id, null, T0).freigabe.token!;
    const { akteur } = freigabeOeffnen(db, token, T0)!;
    freigabeAufrufZaehlen(db, akteur, T0 - 40 * TAG);
    freigabeAufrufZaehlen(db, akteur, T0 - 29 * TAG);
    freigabeAufrufZaehlen(db, akteur, T0 - 60_000);
    freigabeAufrufZaehlen(db, akteur, T0);
    expect(aufrufStatistik(db, funk.id, T0)).toEqual({ aufrufe30Tage: 3, letzterAufruf: T0 });
    expect(bereichVerwalten(db, ADMIN, funk.id, T0).freigabe).toMatchObject({ aufrufe30Tage: 3, letzterAufruf: T0 });
    freigabeAufrufZaehlen(db, IUK, T0); // eine Person zählt nicht
    expect(aufrufStatistik(db, funk.id, T0).aufrufe30Tage).toBe(3);
  });

  it("Suche und Dateien über den Link bleiben im Bereich", () => {
    const { db, funk, drohnen } = aufbau();
    seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Akku Funkgerät" });
    seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "Akku Drohne" });
    const { akteur } = freigabeOeffnen(db, freigabeEinschalten(db, ADMIN, funk.id, null).freigabe.token!)!;
    expect(suchen(db, akteur, "akku").map((t) => t.titel)).toEqual(["Akku Funkgerät"]);
    expect(suchen(db, akteur, "akku", { bereichId: drohnen.id })).toEqual([]);
    expect(() => dateiLesen(db, akteur, crypto.randomUUID())).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seiteLesen(db, akteur, crypto.randomUUID())).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });
});
