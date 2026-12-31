import { describe, expect, it } from "vitest";
import { stammfahrzeug, technikcheck } from "../../_db/schema";
import { ladeAkte } from "../akte/daten";
import { loescheFahrzeug, NichtGefunden, setzeAktiv, speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { testDb, type TestDb } from "../testDb";
import {
  bearbeiteMeldung, ladeCheck, ladeMeldung, listeChecks, listeMeldungen, MeldungNichtGefunden, offeneMeldungen, setzeEinsatz, setzeWerkstatt,
  speichereMeldungen, TechnikFehler, type MeldungSendung,
} from "./daten";
import { einsatzAnzeige, type NeueMeldung, type PunktErgebnis } from "./typen";

const HEUTE = "2026-12-29";
const JETZT = new Date("2026-12-29T09:00:00Z");

function fahrzeug(db: TestDb, funkkenner = "11-83-1") {
  return speichereFahrzeug(db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz Uelzen ${funkkenner}`, funkkenner, kennzeichen: "", standort: "Uelzen", bemerkung: "", aktiv: true,
  }));
}

const mangel = (teil: Partial<NeueMeldung> = {}): NeueMeldung => ({
  position: 0, kategorie: "licht", punkt: "bremslicht", beschreibung: "Bremslicht links defekt\nGlühbirne?", schadensstelle: "hinten links",
  einschaetzung: "einsatzbereit", fotos: 0, ...teil,
});
const sendung = (stammId: string, teil: Partial<MeldungSendung> = {}): MeldungSendung => ({
  stammId, vorgangId: "vorgang-1", herkunft: "technikcheck", name: "Alex Beispiel", meldungen: [mangel()], ...teil,
});
const einsatz = (db: TestDb, id: string) => ladeAkte(db, id)!.fahrzeug.einsatz;
const wechsel = (db: TestDb) => db.$client.prepare("SELECT von, nach, text, name, meldung_id IS NOT NULL AS mitMeldung, bestaetigt FROM einsatzwechsel ORDER BY am, rowid").all();
const audit = (db: TestDb, typ: string) => db.$client.prepare("SELECT action FROM audit_outbox WHERE object_type = ? ORDER BY rowid").all(typ).map((z) => (z as { action: string }).action);

function check(db: TestDb, stammId: string, id: string, am: Date, ergebnisse: PunktErgebnis[], art: "technisch" | "fuhrpark" = "technisch") {
  db.insert(technikcheck).values({
    id, stammId, art, name: "Alex Beispiel", km: 1000, kmVorher: 900, kmHinweis: "uebernommen",
    vorlage: [{ schluessel: "licht", titel: "Beleuchtung", punkte: [{ schluessel: "bremslicht", titel: "Bremslicht", stufe: false }] }],
    ergebnisse, bemerkung: null, abgeschlossenAm: am, vorgangId: `v-${id}`, quelleTyp: "oidc", quelleId: null,
  }).run();
}

describe("Einsatzbereitschaft", () => {
  it("ein neues Fahrzeug ist einsatzbereit, ohne Text und ohne Wechsel", () => {
    const db = testDb();
    const f = fahrzeug(db);
    expect(f.einsatz).toEqual({ status: "einsatzbereit", text: null, seit: null });
  });

  it("setzt jeden Status mit Wechsel, Name und Zeit; gleich bleibt ohne Eintrag", () => {
    const db = testDb();
    const f = fahrzeug(db);
    expect(setzeEinsatz(db, f.id, { status: "eingeschraenkt", text: "nur Stadtgebiet", name: "Fuhrpark", bestaetigt: false }, JETZT)).toBe(true);
    expect(einsatz(db, f.id)).toEqual({ status: "eingeschraenkt", text: "nur Stadtgebiet", seit: JETZT.toISOString() });
    expect(setzeEinsatz(db, f.id, { status: "eingeschraenkt", text: "nur Stadtgebiet ", name: "Fuhrpark", bestaetigt: false }, JETZT)).toBe(false);
    setzeEinsatz(db, f.id, { status: "ungeklaert", text: "", name: "Fuhrpark", bestaetigt: false }, JETZT);
    setzeEinsatz(db, f.id, { status: "nicht_einsatzbereit", text: "Bremse", name: "Fuhrpark", bestaetigt: false }, JETZT);
    expect(() => setzeEinsatz(db, f.id, { status: "einsatzbereit", text: "", name: "Fuhrpark", bestaetigt: false }, JETZT)).toThrow(TechnikFehler);
    setzeEinsatz(db, f.id, { status: "einsatzbereit", text: "", name: "Werkstatt", bestaetigt: true }, JETZT);
    expect(einsatz(db, f.id)).toMatchObject({ status: "einsatzbereit", text: null });
    expect(wechsel(db)).toEqual([
      { von: "einsatzbereit", nach: "eingeschraenkt", text: "nur Stadtgebiet", name: "Fuhrpark", mitMeldung: 0, bestaetigt: 0 },
      { von: "eingeschraenkt", nach: "ungeklaert", text: null, name: "Fuhrpark", mitMeldung: 0, bestaetigt: 0 },
      { von: "ungeklaert", nach: "nicht_einsatzbereit", text: "Bremse", name: "Fuhrpark", mitMeldung: 0, bestaetigt: 0 },
      { von: "nicht_einsatzbereit", nach: "einsatzbereit", text: null, name: "Werkstatt", mitMeldung: 0, bestaetigt: 1 },
    ]);
    expect(audit(db, "einsatzwechsel")).toEqual(["create", "create", "create", "create"]);
    expect(audit(db, "stammfahrzeug").filter((a) => a === "update")).toHaveLength(4);
  });

  it("ändert „außer Dienst“ nicht und lässt sich auch außer Dienst setzen; ein gelöschtes Fahrzeug nicht", () => {
    const db = testDb();
    const f = fahrzeug(db);
    setzeAktiv(db, f.id, false);
    setzeEinsatz(db, f.id, { status: "nicht_einsatzbereit", text: "Unfall", name: "Fuhrpark", bestaetigt: false }, JETZT);
    expect(ladeAkte(db, f.id)!.fahrzeug).toMatchObject({ aktiv: false, einsatz: { status: "nicht_einsatzbereit" } });
    loescheFahrzeug(db, f.id);
    expect(() => setzeEinsatz(db, f.id, { status: "einsatzbereit", text: "", name: "Fuhrpark", bestaetigt: true }, JETZT)).toThrow(NichtGefunden);
  });
});

describe("nach dem letzten Mangel (IDA-495)", () => {
  const FERTIG = { status: "erledigt" as const, zustaendig: "", notizen: "", massnahme: "Lampe getauscht", erledigtAm: HEUTE };
  const erledige = (db: TestDb, id: string) => bearbeiteMeldung(db, id, FERTIG, "Kim Muster", HEUTE, JETZT);

  it("geht ein ungeklärt aus einer Meldung erst mit dem letzten Mangel von selbst zurück", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const [a, b] = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "unklar" }), mangel({ position: 1 })] }), JETZT).ids;
    erledige(db, a);
    expect(einsatz(db, f.id).status).toBe("ungeklaert");
    erledige(db, b);
    expect(einsatz(db, f.id)).toMatchObject({ status: "einsatzbereit", text: null });
    expect(wechsel(db).at(-1)).toEqual({ von: "ungeklaert", nach: "einsatzbereit", text: null, name: "Kim Muster", mitMeldung: 1, bestaetigt: 0 });
    expect(ladeMeldung(db, b)).toMatchObject({ freigabe: null, einsatz: { status: "einsatzbereit" } });
    expect(ladeMeldung(db, b)!.verlauf.at(-1)!.was).toBe("Einsatzbereitschaft: einsatzbereit");
  });

  it("bleibt eine Sperre stehen und schlägt den Stand vor den Meldungen vor, mit seinem Text", () => {
    const db = testDb();
    const f = fahrzeug(db);
    setzeEinsatz(db, f.id, { status: "eingeschraenkt", text: "nur Stadtgebiet", name: "Fuhrpark", bestaetigt: false }, JETZT);
    const [a, b] = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "nicht_einsatzbereit" }), mangel({ position: 1 })] }), JETZT).ids;
    erledige(db, a);
    expect(ladeMeldung(db, a)!.freigabe).toBeNull();
    erledige(db, b);
    expect(einsatz(db, f.id).status).toBe("nicht_einsatzbereit");
    expect(ladeMeldung(db, b)!.freigabe).toEqual({ status: "eingeschraenkt", text: "nur Stadtgebiet" });
  });

  it("zählt über zwei Meldungen hinweg der Stand vor der ersten", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const ids = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "unklar" }), mangel({ position: 1, einschaetzung: "nicht_einsatzbereit" })] }), JETZT).ids;
    ids.forEach((id) => erledige(db, id));
    expect(einsatz(db, f.id).status).toBe("nicht_einsatzbereit");
    expect(ladeMeldung(db, ids[1])!.freigabe).toEqual({ status: "einsatzbereit", text: null });
  });

  it("bleibt ein von Hand gesetztes ungeklärt oder eingeschränkt stehen", () => {
    const db = testDb();
    const [a, b] = [fahrzeug(db, "11-83-1"), fahrzeug(db, "11-83-2")];
    setzeEinsatz(db, a.id, { status: "ungeklaert", text: "TÜV?", name: "Fuhrpark", bestaetigt: false }, JETZT);
    setzeEinsatz(db, b.id, { status: "eingeschraenkt", text: "nur Tag", name: "Fuhrpark", bestaetigt: false }, JETZT);
    const [ma] = speichereMeldungen(db, sendung(a.id, { meldungen: [mangel({ einschaetzung: "unklar" })] }), JETZT).ids;
    const [mb] = speichereMeldungen(db, sendung(b.id, { vorgangId: "v2", meldungen: [mangel({ einschaetzung: "unklar" })] }), JETZT).ids;
    erledige(db, ma);
    erledige(db, mb);
    expect(einsatz(db, a.id)).toMatchObject({ status: "ungeklaert", text: "TÜV?" });
    expect(ladeMeldung(db, ma)!.freigabe).toEqual({ status: "einsatzbereit", text: null });
    expect(einsatz(db, b.id)).toMatchObject({ status: "eingeschraenkt", text: "nur Tag" });
    expect(ladeMeldung(db, mb)!.freigabe).toBeNull();
  });

  it("wirkt eine wieder geöffnete Meldung wie eine neue; am gelöschten Fahrzeug ändert sich nichts", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const [id] = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "unklar" })] }), JETZT).ids;
    erledige(db, id);
    bearbeiteMeldung(db, id, { ...FERTIG, status: "offen", erledigtAm: null }, "Kim Muster", HEUTE, JETZT);
    expect(einsatz(db, f.id)).toMatchObject({ status: "ungeklaert", text: "Bremslicht links defekt" });
    setzeAktiv(db, f.id, false);
    loescheFahrzeug(db, f.id);
    expect(erledige(db, id)).toBe(true);
    expect(ladeMeldung(db, id)).toMatchObject({ einsatz: null, freigabe: null, fahrzeugDa: false });
  });

  it("verdeckt die Werkstatt den Status nur und gibt ihn danach wieder her", () => {
    const db = testDb();
    const f = fahrzeug(db);
    setzeEinsatz(db, f.id, { status: "eingeschraenkt", text: "nur Tag", name: "Fuhrpark", bestaetigt: false }, JETZT);
    expect(setzeWerkstatt(db, f.id, true, JETZT)).toBe(true);
    expect(setzeWerkstatt(db, f.id, true, new Date("2026-12-30T09:00:00Z"))).toBe(false);
    expect(einsatz(db, f.id)).toMatchObject({ status: "eingeschraenkt", werkstattSeit: JETZT.toISOString() });
    expect(einsatzAnzeige(einsatz(db, f.id))).toBe("werkstatt");
    setzeWerkstatt(db, f.id, false);
    expect(einsatz(db, f.id).werkstattSeit).toBeUndefined();
    expect(einsatzAnzeige(einsatz(db, f.id))).toBe("eingeschraenkt");
    expect(audit(db, "stammfahrzeug").filter((a) => a === "update")).toHaveLength(3);
    expect(() => setzeWerkstatt(db, "gibtsnicht", true)).toThrow(NichtGefunden);
  });
});

describe("speichereMeldungen", () => {
  it("schreibt Meldungen mit Titel aus dem Katalog und „Gemeldet“ im Verlauf", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const r = speichereMeldungen(db, sendung(f.id), JETZT);
    expect(r).toMatchObject({ ids: [expect.any(String)], einsatz: null });
    expect(r.neu).toEqual(r.ids);
    const m = ladeMeldung(db, r.ids[0])!;
    expect(m).toMatchObject({
      stammId: f.id, fahrzeug: "RTW 11-83-1", herkunft: "technikcheck", kategorie: "licht", punkt: "bremslicht", punktTitel: "Bremslicht",
      kurz: "Bremslicht links defekt", status: "offen", einschaetzung: "einsatzbereit", name: "Alex Beispiel", schadensstelle: "hinten links",
      fahrzeugDa: true, ergaenzungen: [], verknuepfungen: [],
    });
    expect(m.verlauf.map((v) => [v.name, v.was])).toEqual([["Alex Beispiel", "Gemeldet"]]);
    expect(einsatz(db, f.id).status).toBe("einsatzbereit");
    expect(audit(db, "fahrzeugmeldung")).toEqual(["create"]);
    expect(audit(db, "meldungsverlauf")).toEqual(["create"]);
  });

  it("ist idempotent je Vorgang und Position — auch für den Statuswechsel", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const s = sendung(f.id, { meldungen: [mangel({ einschaetzung: "nicht_einsatzbereit" }), mangel({ position: 1, punkt: "blinker", beschreibung: "Blinker hinten rechts" })] });
    const erst = speichereMeldungen(db, s, JETZT);
    const zweit = speichereMeldungen(db, s, new Date("2026-12-29T10:00:00Z"));
    expect(zweit).toEqual({ ids: erst.ids, neu: [], einsatz: null });
    expect(listeMeldungen(db)).toHaveLength(2);
    expect(wechsel(db)).toHaveLength(1);
    // Eine weitere Position desselben Vorgangs kommt dazu, die alten bleiben.
    const dritt = speichereMeldungen(db, { ...s, meldungen: [...s.meldungen, mangel({ position: 2, punkt: null, kategorie: null, beschreibung: "Spiegel locker" })] }, JETZT);
    expect(dritt.ids.slice(0, 2)).toEqual(erst.ids);
    expect(dritt.neu).toHaveLength(1);
    expect(ladeMeldung(db, dritt.neu[0])!.punktTitel).toBeNull();
  });

  it("nicht einsatzbereit sperrt sofort mit der Kurzbeschreibung; eine zweite Sperre schreibt keinen Wechsel", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const r = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "nicht_einsatzbereit" }), mangel({ position: 1, einschaetzung: "nicht_einsatzbereit", beschreibung: "Bremse quietscht" })] }), JETZT);
    expect(r.einsatz).toBe("nicht_einsatzbereit");
    expect(einsatz(db, f.id)).toEqual({ status: "nicht_einsatzbereit", text: "Bremslicht links defekt", seit: JETZT.toISOString() });
    expect(wechsel(db)).toEqual([{ von: "einsatzbereit", nach: "nicht_einsatzbereit", text: "Bremslicht links defekt", name: "Alex Beispiel", mitMeldung: 1, bestaetigt: 0 }]);
    expect(ladeMeldung(db, r.ids[0])!.verlauf.map((v) => v.was)).toEqual(["Gemeldet", "Einsatzbereitschaft: nicht einsatzbereit"]);
    expect(ladeMeldung(db, r.ids[1])!.verlauf.map((v) => v.was)).toEqual(["Gemeldet"]);
  });

  it("unklar macht nur ein einsatzbereites Fahrzeug ungeklärt; eine Einschränkung bleibt", () => {
    const db = testDb();
    const a = fahrzeug(db, "11-83-1");
    const b = fahrzeug(db, "11-83-2");
    setzeEinsatz(db, b.id, { status: "eingeschraenkt", text: "nur Tag", name: "Fuhrpark", bestaetigt: false }, JETZT);
    expect(speichereMeldungen(db, sendung(a.id, { meldungen: [mangel({ einschaetzung: "unklar" })] }), JETZT).einsatz).toBe("ungeklaert");
    expect(speichereMeldungen(db, sendung(b.id, { vorgangId: "vorgang-2", meldungen: [mangel({ einschaetzung: "unklar" })] }), JETZT).einsatz).toBeNull();
    expect(einsatz(db, a.id)).toMatchObject({ status: "ungeklaert", text: "Bremslicht links defekt" });
    expect(einsatz(db, b.id)).toMatchObject({ status: "eingeschraenkt", text: "nur Tag" });
  });

  it("läuft in einer schon offenen Transaktion mit, verknüpft den Check und rollt bei einem Fehler alles zurück", () => {
    const db = testDb();
    const f = fahrzeug(db);
    db.transaction((tx) => {
      check(tx as unknown as TestDb, f.id, "c1", JETZT, [{ punkt: "bremslicht", ergebnis: "mangel" }]);
      speichereMeldungen(tx, sendung(f.id, { checkId: "c1" }), JETZT);
    });
    expect(ladeCheck(db, "c1")!.meldungen).toMatchObject([{ kurz: "Bremslicht links defekt", art: "neu", status: "offen" }]);
    expect(ladeMeldung(db, listeMeldungen(db)[0].id)!.verknuepfungen).toMatchObject([{ checkId: "c1", art: "neu", checkArt: "technisch", name: "Alex Beispiel" }]);

    expect(() => db.transaction((tx) => {
      speichereMeldungen(tx, sendung(f.id, { vorgangId: "vorgang-x", meldungen: [mangel({ einschaetzung: "nicht_einsatzbereit" })] }), JETZT);
      throw new Error("Check scheitert danach");
    })).toThrow("Check scheitert danach");
    expect(listeMeldungen(db)).toHaveLength(1);
    expect(einsatz(db, f.id).status).toBe("einsatzbereit");
  });

  it("lehnt fehlenden Namen, leere Beschreibung, doppelte Position und fremdes Fahrzeug ab", () => {
    const db = testDb();
    const f = fahrzeug(db, "11-83-1");
    const g = fahrzeug(db, "11-83-2");
    expect(() => speichereMeldungen(db, sendung(f.id, { herkunft: "direkt", name: " " }), JETZT)).toThrow(TechnikFehler);
    expect(() => speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ beschreibung: "  " })] }), JETZT)).toThrow("Beschreibung fehlt.");
    expect(() => speichereMeldungen(db, sendung(f.id, { meldungen: [mangel(), mangel()] }), JETZT)).toThrow(/doppelt/);
    expect(() => speichereMeldungen(db, sendung("gibt-es-nicht"), JETZT)).toThrow(NichtGefunden);
    speichereMeldungen(db, sendung(f.id), JETZT);
    expect(() => speichereMeldungen(db, sendung(g.id), JETZT)).toThrow(/anderen Fahrzeug/);
  });
});

describe("Meldungen bearbeiten und lesen", () => {
  it("schreibt je Änderung den Verlauf mit Name; erledigen ändert die Einsatzbereitschaft nicht", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const [id] = speichereMeldungen(db, sendung(f.id, { meldungen: [mangel({ einschaetzung: "nicht_einsatzbereit" })] }), JETZT).ids;
    expect(bearbeiteMeldung(db, id, { status: "in_bearbeitung", zustaendig: "Fuhrpark", notizen: "", massnahme: "", erledigtAm: null }, "Kim Muster", HEUTE, JETZT)).toBe(true);
    expect(bearbeiteMeldung(db, id, { status: "in_bearbeitung", zustaendig: "Fuhrpark", notizen: "", massnahme: "", erledigtAm: null }, "Kim Muster", HEUTE, JETZT)).toBe(false);
    expect(() => bearbeiteMeldung(db, id, { status: "erledigt", zustaendig: "Fuhrpark", notizen: "", massnahme: "", erledigtAm: HEUTE }, "Kim Muster", HEUTE, JETZT))
      .toThrow(expect.objectContaining({ feld: "massnahme" }));
    bearbeiteMeldung(db, id, { status: "erledigt", zustaendig: "Fuhrpark", notizen: "", massnahme: "Lampe getauscht", erledigtAm: HEUTE }, "Kim Muster", HEUTE, JETZT);
    const m = ladeMeldung(db, id)!;
    expect(m).toMatchObject({ status: "erledigt", massnahme: "Lampe getauscht", erledigtAm: HEUTE, zustaendig: "Fuhrpark" });
    expect(m.verlauf.map((v) => `${v.name}: ${v.was}`)).toEqual([
      "Alex Beispiel: Gemeldet", "Alex Beispiel: Einsatzbereitschaft: nicht einsatzbereit",
      "Kim Muster: Status: In Bearbeitung", "Kim Muster: Zuständig: Fuhrpark",
      "Kim Muster: Status: Erledigt", "Kim Muster: Maßnahme: Lampe getauscht", "Kim Muster: Erledigt am 29.12.2026",
    ]);
    expect(einsatz(db, f.id).status).toBe("nicht_einsatzbereit");
    expect(offeneMeldungen(db).get(f.id)).toBeUndefined();
    expect(() => bearbeiteMeldung(db, "weg", { status: "offen", zustaendig: "", notizen: "", massnahme: "", erledigtAm: null }, "Kim", HEUTE)).toThrow(MeldungNichtGefunden);
  });

  it("filtert nach Fahrzeug, Status und Zeitraum (Tag in der Suite-Zone), neueste zuerst", () => {
    const db = testDb();
    const a = fahrzeug(db, "11-83-1");
    const b = fahrzeug(db, "11-83-2");
    speichereMeldungen(db, sendung(a.id, { vorgangId: "alt", meldungen: [mangel({ beschreibung: "alt" })] }), new Date("2026-12-01T10:00:00Z"));
    // 23:30 UTC am 27. ist in Berlin schon der 28.
    speichereMeldungen(db, sendung(a.id, { vorgangId: "spaet", meldungen: [mangel({ beschreibung: "spät" })] }), new Date("2026-12-27T23:30:00Z"));
    const [neu] = speichereMeldungen(db, sendung(b.id, { vorgangId: "neu", meldungen: [mangel({ beschreibung: "neu" })] }), JETZT).ids;
    bearbeiteMeldung(db, neu, { status: "in_bearbeitung", zustaendig: "", notizen: "", massnahme: "", erledigtAm: null }, "Kim", HEUTE, JETZT);
    expect(listeMeldungen(db).map((m) => m.kurz)).toEqual(["neu", "spät", "alt"]);
    expect(listeMeldungen(db, { fahrzeug: a.id }).map((m) => m.kurz)).toEqual(["spät", "alt"]);
    expect(listeMeldungen(db, { status: "in_bearbeitung" }).map((m) => m.kurz)).toEqual(["neu"]);
    expect(listeMeldungen(db, { von: "2026-12-28" }).map((m) => m.kurz)).toEqual(["neu", "spät"]);
    expect(listeMeldungen(db, { bis: "2026-12-27" }).map((m) => m.kurz)).toEqual(["alt"]);
    expect([...offeneMeldungen(db).entries()].map(([id, l]) => [id, l.map((m) => `${m.kurz} (${m.status})`)])).toEqual([
      [a.id, ["alt (offen)", "spät (offen)"]], [b.id, ["neu (in_bearbeitung)"]],
    ]);
    expect(offeneMeldungen(db, [b.id]).size).toBe(1);
  });

  it("die Meldung eines gelöschten Fahrzeugs bleibt lesbar", () => {
    const db = testDb();
    const f = fahrzeug(db);
    const [id] = speichereMeldungen(db, sendung(f.id), JETZT).ids;
    db.update(stammfahrzeug).set({ aktiv: false }).run();
    loescheFahrzeug(db, f.id);
    expect(ladeMeldung(db, id)).toMatchObject({ fahrzeug: "RTW 11-83-1", fahrzeugDa: false });
    expect(ladeMeldung(db, "gibt-es-nicht")).toBeNull();
  });
});

describe("Checks lesen", () => {
  it("listet neueste zuerst mit Zahl der Mängel, gefiltert nach Fahrzeug, Art und Zeitraum", () => {
    const db = testDb();
    const a = fahrzeug(db, "11-83-1");
    const b = fahrzeug(db, "11-83-2");
    check(db, a.id, "c-alt", new Date("2026-11-02T08:00:00Z"), [{ punkt: "bremslicht", ergebnis: "ok" }]);
    check(db, a.id, "c-neu", new Date("2026-12-28T08:00:00Z"), [
      { punkt: "bremslicht", ergebnis: "mangel" }, { punkt: "blinker", ergebnis: "fehlt" }, { punkt: "tank", ergebnis: "ok", stufe: "halb" },
      { punkt: "hupe", ergebnis: "nicht_geprueft", begruendung: "Ruhezeit" },
    ]);
    check(db, b.id, "c-fuhrpark", new Date("2026-12-20T08:00:00Z"), [], "fuhrpark");
    expect(listeChecks(db).map((c) => [c.id, c.maengel])).toEqual([["c-neu", 2], ["c-fuhrpark", 0], ["c-alt", 0]]);
    expect(listeChecks(db, { fahrzeug: a.id }).map((c) => c.id)).toEqual(["c-neu", "c-alt"]);
    expect(listeChecks(db, { art: "fuhrpark" }).map((c) => c.id)).toEqual(["c-fuhrpark"]);
    expect(listeChecks(db, { von: "2026-12-01", bis: "2026-12-27" }).map((c) => c.id)).toEqual(["c-fuhrpark"]);
    expect(listeChecks(db, {}, 1).map((c) => c.id)).toEqual(["c-neu"]);
    expect(ladeCheck(db, "c-neu")).toMatchObject({
      fahrzeug: "RTW 11-83-1", km: 1000, kmVorher: 900, kmHinweis: "uebernommen", maengel: 2,
      vorlage: [{ schluessel: "licht", punkte: [{ schluessel: "bremslicht", titel: "Bremslicht" }] }],
      ergebnisse: expect.arrayContaining([{ punkt: "hupe", ergebnis: "nicht_geprueft", begruendung: "Ruhezeit" }]),
      meldungen: [],
    });
    expect(ladeCheck(db, "weg")).toBeNull();
    expect(audit(db, "technikcheck")).toEqual(["create", "create", "create"]);
  });
});
