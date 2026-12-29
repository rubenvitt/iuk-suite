import { describe, expect, it } from "vitest";
import { ADMIN, ENV, GRUPPE, IUK, NUTZER, person, UAV } from "./testAkteure";
import { gruppenMitglieder } from "../_db/schema";
import { gruppenVon } from "./gruppen";
import { akteurAusViewer, auditAkteur, darfLesen, darfSchreiben, hatWikiZugang, istWikiAdmin } from "./rechte";
import { testDb } from "./testDb";
import type { Akteur } from "./typen";
import {
  bereichAendern, bereichAnlegen, bereicheLesen, bereichLesen, freigabeEinschalten, gruppeAnlegen, gruppeLoeschen, gruppenVerwalten,
  mitgliedEntfernen, mitgliedHinzufuegen, papierkorb, schluesselAnlegen, seiteAendern, seiteAnlegen, seiteLesen, seitenLesen,
} from "./vorgaenge";

const offen = { id: "b1", lesenAlle: true, lesen: [], schreiben: [GRUPPE.iuk] };
const geschlossen = { id: "b2", lesenAlle: false, lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] };

describe("Modulzugang", () => {
  it("wiki-nutzer oder Modul-Admin; der Suite-Admin zählt als Admin", () => {
    expect(hatWikiZugang(["wiki-nutzer"], ENV)).toBe(true);
    expect(hatWikiZugang(["wiki-admin"], ENV)).toBe(true);
    expect(hatWikiZugang(["suite-admin"], { ADMIN_GROUP: "suite-admin" })).toBe(true);
    expect(istWikiAdmin(["suite-admin"], { ADMIN_GROUP: "suite-admin" })).toBe(true);
    expect(hatWikiZugang(["helfer"], ENV)).toBe(false);
    expect(hatWikiZugang(null, ENV)).toBe(false);
  });

  it("Env überschreibt die Gruppen", () => {
    const env = { SUITE_ACCESS_GROUP_WIKI: "doku", SUITE_ADMIN_GROUP_WIKI: "doku-admin" };
    expect(hatWikiZugang(["wiki-nutzer"], env)).toBe(false);
    expect(hatWikiZugang(["doku"], env)).toBe(true);
    expect(istWikiAdmin(["doku-admin"], env)).toBe(true);
  });

  it("ohne Kennung (keine echte Sitzung) weder Zugang noch Admin", () => {
    const a = akteurAusViewer({ id: "", groups: ["wiki-admin"] }, ENV);
    expect(a).toMatchObject({ zugang: false, admin: false });
  });
});

describe("Rechte je Bereich", () => {
  it("lesen: `lesenAlle` = alle mit Modulzugang; sonst Gruppe, Schreibrecht oder Admin", () => {
    expect(darfLesen(NUTZER, offen)).toBe(true);
    expect(darfLesen(NUTZER, geschlossen)).toBe(false);
    expect(darfLesen(NUTZER, { id: "b4", lesenAlle: false, lesen: [], schreiben: [] })).toBe(false);
    expect(darfLesen(UAV, geschlossen)).toBe(true);
    expect(darfLesen(ADMIN, geschlossen)).toBe(true);
    expect(darfLesen(person(["helfer"], "sub-uav", "Pilotin", [GRUPPE.uav]), geschlossen)).toBe(false); // Gruppe ohne Modulzugang
    expect(darfLesen(person(["wiki-nutzer"], "s", "S", ["x"]), { id: "b3", lesenAlle: false, lesen: ["y"], schreiben: ["x"] })).toBe(true);
  });

  it("eine Pocket-ID-Gruppe gleichen Namens zählt nicht — nur Wiki-Gruppen (WIKI-3)", () => {
    expect(darfLesen(person(["wiki-nutzer", GRUPPE.uav]), geschlossen)).toBe(false);
    expect(darfSchreiben(person(["wiki-nutzer", GRUPPE.iuk]), offen)).toBe(false);
    expect(akteurAusViewer({ id: "", groups: ["wiki-nutzer"] }, ENV, [GRUPPE.iuk])).toMatchObject({ gruppen: [] });
  });

  it("schreiben: Gruppe in `schreiben` oder Admin", () => {
    expect(darfSchreiben(NUTZER, offen)).toBe(false);
    expect(darfSchreiben(IUK, offen)).toBe(true);
    expect(darfSchreiben(ADMIN, geschlossen)).toBe(true);
  });

  it("Schlüssel: nur seine Bereiche, schreiben nur mit Recht `schreiben`; Freigabe: nur ihr Bereich, nie schreiben", () => {
    const lesend: Akteur = { art: "schluessel", id: "k", name: "K", recht: "lesen", bereichIds: ["b1"] };
    const schreibend: Akteur = { ...lesend, recht: "schreiben" };
    expect(darfLesen(lesend, offen)).toBe(true);
    expect(darfLesen(lesend, geschlossen)).toBe(false);
    expect(darfSchreiben(lesend, offen)).toBe(false);
    expect(darfSchreiben(schreibend, offen)).toBe(true);
    const freigabe: Akteur = { art: "freigabe", bereichId: "b2" };
    expect(darfLesen(freigabe, geschlossen)).toBe(true);
    expect(darfLesen(freigabe, offen)).toBe(false);
    expect(darfSchreiben(freigabe, geschlossen)).toBe(false);
  });

  it("Audit: Person mit sub, Schlüssel als Zugang ohne Namen, Freigabe anonym", () => {
    expect(auditAkteur(IUK)).toEqual({ kind: "user", id: "sub-iuk", name: "Funkerin" });
    expect(auditAkteur({ art: "schluessel", id: "k1", name: "Lagemonitor", recht: "lesen", bereichIds: [] })).toEqual({ kind: "access", id: "wiki:schluessel:k1", name: "API-Schlüssel" });
    expect(auditAkteur({ art: "freigabe", bereichId: "b" })).toEqual({ kind: "anonymous" });
  });
});

