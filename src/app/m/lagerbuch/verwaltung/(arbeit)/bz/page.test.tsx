import { eq } from "drizzle-orm";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { bzGeraete, bzKontrollen, lagerorte } from "../../../_db/schema";
import { migrierteTestDb } from "../../../_db/testdb";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { DingListe, type DingZeile } from "../geraete/DingListe";
import type { Wartungsstand } from "../../../_lib/wartungsgeraete";
import { bzSeitenInhalt } from "./page";

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

const NOW = new Date("2026-08-12T12:00:00Z");

let t: ReturnType<typeof migrierteTestDb>;

/** Was die Liste bekommt. */
const zeilen = (wartung?: Wartungsstand): DingZeile[] => (elementeVomTyp(bzSeitenInhalt(t.db, NOW, wartung), DingListe)[0]!.props as { zeilen: DingZeile[] }).zeilen;

/** Ein Lagerort ist Pflicht — bzGeraete.lagerortId ist ein Fremdschlüssel. */
function lagerortAnlegen(): void {
  t.db.insert(lagerorte).values({
    id: "lager-1", name: "Lager", typ: "lager", kennung: null, aktiv: true,
  }).run();
}

function bzGeraetAnlegen(id: string, aktiv = true): void {
  t.db.insert(bzGeraete).values({
    id, barcode: null, name: `Messgerät ${id}`, lagerortId: "lager-1",
    streifenLot: null,
    level1Label: null, level1Min: null, level1Max: null,
    level2Label: null, level2Min: null, level2Max: null,
    aktiv, createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
}

/** Eine Kontrolle mit Batteriewechsel — das Ereignis, aus dem die Ø-Rechnung lebt. */
function wechselAnlegen(id: string, geraetId: string, ts: Date): void {
  t.db.insert(bzKontrollen).values({
    id, geraetId, ts, quelleTyp: "oidc", quelleId: "sub-test",
    level1Wert: null, level1ImBereich: null,
    level2Wert: null, level2ImBereich: null,
    kompresseVerfall: null, sticks: 0, lanzetten: 0,
    batterieGewechselt: true, kommentar: null,
    bestanden: true, refSnapshot: null,
  }).run();
}

afterEach(() => {
  t?.schliessen();
});

describe("Blutzucker-Seite", () => {
  const akku = () => (elementeVomTyp(bzSeitenInhalt(t.db, NOW), SeitenKopf)[0]!.props as { beschreibung?: string }).beschreibung;

  it("sagt erst ab zwei Wechseln, wie lange ein Akku hält", () => {
    t = migrierteTestDb("lagerbuch-bz-akku-");
    lagerortAnlegen();
    bzGeraetAnlegen("bz-1");
    wechselAnlegen("k-1", "bz-1", new Date("2026-06-01T12:00:00Z"));
    expect(akku()).toBeUndefined();
    wechselAnlegen("k-2", "bz-1", new Date("2026-07-01T12:00:00Z"));
    expect(akku()).toBe("Ein Akku hält im Schnitt 30 Tage");
  });

  /*
   * DIE FALLE DIESER SEITE (domain/bz.ts): `nieGeprueft: true` liefert `ampel: "rot"` bei
   * `ueberfaellig: false`. Wer nur `ueberfaellig` fragt, meldet das schlechteste Gerät als unauffällig.
   */
  it("ein nie geprüftes Gerät ist fällig und steht zuoberst", () => {
    t = migrierteTestDb("lagerbuch-bz-nie-");
    lagerortAnlegen();
    bzGeraetAnlegen("bz-neu");
    expect(zeilen()).toEqual([expect.objectContaining({
      id: "bz-neu", faellig: true, rot: true, rang: -99_999, termin: "noch nie geprüft", zuletzt: null,
      kontrolle: "/verwaltung/bz/bz-neu/kontrolle",
    })]);
  });

  it("IDA-559: nennt die fehlende Bestätigung neben dem Hinweis zum Gerät", () => {
    t = migrierteTestDb("lagerbuch-bz-wartung-");
    lagerortAnlegen();
    bzGeraetAnlegen("bz-1");
    bzGeraetAnlegen("bz-2");
    t.db.update(bzGeraete).set({ beachtungHinweis: "Display flackert" }).where(eq(bzGeraete.id, "bz-1")).run();
    const stand = { akten: new Map(), offen: new Set(["bz-1", "bz-2"]) };
    expect(Object.fromEntries(zeilen(stand).map((z) => [z.id, z.hinweis]))).toEqual({ "bz-1": "Display flackert, Wartung muss noch bestätigen", "bz-2": "Wartung muss noch bestätigen" });
    expect(zeilen().map((z) => z.hinweis)).toEqual(expect.arrayContaining(["Display flackert", null]));
  });

  it("reicht ein Gerät außer Dienst als solches durch", () => {
    t = migrierteTestDb("lagerbuch-bz-inaktiv-");
    lagerortAnlegen();
    bzGeraetAnlegen("bz-alt", false);
    expect(zeilen()[0]).toMatchObject({ aktiv: false, wo: "Lager, außer Dienst" });
  });
});
