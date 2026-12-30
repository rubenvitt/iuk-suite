import { describe, expect, it } from "vitest";
import { auditOutbox, revisionen } from "../_db/schema";
import { ADMIN, IUK, NUTZER, GRUPPE } from "./testAkteure";
import { baumAus } from "./seiten";
import { testDb } from "./testDb";
import { RevisionsKonflikt, type Akteur } from "./typen";
import {
  bereichAendern, bereichAnlegen, bereichLesen, bereichLoeschen, papierkorb, revisionenLesen, revisionLesen, revisionWiederherstellen, seiteAendern, seiteAnlegen, seiteLesen,
  seiteLoeschen, seiteNachSlug, seitenLesen, seiteVerschieben, seiteWiederherstellen,
} from "./vorgaenge";

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk und Kommunikation", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  return { db, funk };
}

describe("Adresse eines Bereichs", () => {
  it("die frühere findet ihn weiter, auch nach mehreren Wechseln; andere Bereiche bekommen sie nicht", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle" });
    bereichAendern(db, ADMIN, funk.id, { slug: "funk" });
    bereichAendern(db, ADMIN, funk.id, { slug: "sprechfunk" });
    expect(bereichLesen(db, NUTZER, "funk-und-kommunikation")).toMatchObject({ id: funk.id, slug: "sprechfunk" });
    expect(seiteNachSlug(db, NUTZER, "funk", s.slug)).toMatchObject({ seite: { id: s.id }, bereich: { slug: "sprechfunk" } });
    const andere = bereichAnlegen(db, ADMIN, { name: "Funk" });
    expect(andere.slug).toBe("funk-2");
    expect(() => bereichAendern(db, ADMIN, andere.id, { slug: "funk" })).toThrow(expect.objectContaining({ code: "ungueltig", felder: { slug: expect.any(String) } }));
    expect(bereichAendern(db, ADMIN, funk.id, { slug: "funk" }).slug).toBe("funk"); // zurück geht immer
    expect(bereichLesen(db, NUTZER, "sprechfunk").slug).toBe("funk");
    expect(() => bereichLesen(db, NUTZER, "funk-2")).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });
});

describe("Seiten anlegen", () => {
  it("der Slug `dateien` bleibt für die Dateien der Leseansicht frei", () => {
    const { db, funk } = aufbau();
    expect(seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Dateien" }).slug).toBe("dateien-2");
  });

  it("Fassung 1, Slug aus dem Titel, eindeutig im Bereich; wer gespeichert hat, steht nur in der App-Sicht", () => {
    const { db, funk } = aufbau();
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Funkkanäle & Rufnamen", inhalt: "# Hallo" });
    const b = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Funkkanäle & Rufnamen" });
    expect(a).toMatchObject({ revision: 1, slug: "funkkanaele-rufnamen", geaendertVonName: "Funkerin" });
    expect(b.slug).toBe("funkkanaele-rufnamen-2");
    expect(seiteNachSlug(db, NUTZER, funk.slug, "funkkanaele-rufnamen").seite.id).toBe(a.id);
    expect(revisionenLesen(db, NUTZER, a.id)).toEqual([expect.objectContaining({ nr: 1, titel: "Funkkanäle & Rufnamen" })]);
  });

  it("ungültige Eingaben werden `ungueltig` mit Feldmeldung", () => {
    const { db, funk } = aufbau();
    expect(() => seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "  " })).toThrow(expect.objectContaining({ code: "ungueltig", felder: expect.objectContaining({ titel: expect.any(String) }) }));
    expect(() => seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "X", elternId: crypto.randomUUID() })).toThrow(expect.objectContaining({ code: "ungueltig" }));
  });

  it("schreibt im Audit-Kontext der Person", () => {
    const { db, funk } = aufbau();
    seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle" });
    const zeilen = db.select().from(auditOutbox).all().filter((z) => z.objectType === "seiten");
    expect(zeilen).toHaveLength(1);
    expect(JSON.parse(zeilen[0].actor)).toEqual({ kind: "user", id: "sub-iuk", name: "Funkerin" });
  });
});