describe("Vorgänge prüfen die Rechte aus der Datenbank", () => {
  function aufbau() {
    const db = testDb();
    const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
    const uav = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
    const seite = seiteAnlegen(db, ADMIN, { bereichId: uav.id, titel: "Akkus", inhalt: "geheim" });
    return { db, funk, uav, seite };
  }

  it("Bereichsliste und Einzelabruf zeigen nur Lesbares; Fremdes ist `nicht_gefunden`, nicht `verboten`", () => {
    const { db, uav, seite } = aufbau();
    expect(bereicheLesen(db, NUTZER).map((b) => b.name)).toEqual(["Funk"]);
    expect(bereicheLesen(db, ADMIN).map((b) => b.name)).toEqual(["Funk", "Drohnen"]);
    expect(() => bereichLesen(db, NUTZER, uav.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => bereichLesen(db, NUTZER, "drohnen")).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seiteLesen(db, NUTZER, seite.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(() => seitenLesen(db, NUTZER, uav.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(seiteLesen(db, UAV, seite.id).seite.inhalt).toBe("geheim");
  });

  it("lesen ja, schreiben nein → `verboten`", () => {
    const { db, funk } = aufbau();
    expect(() => seiteAnlegen(db, NUTZER, { bereichId: funk.id, titel: "X" })).toThrow(expect.objectContaining({ code: "verboten" }));
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle" });
    expect(() => seiteAendern(db, NUTZER, s.id, { revision: 1, inhalt: "x" })).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(() => papierkorb(db, NUTZER, funk.id)).toThrow(expect.objectContaining({ code: "verboten" }));
  });

  it("eine Seite in einen fremden Bereich anlegen geht nicht, auch nicht über die Kennung", () => {
    const { db, uav } = aufbau();
    expect(() => seiteAnlegen(db, IUK, { bereichId: uav.id, titel: "Rein" })).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("Bereiche, Freigabe und Schlüssel nur für Modul-Admins", () => {
    const { db, funk } = aufbau();
    expect(() => bereichAnlegen(db, IUK, { name: "X" })).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(() => bereichAendern(db, IUK, funk.id, { lesen: [] })).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(() => freigabeEinschalten(db, IUK, funk.id, null)).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(() => schluesselAnlegen(db, IUK, { name: "X", recht: "lesen", bereichIds: [funk.id] })).toThrow(expect.objectContaining({ code: "verboten" }));
    const schluessel: Akteur = { art: "schluessel", id: "k", name: "K", recht: "schreiben", bereichIds: [funk.id] };
    expect(() => bereichAnlegen(db, schluessel, { name: "X" })).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("ändert ein Admin den Zugriff, gilt er sofort", () => {
    const { db, uav } = aufbau();
    expect(bereicheLesen(db, NUTZER)).toHaveLength(1);
    bereichAendern(db, ADMIN, uav.id, { lesenAlle: true });
    expect(bereicheLesen(db, NUTZER)).toHaveLength(2);
  });

  it("ein neuer Bereich ist geschlossen: nur Admins, bis eine Gruppe dazukommt", () => {
    const { db } = aufbau();
    const neu = bereichAnlegen(db, ADMIN, { name: "Neu" });
    expect(neu).toMatchObject({ lesenAlle: false, lesen: [], schreiben: [] });
    for (const wer of [NUTZER, IUK, UAV]) expect(bereicheLesen(db, wer).map((b) => b.id)).not.toContain(neu.id);
    expect(bereicheLesen(db, ADMIN).map((b) => b.id)).toContain(neu.id);
  });

  it("jede Änderung lässt die übrigen Angaben stehen: lesende und schreibende Gruppen, Umbenennen", () => {
    const { db } = aufbau();
    const b = bereichAnlegen(db, ADMIN, { name: "Neu" });
    bereichAendern(db, ADMIN, b.id, { lesen: [GRUPPE.uav] });
    expect(bereichAendern(db, ADMIN, b.id, { schreiben: [GRUPPE.iuk] })).toMatchObject({ lesenAlle: false, lesen: [GRUPPE.uav], schreiben: [GRUPPE.iuk] });
    expect(bereichAendern(db, ADMIN, b.id, { name: "Anders" })).toMatchObject({ name: "Anders", lesenAlle: false, lesen: [GRUPPE.uav], schreiben: [GRUPPE.iuk] });
    expect(bereichAendern(db, ADMIN, b.id, { lesen: [GRUPPE.uav, GRUPPE.iuk] })).toMatchObject({ lesen: [GRUPPE.uav, GRUPPE.iuk], schreiben: [GRUPPE.iuk] });
  });

  it("die Mitgliedschaft kommt aus der Datenbank und gilt sofort", () => {
    const { db, uav, seite } = aufbau();
    const wer = () => person(["wiki-nutzer"], "sub-neu", "Neu", gruppenVon(db, "sub-neu"));
    expect(() => seiteLesen(db, wer(), seite.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    db.insert(gruppenMitglieder).values({ gruppeId: GRUPPE.uav, nutzer: "sub-neu", name: "Neu", angelegtAm: 1 }).run();
    expect(seiteLesen(db, wer(), seite.id).seite.inhalt).toBe("geheim");
    expect(bereicheLesen(db, wer()).map((b) => b.id)).toContain(uav.id);
    mitgliedEntfernen(db, ADMIN, { gruppeId: GRUPPE.uav, nutzer: "sub-neu" });
    expect(() => seiteLesen(db, wer(), seite.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("Zugriff nennt nur Gruppen, die es gibt", () => {
    const { db, funk } = aufbau();
    expect(() => bereichAendern(db, ADMIN, funk.id, { lesen: [crypto.randomUUID()] })).toThrow(expect.objectContaining({ code: "ungueltig", felder: { lesen: expect.any(String) } }));
    expect(() => bereichAendern(db, ADMIN, funk.id, { schreiben: ["iuk"] })).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(() => bereichAnlegen(db, ADMIN, { name: "X", schreiben: [crypto.randomUUID()] })).toThrow(expect.objectContaining({ code: "ungueltig" }));
  });
});

describe("Gruppen verwalten (WIKI-3)", () => {
  const leer = { status: "ok" as const, people: [] };
  const verzeichnis = { status: "ok" as const, people: [{ userId: "sub-v", name: "Verena Verzeichnis", email: "v@example.org" }] };

  it("nur Modul-Admins; Namen sind eindeutig ohne Rücksicht auf Groß- und Kleinschreibung", () => {
    const db = testDb();
    expect(() => gruppeAnlegen(db, IUK, { name: "Redaktion" })).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(() => gruppenVerwalten(db, IUK)).toThrow(expect.objectContaining({ code: "verboten" }));
    const { id } = gruppeAnlegen(db, ADMIN, { name: "Redaktion" });
    expect(() => gruppeAnlegen(db, ADMIN, { name: "redaktion" })).toThrow(expect.objectContaining({ code: "ungueltig", felder: { name: expect.any(String) } }));
    expect(gruppenVerwalten(db, ADMIN).map((g) => g.name)).toEqual(["Test I&K", "Test UAV", "Redaktion"]);
    expect(gruppenVerwalten(db, ADMIN).find((g) => g.id === id)).toMatchObject({ mitglieder: [], bereiche: 0 });
  });

  it("aufnehmen nur, wen das Wiki oder das Verzeichnis kennt; der Name kommt von dort", () => {
    const db = testDb();
    expect(() => mitgliedHinzufuegen(db, ADMIN, { gruppeId: GRUPPE.uav, nutzer: "sub-erfunden" }, leer)).toThrow(expect.objectContaining({ code: "ungueltig" }));
    expect(mitgliedHinzufuegen(db, ADMIN, { gruppeId: GRUPPE.uav, nutzer: "sub-v" }, verzeichnis)).toEqual({ name: "Verena Verzeichnis" });
    expect(() => mitgliedHinzufuegen(db, IUK, { gruppeId: GRUPPE.uav, nutzer: "sub-v" }, verzeichnis)).toThrow(expect.objectContaining({ code: "verboten" }));
    expect(gruppenVon(db, "sub-v")).toEqual([GRUPPE.uav]);
    expect(gruppenVerwalten(db, ADMIN).find((g) => g.id === GRUPPE.uav)?.mitglieder).toEqual([{ nutzer: "sub-v", name: "Verena Verzeichnis" }]);
  });

  it("eine Gruppe im Zugriff eines Bereichs lässt sich nicht löschen", () => {
    const db = testDb();
    const b = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav] });
    expect(gruppenVerwalten(db, ADMIN).find((g) => g.id === GRUPPE.uav)?.bereiche).toBe(1);
    expect(() => gruppeLoeschen(db, ADMIN, GRUPPE.uav)).toThrow(expect.objectContaining({ code: "ungueltig" }));
    bereichAendern(db, ADMIN, b.id, { lesen: [] });
    gruppeLoeschen(db, ADMIN, GRUPPE.uav);
    expect(gruppenVerwalten(db, ADMIN).map((g) => g.id)).toEqual([GRUPPE.iuk]);
  });
});
