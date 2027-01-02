import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lagerorte, o2Flaschen, o2Messungen } from "../../../_db/schema";
import { migrierteTestDb } from "../../../_db/testdb";
import { DingListe, type DingZeile } from "../geraete/DingListe";
import { wartungsstand, type Wartungsstand } from "../../../_lib/wartungsgeraete";
import { sauerstoffSeitenInhalt } from "./page";

const akten = vi.hoisted(() => vi.fn<() => Map<string, string>>());
vi.mock("@/app/m/wartung/_lib/bereitstellung", () => ({ aktenZuLagerbuch: akten, wartungsgeraeteAufFahrzeug: () => [] }));

// elementeVomTyp: wortgleich aus Task 4 Step 1 uebernommen (bz/page.test.tsx).
function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

let t: ReturnType<typeof migrierteTestDb>;

/** Was die Liste bekommt. */
const zeilen = (wartung?: Wartungsstand): DingZeile[] => (elementeVomTyp(sauerstoffSeitenInhalt(t.db, wartung), DingListe)[0]!.props as { zeilen: DingZeile[] }).zeilen;

function lagerortAnlegen(): void {
  t.db.insert(lagerorte).values({
    id: "lager-1", name: "Lager", typ: "lager", kennung: null, aktiv: true,
  }).run();
}

function flascheAnlegen(id: string, aktiv = true): void {
  t.db.insert(o2Flaschen).values({
    id, name: `Flasche ${id}`, lagerortId: "lager-1",
    groesseLiter: 10, nennfuelldruckBar: 200, aktiv,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
}

function messungAnlegen(id: string, flascheId: string, druckBar: number): void {
  t.db.insert(o2Messungen).values({
    id, flascheId, ts: new Date("2026-08-01T12:00:00Z"),
    druckBar, quelleTyp: "oidc", quelleId: "sub-test", kommentar: null,
  }).run();
}

afterEach(() => {
  t?.schliessen();
});

describe("Sauerstoff-Seite", () => {
  /* `status: null` heißt keine Messung, nicht 0 % (lesepfade/o2.ts): kein erfundener Wechsel. */
  it("eine ungemessene Flasche ist zu messen, nicht zu wechseln", () => {
    t = migrierteTestDb("lagerbuch-o2-ungemessen-");
    lagerortAnlegen();
    flascheAnlegen("f-1");
    expect(zeilen()[0]).toMatchObject({ faellig: false, rot: false, druck: { bar: null, prozent: 0, wechseln: false } });
  });

  it("eine Flasche unter der Grenze ist zu wechseln", () => {
    t = migrierteTestDb("lagerbuch-o2-niedrig-");
    lagerortAnlegen();
    flascheAnlegen("f-1");
    messungAnlegen("m-1", "f-1", 20);   // 10 % von 200 bar
    expect(zeilen()[0]).toMatchObject({ faellig: true, druck: { bar: 20, prozent: 10, wechseln: true, abBar: 50 } });
  });

  it("IDA-559: sagt, welche Flasche die Wartung noch bestätigen muss; eine gleichnamige ID bei den Geräten zählt nicht", () => {
    t = migrierteTestDb("lagerbuch-o2-wartung-");
    lagerortAnlegen();
    flascheAnlegen("f-1");
    flascheAnlegen("f-2");
    flascheAnlegen("f-aus", false);
    akten.mockReturnValue(new Map([["f-1", "akte-geraet"], ["o2:f-2", "akte-2"]]));
    const stand = wartungsstand("sauerstoff", t.db)!;
    expect(stand).toEqual({ akten: new Map([["f-2", "akte-2"]]), offen: new Set(["f-1"]) });
    expect(Object.fromEntries(zeilen(stand).map((z) => [z.id, z.hinweis]))).toEqual({ "f-1": "Wartung muss noch bestätigen", "f-2": null, "f-aus": null });
  });

  it("reicht eine Flasche außer Dienst als solche durch", () => {
    t = migrierteTestDb("lagerbuch-o2-inaktiv-");
    lagerortAnlegen();
    flascheAnlegen("f-alt", false);
    expect(zeilen()[0]).toMatchObject({ aktiv: false, wo: "Lager, außer Dienst" });
  });
});
