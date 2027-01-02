import { eq } from "drizzle-orm";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { geraete, lagerorte } from "../../../_db/schema";
import { migrierteTestDb } from "../../../_db/testdb";
import { wartungsstand, type Wartungsstand } from "../../../_lib/wartungsgeraete";
import { DingListe, type DingZeile } from "./DingListe";
import { geraeteSeitenInhalt } from "./page";

// elementeVomTyp: wortgleich aus Task 4 Step 1 uebernommen (bz/page.test.tsx).
function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

const akten = vi.hoisted(() => vi.fn<() => Map<string, string>>());
vi.mock("@/app/m/wartung/_lib/bereitstellung", async (orig) => ({
  ...(await orig<typeof import("@/app/m/wartung/_lib/bereitstellung")>()),
  aktenZuLagerbuch: akten,
}));

const NOW = new Date("2026-08-12T12:00:00Z");
let t: ReturnType<typeof migrierteTestDb>;

/** Was die Liste bekommt. */
const zeilen = (wartung: Wartungsstand | null = null): DingZeile[] => (elementeVomTyp(geraeteSeitenInhalt(t.db, NOW, wartung), DingListe)[0]!.props as { zeilen: DingZeile[] }).zeilen;

function lagerortAnlegen(): void {
  t.db.insert(lagerorte).values({
    id: "lager-1", name: "Lager", typ: "lager", kennung: null, aktiv: true,
  }).run();
}

/**
 * `mtkFaellig` und `ablaufdatum` sind "YYYY-MM-DD"-TEXTE, nicht Date.
 * `null` heißt „kein Datum gepflegt" — genau der Fall, den `keinDatum` deckt.
 */
function geraetAnlegen(werte: {
  id: string;
  typ: "medizin" | "objekt";
  mtkFaellig?: string | null;
  ablaufdatum?: string | null;
  aktiv?: boolean;
}): void {
  t.db.insert(geraete).values({
    id: werte.id, typ: werte.typ, barcode: null, name: `Gerät ${werte.id}`,
    lagerortId: "lager-1", anmerkung: null,
    mtkFaellig: werte.mtkFaellig ?? null,
    beschreibung: null,
    ablaufdatum: werte.ablaufdatum ?? null,
    aktiv: werte.aktiv ?? true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
}

afterEach(() => {
  t?.schliessen();
});

describe("Geräte-Seite", () => {
  /* `ampel` zählt nur, wenn `keinDatum === false` (domain/geraet.ts): eine Pflegelücke ist kein Missstand. */
  it("ein Gerät ohne Datum ist nicht fällig", () => {
    t = migrierteTestDb("lagerbuch-geraete-kein-datum-");
    lagerortAnlegen();
    geraetAnlegen({ id: "g-1", typ: "medizin", mtkFaellig: null });
    geraetAnlegen({ id: "g-2", typ: "objekt", ablaufdatum: null });
    expect(zeilen().map((z) => [z.faellig, z.rot, z.termin])).toEqual([[false, false, "kein MTK-Datum"], [false, false, null]]);
  });

  it("sagt je Klasse, was überfällig ist", () => {
    t = migrierteTestDb("lagerbuch-geraete-mtk-");
    lagerortAnlegen();
    geraetAnlegen({ id: "g-alt", typ: "medizin", mtkFaellig: "2026-08-02" });
    geraetAnlegen({ id: "o-alt", typ: "objekt", ablaufdatum: "2026-08-11" });
    expect(Object.fromEntries(zeilen().map((z) => [z.id, [z.faellig, z.rot, z.termin]]))).toEqual({
      "g-alt": [true, true, "MTK seit 10 Tagen überfällig"],
      "o-alt": [true, true, "seit einem Tag abgelaufen"],
    });
  });

  it("IDA-559: sagt, was die Wartung noch bestätigen muss; ist sie nicht erreichbar, sagt sie nichts", () => {
    t = migrierteTestDb("lagerbuch-geraete-wartung-");
    lagerortAnlegen();
    geraetAnlegen({ id: "neu", typ: "objekt" });
    geraetAnlegen({ id: "da", typ: "medizin" });
    geraetAnlegen({ id: "aus", typ: "objekt", aktiv: false });
    akten.mockReturnValue(new Map([["da", "akte-1"]]));
    expect(Object.fromEntries(zeilen(wartungsstand("geraete", t.db)).map((z) => [z.id, z.hinweis]))).toEqual({ neu: "Wartung muss noch bestätigen", da: null, aus: null });
    akten.mockImplementation(() => { throw new Error("Wartung weg"); });
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(zeilen(wartungsstand("geraete", t.db)).map((z) => z.hinweis)).toEqual([null, null, null]);
    fehler.mockRestore();
  });

  it("nennt den Ort und merkt ein fehlendes Fach nur auf einer Einheit an", () => {
    t = migrierteTestDb("lagerbuch-geraete-ort-");
    lagerortAnlegen();
    t.db.insert(lagerorte).values({ id: "rtw", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" }).run();
    geraetAnlegen({ id: "g-1", typ: "medizin" });
    geraetAnlegen({ id: "g-2", typ: "medizin" });
    t.db.update(geraete).set({ lagerortId: "rtw" }).where(eq(geraete.id, "g-2")).run();
    expect(Object.fromEntries(zeilen().map((z) => [z.id, [z.wo, z.ohneFach, z.imLager]]))).toEqual({
      "g-1": ["Lager", false, true], "g-2": ["RTW 1, ohne Fach", true, false],
    });
  });
});
