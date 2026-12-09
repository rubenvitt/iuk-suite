import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { lagerorte } from "../../_db/schema";
import { BUNDLAGER_ID, ENTNAHMEBOX_ID, HANDLAGER_ID } from "../konstanten";
import { etikettOrte, etikettOrt } from "./ortEtiketten";

/**
 * DRK-312 — welche Orte eine QR-Karte bekommen.
 *
 * Die Fixture stellt GENAU DIE FAELLE her, die die Menge sonst still falsch
 * machen: ein zweites Lager, ein Schrank unter dem Handlager, ein
 * stillgelegtes Fahrzeug, eine Tasche, eine Einheit ohne zugeordnete Art. Der
 * Handlager selbst kommt aus Migration 0003 und wird NUR benutzt.
 */
let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-lp-ortetiketten-");
  /*
   * Einfuegereihenfolge bewusst GEGEN die erwartete Sortierung (Handlager
   * zuerst, dann alphabetisch): faellt beides zufaellig zusammen, bliebe eine
   * fehlende Sortierung unbemerkt. „Ärztetasche" steht dabei nicht aus Laune
   * da — ohne einen Umlaut am Wortanfang ist `localeCompare(…, "de")` gegen
   * ein blosses `<` nicht zu unterscheiden.
   */
  t.db.insert(lagerorte).values([
    { id: "zzz-mtw", name: "ZZZ MTW", typ: "fahrzeug", kennung: "MS-9",
      aktiv: true, einheitenart: "fahrzeug" },
    { id: "keller", name: "Lager Keller", typ: "lager", kennung: null, aktiv: true },
    { id: "schrank-gf", name: "GF-Schrank", typ: "lager", kennung: null,
      aktiv: true, parentId: HANDLAGER_ID, sortierung: 90 },
    { id: "schrank-1", name: "Schrank 1", typ: "lager", kennung: null,
      aktiv: true, parentId: HANDLAGER_ID, sortierung: 10 },
    { id: "bund-schrank", name: "Bund-Schrank", typ: "lager", kennung: null,
      aktiv: true, parentId: BUNDLAGER_ID, sortierung: 1 },
    { id: "schrank-alt", name: "Altschrank", typ: "lager", kennung: null,
      aktiv: false, parentId: HANDLAGER_ID, sortierung: 5 },
    { id: "alt-elw", name: "ELW alt", typ: "fahrzeug", kennung: "MS-8",
      aktiv: false, einheitenart: "fahrzeug" },
    { id: "tasche-san", name: "Ärztetasche", typ: "fahrzeug", kennung: null,
      aktiv: true, einheitenart: "tasche" },
    { id: "rucksack", name: "Rucksack Betreuung", typ: "fahrzeug", kennung: null,
      aktiv: true, einheitenart: null },
  ]).run();
});

afterEach(() => t.schliessen());