describe("Ändern mit Revision", () => {
  it("auf der gelesenen Fassung: neue Fassung mit Notiz; ohne Änderung keine", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "alt" });
    const neu = seiteAendern(db, ADMIN, s.id, { revision: 1, inhalt: "neu", notiz: "Tabelle ergänzt" });
    expect(neu).toMatchObject({ revision: 2, inhalt: "neu", titel: "Kanäle", geaendertVonName: "Admin" });
    expect(seiteAendern(db, ADMIN, s.id, { revision: 2, inhalt: "neu" }).revision).toBe(2);
    expect(revisionenLesen(db, IUK, s.id).map((r) => [r.nr, r.notiz])).toEqual([[2, "Tabelle ergänzt"], [1, ""]]);
  });

  it("auf einer alten Fassung: `RevisionsKonflikt` mit der aktuellen, nichts gespeichert", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "a" });
    seiteAendern(db, IUK, s.id, { revision: 1, inhalt: "b" });
    let fehler: unknown;
    try { seiteAendern(db, ADMIN, s.id, { revision: 1, inhalt: "c" }); } catch (e) { fehler = e; }
    expect(fehler).toBeInstanceOf(RevisionsKonflikt);
    expect(fehler).toMatchObject({ code: "konflikt", aktuelleRevision: 2 });
    expect(seiteLesen(db, IUK, s.id).seite.inhalt).toBe("b");
    expect(db.select().from(revisionen).all()).toHaveLength(2);
  });

  it("Umbenennen lässt den Slug stehen", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle" });
    expect(seiteAendern(db, IUK, s.id, { revision: 1, titel: "Funkkanäle" })).toMatchObject({ titel: "Funkkanäle", slug: "kanaele" });
  });

  it("eine alte Fassung wiederherstellen wird eine neue Fassung; mit erwarteter Revision nur auf diesem Stand", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "eins" });
    seiteAendern(db, IUK, s.id, { revision: 1, inhalt: "zwei" });
    expect(() => revisionWiederherstellen(db, IUK, s.id, 1, 1)).toThrow(RevisionsKonflikt);
    const zurueck = revisionWiederherstellen(db, IUK, s.id, 1, 2);
    expect(zurueck).toMatchObject({ revision: 3, inhalt: "eins" });
    expect(revisionLesen(db, NUTZER, s.id, 3).notiz).toBe("Fassung 1 wiederhergestellt");
    expect(() => revisionLesen(db, NUTZER, s.id, 9)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });
});

describe("Verschieben", () => {
  it("unter eine andere Seite und an eine Stelle; nie unter sich selbst oder ein eigenes Kind", () => {
    const { db, funk } = aufbau();
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    const b = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "B" });
    const c = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "C" });
    seiteVerschieben(db, IUK, b.id, { elternId: a.id });
    seiteVerschieben(db, IUK, c.id, { elternId: a.id, position: 0 });
    const baum = baumAus(seitenLesen(db, NUTZER, funk.id));
    expect(baum.map((k) => [k.titel, k.kinder.map((x) => x.titel)])).toEqual([["A", ["C", "B"]]]);
    expect(() => seiteVerschieben(db, IUK, a.id, { elternId: b.id })).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(() => seiteVerschieben(db, IUK, a.id, { elternId: a.id })).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(seiteLesen(db, NUTZER, b.id).seite.revision).toBe(1);
  });

  it("in einen anderen Bereich nur mit Schreibrecht in beiden; die Unterseiten gehen mit", () => {
    const { db, funk } = aufbau();
    const technik = bereichAnlegen(db, ADMIN, { name: "Technik", lesenAlle: true, schreiben: [GRUPPE.uav] });
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    const b = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "B", elternId: a.id });
    expect(() => seiteVerschieben(db, IUK, a.id, { elternId: null, bereichId: technik.id })).toThrow(expect.objectContaining({ code: "verboten" }));
    seiteVerschieben(db, ADMIN, a.id, { elternId: null, bereichId: technik.id });
    expect(seitenLesen(db, ADMIN, technik.id).map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect(seitenLesen(db, ADMIN, funk.id)).toEqual([]);
  });
});

describe("Papierkorb", () => {
  it("löschen nimmt die Unterseiten mit; wiederherstellen holt genau diesen Vorgang zurück", () => {
    const { db, funk } = aufbau();
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    const b = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "B", elternId: a.id });
    expect(seiteLoeschen(db, IUK, a.id)).toBe(2);
    expect(seitenLesen(db, NUTZER, funk.id)).toEqual([]);
    expect(() => seiteLesen(db, NUTZER, b.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seiteLesen(db, NUTZER, a.id, { auchGeloescht: true })).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(seiteLesen(db, IUK, a.id, { auchGeloescht: true }).seite.geloeschtAm).not.toBeNull();
    expect(papierkorb(db, IUK, funk.id).map((s) => s.titel)).toEqual(["A"]);
    seiteWiederherstellen(db, IUK, a.id);
    expect(seitenLesen(db, NUTZER, funk.id).map((s) => s.titel).sort()).toEqual(["A", "B"]);
  });

  it("liegt die Elternseite noch im Papierkorb, kommt die Seite nach oben", () => {
    const { db, funk } = aufbau();
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    const b = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "B", elternId: a.id });
    seiteLoeschen(db, IUK, b.id);
    seiteLoeschen(db, IUK, a.id);
    expect(seiteWiederherstellen(db, IUK, b.id).elternId).toBeNull();
  });

  it("ein Bereich mit Seiten lässt sich nicht löschen", () => {
    const { db, funk } = aufbau();
    seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    expect(() => bereichLoeschen(db, ADMIN, funk.id)).toThrow(expect.objectContaining({ code: "ungueltig" }));
  });
});

describe("Schlüssel als Akteur", () => {
  it("ändert mit Revision; in der Fassung steht der Schlüsselname, keine Person", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "A" });
    const k: Akteur = { art: "schluessel", id: "k1", name: "Ausbildungsplan", recht: "schreiben", bereichIds: [funk.id] };
    expect(seiteAendern(db, k, s.id, { revision: 1, inhalt: "x" }).geaendertVonName).toBe("API: Ausbildungsplan");
    const nurLesen: Akteur = { ...k, recht: "lesen" };
    expect(() => seiteAendern(db, nurLesen, s.id, { revision: 2, inhalt: "y" })).toThrow(expect.objectContaining({ code: "verboten" }));
  });
});