describe("etikettOrte", () => {
  /**
   * IDA-295 — die Schraenke stehen direkt hinter dem Handlager, nach ihrer
   * `sortierung` und nicht nach dem Namen: „GF-Schrank" stuende sonst vor
   * „Schrank 1", in der Verwaltung steht er hinten.
   */
  it("nimmt Handlager, seine aktiven Schraenke, Entnahmebox und jede aktive Einheit — in dieser Reihenfolge", () => {
    expect(etikettOrte(t.db).map((o) => o.id)).toEqual([
      HANDLAGER_ID, "schrank-1", "schrank-gf", BUNDLAGER_ID, "bund-schrank", ENTNAHMEBOX_ID,
      "tasche-san", "rucksack", "zzz-mtw",
    ]);
  });

  /**
   * DRK-417 — DIE BOX IST DIE EINE AUSNAHME VON „KEIN ZWEITES LAGER".
   *
   * ⚠️ DIESE ZUSICHERUNG STEHT NEBEN DER NAECHSTEN, und zwar absichtlich: die
   * beiden sind die zwei Haelften derselben Regel. Ein Ort kommt auf den Bogen,
   * wenn es im Helfer-Ast ein ZIEL gibt, das von ihm handelt. Fuer die Box gibt
   * es eines (`/helfer/box`), fuer „Lager Keller" nicht. Wer die Box ueber den
   * TYP hereinliesse statt ueber ihre Id, holte den Keller mit — und dessen
   * Karte zeigte auf den Bestand des Handlagers.
   */
  // IDA-455 — das Bund-Lager und seine Schränke tragen `bund`, die des Handlagers nicht.
  it("kennzeichnet das Bund-Lager und seine Schränke", () => {
    const orte = etikettOrte(t.db);
    const bund = orte.filter((o) => o.bund).map((o) => o.id);
    expect(bund).toEqual([BUNDLAGER_ID, "bund-schrank"]);
    expect(orte.find((o) => o.id === "bund-schrank")?.schrank).toBe(true);
    expect(orte.find((o) => o.id === BUNDLAGER_ID)?.schrank).toBe(false);
  });

  it("nimmt die Entnahmebox, obwohl sie ein Lager ist", () => {
    expect(etikettOrte(t.db).map((o) => o.id)).toContain(ENTNAHMEBOX_ID);
  });

  /**
   * ⚠️ DER TEUERSTE FEHLER DIESER MENGE WAERE EIN ZWEITES LAGER. Ein
   * `parent_id IS NULL` — die Definition von „eigenstaendig" im Schema — faengt
   * „Lager Keller" mit, und fuer den gibt es im Helfer-Ast keinen Kontext:
   * `/helfer` zeigt den Bestand des HANDLAGERS. Das Etikett fuehrte an einen
   * fremden Bestand, und genau das merkt niemand am Bildschirm.
   */
  it("nimmt KEIN zweites Lager", () => {
    expect(etikettOrte(t.db).map((o) => o.id)).not.toContain("keller");
  });

  /**
   * IDA-295 — seit der Betreiberentscheidung vom 30.10.2026 bekommt jeder
   * Schrank eine Karte; ein stillgelegter nicht, aus demselben Grund wie eine
   * stillgelegte Einheit.
   */
  it("nimmt jeden aktiven Schrank und markiert ihn als Schrank", () => {
    const orte = new Map(etikettOrte(t.db).map((o) => [o.id, o]));
    expect(orte.get("schrank-1")).toMatchObject({ typ: "lager", schrank: true });
    expect(orte.get(HANDLAGER_ID)).toMatchObject({ schrank: false });
    expect(orte.get(ENTNAHMEBOX_ID)).toMatchObject({ schrank: false });
    expect(orte.get("zzz-mtw")).toMatchObject({ schrank: false });
    expect(orte.has("schrank-alt")).toBe(false);
  });

  /**
   * Ein stillgelegtes Fahrzeug ist kein Buchungsziel mehr
   * (`istAktivesFahrzeug`); sein Etikett fuehrte in eine Fahrzeugwahl ohne
   * dieses Fahrzeug.
   */
  it("nimmt keine stillgelegte Einheit", () => {
    expect(etikettOrte(t.db).map((o) => o.id)).not.toContain("alt-elw");
  });

  /**
   * ⚠️ OHNE `kennung` UND `einheitenart` WAEREN ZWEI GLEICHNAMIGE TASCHEN AUF
   * PAPIER NICHT ZU UNTERSCHEIDEN. `lagerorte.name` traegt fuer Einheiten
   * keinen Eindeutigkeitsschluessel — `idx_lagerorte_name_je_parent` steht
   * unter `parent_id IS NOT NULL` und deckt nur die Schraenke.
   */
  it("reicht Kennung und Art durch, damit die Karte eine Beizeile bauen kann", () => {
    const orte = new Map(etikettOrte(t.db).map((o) => [o.id, o]));
    expect(orte.get("zzz-mtw")).toMatchObject({ kennung: "MS-9", einheitenart: "fahrzeug" });
    expect(orte.get("tasche-san")).toMatchObject({ kennung: null, einheitenart: "tasche" });
    // Der Zwischenstand aus Migration 0010 — `null` heisst „noch nicht
    // zugeordnet", nicht „keins von beidem", und wird NICHT geraten.
    expect(orte.get("rucksack")).toMatchObject({ einheitenart: null });
    // Fuer ein Lager ist die Frage gegenstandslos, nicht offen.
    expect(orte.get(HANDLAGER_ID)).toMatchObject({ typ: "lager", einheitenart: null });
  });
});

describe("etikettOrt", () => {
  it("findet ein Etikettenziel", () => {
    expect(etikettOrt(t.db, "zzz-mtw")).toMatchObject({ id: "zzz-mtw", typ: "fahrzeug" });
    expect(etikettOrt(t.db, HANDLAGER_ID)).toMatchObject({ id: HANDLAGER_ID, typ: "lager" });
  });

  /**
   * DIE DREI `null`-FAELLE, und keiner davon ist ein Fehler: eine unbekannte
   * Id, ein stillgelegtes Fahrzeug (das laminierte Kaertchen haengt noch dran)
   * und ein Ort, fuer den es nie ein Etikett gab.
   */
  it.each([
    ["eine unbekannte Id", "gibt-es-nicht"],
    ["ein stillgelegtes Fahrzeug", "alt-elw"],
    ["einen stillgelegten Schrank", "schrank-alt"],
    ["ein zweites Lager", "keller"],
  ])("gibt null fuer %s", (_was, id) => {
    expect(etikettOrt(t.db, id)).toBeNull();
  });

  /**
   * DIE EIGENTLICHE ZUSAGE: Bogen und Weiche sehen DIESELBE Menge. Laufen sie
   * auseinander, wird ein Etikett gedruckt, dessen Adresse die Weiche nicht
   * kennt — oder eine Adresse antwortet, zu der es kein Etikett gibt.
   */
  it("findet genau die Orte, die der Bogen druckt — und keinen mehr", () => {
    for (const o of etikettOrte(t.db)) {
      expect(etikettOrt(t.db, o.id), o.id).not.toBeNull();
    }
    const alle = t.db.select().from(lagerorte).all();
    const gedruckt = new Set(etikettOrte(t.db).map((o) => o.id));
    for (const o of alle.filter((z) => !gedruckt.has(z.id))) {
      expect(etikettOrt(t.db, o.id), o.id).toBeNull();
    }
  });
});
