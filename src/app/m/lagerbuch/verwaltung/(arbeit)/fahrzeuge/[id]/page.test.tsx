// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { Button } from "antd";
import { eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  mount,
  query,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import {
  artikel,
  buchungen,
  chargen,
  fahrzeugTemplates,
  lagerorte,
  lagerortVerfall,
  o2Flaschen,
  o2Messungen,
  sollPositionen,
} from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import { HANDLAGER_ID } from "../../../../_lib/konstanten";
import {
  fahrzeugUebersicht,
  sollFuerFahrzeug,
} from "../../../../_lib/lesepfade/fahrzeuge";
import { verfallFuerLagerort } from "../../../../_lib/lesepfade/verfall";
import { Kachel } from "../../../../_ui/Kachel";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { FahrzeugAktivToggle } from "./FahrzeugAktivToggle";
import { FachplanWahl } from "./FachplanWahl";
import { SollEditor } from "./SollEditor";
import { TemplateVerknuepfung } from "./TemplateVerknuepfung";
import { VerfallEditor } from "./VerfallEditor";
import { PlombenEditor } from "./PlombenEditor";
import { FahrzeugReiter } from "./FahrzeugReiter";
import { WeitereAktionen } from "./WeitereAktionen";
import { CheckDurchfuehrenKnopf } from "../CheckDurchfuehrenKnopf";
import { ChecklisteKnopf } from "../ChecklisteKnopf";
import { AufladenDialog } from "./AufladenDialog";
import { SauerstoffAmFahrzeug } from "./SauerstoffAmFahrzeug";
import { renderToStaticMarkup } from "react-dom/server";
import FahrzeugBlatt, { dynamic, fahrzeugInhalt, verfallKennzahlen, WartungsgeraeteImFach } from "./page";

const mocks = vi.hoisted(() => ({
  setAktiv: vi.fn(),
  pruefen: vi.fn(),
  loeschen: vi.fn(),
  deaktivieren: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

vi.mock("../../../../_actions/fahrzeuge", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../../../_actions/fahrzeuge")>();
  return {
    ...original,
    setFahrzeugAktiv: (...args: unknown[]) => mocks.setAktiv(...args),
  };
});

vi.mock("../../../../_actions/loeschen", () => ({
  pruefeLoeschbar: (...args: unknown[]) => mocks.pruefen(...args),
  loescheElement: (...args: unknown[]) => mocks.loeschen(...args),
  deaktiviereElement: (...args: unknown[]) => mocks.deaktivieren(...args),
}));

const JETZT = new Date("2026-08-07T12:00:00Z");
const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

let t: TestDb;

/**
 * Sucht Elemente eines Typs im gerenderten Baum — ÜBER ALLE PROPS, nicht nur
 * über `children`: seit IDA-232 stehen die Inseln in den Reitern
 * (`FahrzeugReiter`, Prop `reiter[].inhalt`) und die Kopfaktionen in
 * `SeitenKopf.aktionen`.
 */
function elementeVomTyp(
  wert: unknown,
  typ: unknown,
): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (isValidElement(wert)) {
    const treffer = wert.type === typ
      ? [wert as ReactElement<Record<string, unknown>>]
      : [];
    return [...treffer, ...elementeVomTyp(wert.props, typ)];
  }
  if (wert !== null && typeof wert === "object" && Object.getPrototypeOf(wert) === Object.prototype) {
    return Object.values(wert).flatMap((kind) => elementeVomTyp(kind, typ));
  }
  return [];
}

function kachelDaten(wert: ReactNode): {
  zahl: unknown;
  beschriftung: unknown;
  ton: unknown;
}[] {
  return elementeVomTyp(wert, Kachel).map((kachel) => ({
    zahl: kachel.props.zahl,
    beschriftung: kachel.props.beschriftung,
    ton: kachel.props.ton,
  }));
}

function kachelZiele(wert: ReactNode): unknown[] {
  return elementeVomTyp(wert, Kachel).map((kachel) => kachel.props.href);
}

/** Setzt den gemeldeten Verfall EINES Artikels auf fz-1 — ohne Schreibpfad,
 *  damit der Test die Anzeige prüft und nicht die Action. */
function verfallSetzenImTest(artikelId: string, monat: string): void {
  t.db.update(lagerortVerfall)
    .set({ verfall: monat })
    .where(eq(lagerortVerfall.artikelId, artikelId))
    .run();
}

function textVon(wert: ReactNode): string {
  if (wert === null || wert === undefined || typeof wert === "boolean") return "";
  if (typeof wert === "string" || typeof wert === "number") return String(wert);
  if (Array.isArray(wert)) return wert.map(textVon).join("");
  if (!isValidElement(wert)) return "";
  return textVon((wert.props as { children?: ReactNode }).children);
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (wert === null || typeof wert === "string" || typeof wert === "boolean") return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (
    typeof wert !== "object"
    || wert instanceof Date
    || isValidElement(wert)
    || Object.getPrototypeOf(wert) !== Object.prototype
  ) return false;
  return Reflect.ownKeys(wert).every((schluessel) =>
    typeof schluessel === "string"
    && istRekursivJsonSicher((wert as Record<string, unknown>)[schluessel]));
}

async function warte(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 20; versuch += 1) {
    if (pruefen()) return;
    await act(async () => {
      await new Promise((fertig) => setTimeout(fertig, 0));
    });
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

function hostKnopf(text: string): HTMLButtonElement {
  const treffer = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => (button.textContent ?? "").includes(text));
  if (!treffer) throw new Error(`Knopf nicht gefunden: ${text}`);
  return treffer;
}

async function portalFuellen(selector: string, wert: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error(`Kein value-Setter für ${selector}`);
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function artikelAnlegen(
  id: string,
  name: string,
  fach: string,
  aktiv = true,
): void {
  t.db.insert(artikel).values({
    id,
    name,
    einheit: "Stk",
    fach,
    mindestbestand: 0,
    aktiv,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
}

beforeEach(() => {
  vi.stubEnv("LAGERBUCH_VERFALL_ROT_TAGE", "31");
  vi.stubEnv("LAGERBUCH_VERFALL_GELB_TAGE", "56");
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getComputedStyleOhnePseudo(element));
  mocks.setAktiv.mockResolvedValue({ ok: true });
  mocks.pruefen.mockResolvedValue({ ok: true, wert: { loeschbar: true } });
  mocks.loeschen.mockResolvedValue({ ok: true });
  mocks.deaktivieren.mockResolvedValue({ ok: true });

  t = migrierteTestDb("lagerbuch-fahrzeug-detail-");
  t.db.insert(fahrzeugTemplates).values([
    {
      id: "tpl-inaktiv",
      name: "Alte RTW-Vorlage",
      aktiv: false,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      id: "tpl-aktiv",
      name: "Aktive Alternative",
      aktiv: true,
      createdAt: new Date("2026-02-01T00:00:00Z"),
    },
  ]).run();
  t.db.insert(lagerorte).values({
    id: "fz-1",
    name: "RTW 1",
    typ: "fahrzeug",
    kennung: "UE-RK 1234",
    aktiv: true,
    templateId: "tpl-inaktiv",
  }).run();
  artikelAnlegen("a1", "Mullbinde", "C2");
  artikelAnlegen("a2", "Kompressen", "C3");
  artikelAnlegen("a3", "Dreiecktuch", "D1");
  artikelAnlegen("a-inaktiv", "Altartikel", "Z9", false);
  t.db.insert(sollPositionen).values([
    {
      id: "p-b",
      fahrzeugId: "fz-1",
      fachLabel: "Fach B",
      sort: 2,
      artikelId: "a1",
      soll: 2,
    },
    {
      id: "p-a",
      fahrzeugId: "fz-1",
      fachLabel: "Fach A",
      sort: 1,
      artikelId: "a1",
      soll: 3,
    },
    {
      id: "p-grabstein",
      fahrzeugId: "fz-1",
      fachLabel: "Fach X",
      sort: 0,
      artikelId: "a2",
      soll: 4,
      entfernt: true,
    },
    {
      id: "p-c",
      fahrzeugId: "fz-1",
      fachLabel: "Fach C",
      sort: 0,
      artikelId: "a3",
      soll: 1,
    },
  ]).run();
  t.db.insert(chargen).values({
    id: "charge-a1",
    artikelId: "a1",
    chargenNr: "LOT-1",
    verfall: "2030-01",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  }).run();
  t.db.insert(buchungen).values([
    {
      id: "bestand-handlager",
      ts: JETZT,
      typ: "zugang",
      artikelId: "a1",
      chargeId: "charge-a1",
      lagerortId: HANDLAGER_ID,
      menge: 7,
      quelleTyp: "system",
      quelleId: "test",
    },
    {
      id: "bestand-fahrzeug",
      ts: JETZT,
      typ: "zugang",
      artikelId: "a1",
      chargeId: "charge-a1",
      lagerortId: "fz-1",
      menge: 2,
      quelleTyp: "system",
      quelleId: "test",
    },
  ]).run();
  t.db.insert(lagerortVerfall).values([
    {
      id: "verfall-a1",
      lagerortId: "fz-1",
      artikelId: "a1",
      verfall: "2025-01",
      erfasstAt: new Date("2026-08-01T00:00:00Z"),
      quelleTyp: "system",
      quelleId: "test",
    },
    {
      id: "verfall-grabstein",
      lagerortId: "fz-1",
      artikelId: "a2",
      verfall: "2024-01",
      erfasstAt: new Date("2026-08-01T00:00:00Z"),
      quelleTyp: "system",
      quelleId: "test",
    },
    {
      id: "verfall-a3",
      lagerortId: "fz-1",
      artikelId: "a3",
      verfall: "2028-12",
      erfasstAt: new Date("2026-08-01T00:00:00Z"),
      quelleTyp: "system",
      quelleId: "test",
    },
  ]).run();
});

afterEach(async () => {
  await unmount();
  t.schliessen();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Fahrzeugblatt als Server Component", () => {
  it("ist dynamisch, Next-16-kompatibel und besitzt den aeusseren Rueckweg", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(FahrzeugBlatt).toBeTypeOf("function");
    const seite = fahrzeugInhalt(t.db, "fz-1", JETZT);
    const [kopf] = elementeVomTyp(seite, SeitenKopf);
    const zurueck = (kopf.props as {
      zurueck?: { titel: string; href: string };
    }).zurueck;
    // DRK-309: Die BESCHRIFTUNG nennt beide Arten, der `href` bleibt — er
    // steht in Zugangs-Codes, auf gedruckten Kärtchen und in älteren Notizen.
    expect(zurueck).toEqual({
      titel: "Fahrzeuge und Taschen", href: "/verwaltung/fahrzeuge",
    });
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/fahrzeuge/[id]/page.tsx",
      "utf8",
    );
    expect(quelle).not.toContain('href="/m/lagerbuch/verwaltung/fahrzeuge"');
  });

  it("liefert fuer unbekannte und typfremde bekannte IDs notFound", () => {
    expect(() => fahrzeugInhalt(t.db, "fehlt", JETZT)).toThrow("NEXT_NOT_FOUND");
    expect(() => fahrzeugInhalt(t.db, HANDLAGER_ID, JETZT)).toThrow("NEXT_NOT_FOUND");
  });

  it("zählt nur aktive Sollpositionen und ihre Fächer in den vier KPIs", () => {
    const kacheln = kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT));
    expect(kacheln).toHaveLength(4);
    expect(kacheln).toEqual([
      { zahl: 3, beschriftung: "Soll-Positionen", ton: undefined },
      { zahl: 3, beschriftung: "Fächer", ton: undefined },
      // a1 (2025-01) und a2 (2024-01) sind abgelaufen, a3 (2028-12) ist grün.
      // ⚠️ a2 steht auf fz-1 nur als Grabstein — seine Meldung zählt in der
      // WARNZAHL trotzdem mit, weil die Fahrzeugliste sie ebenfalls zählt.
      // Beide Soll-Artikel (a1, a3) tragen eine Angabe, die Erfassung ist also
      // vollständig — deshalb darf die leere Kachel Entwarnung geben.
      { zahl: 2, beschriftung: "abgelaufen", ton: "rot" },
      { zahl: 0, beschriftung: "läuft ab", ton: "ok" },
    ]);
  });

  /**
   * ⚠️ DER FALL, DER DEN SPLIT ERST PRÜFT (DRK-340): rot UND NOCH NICHT
   * ABGELAUFEN. Eine Aufteilung über `statusTon` statt über `abgelaufen`
   * besteht jeden anderen Test im Seed — a1 ist abgelaufen und damit ohnehin
   * rot. Erst diese Meldung trennt die beiden Rechnungen: sie gehört nach
   * rechts, ein Ton-Split zählte sie links und widerspräche der Fahrzeugliste.
   */
  it("zählt eine rote, noch nicht abgelaufene Meldung als „läuft ab“", () => {
    // 2026-08 endet am 31.08. — 25 Tage nach JETZT, also innerhalb der 31
    // roten Tage und trotzdem in der Zukunft.
    verfallSetzenImTest("a1", "2026-08");
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT))).toEqual([
      { zahl: 3, beschriftung: "Soll-Positionen", ton: undefined },
      { zahl: 3, beschriftung: "Fächer", ton: undefined },
      // Die 1 links ist a2 (Grabstein, 2024-01) — a1 ist nach links NICHT
      // gewandert, obwohl es rot ist.
      { zahl: 1, beschriftung: "abgelaufen", ton: "rot" },
      { zahl: 1, beschriftung: "läuft ab", ton: "gelb" },
    ]);
  });

  it("zählt eine gelbe Meldung ebenfalls als „läuft ab“", () => {
    // 2026-09 endet am 30.09. — 54 Tage nach JETZT, zwischen rot (31) und
    // gelb (56).
    verfallSetzenImTest("a1", "2026-09");
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT)).slice(2)).toEqual([
      { zahl: 1, beschriftung: "abgelaufen", ton: "rot" },
      { zahl: 1, beschriftung: "läuft ab", ton: "gelb" },
    ]);
  });

  it("zählt abgelaufen und bald ablaufend überschneidungsfrei", () => {
    verfallSetzenImTest("a3", "2026-09");
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT)).slice(2)).toEqual([
      // a1 und a2 abgelaufen, a3 gelb.
      { zahl: 2, beschriftung: "abgelaufen", ton: "rot" },
      { zahl: 1, beschriftung: "läuft ab", ton: "gelb" },
    ]);
  });

  /**
   * ⚠️ ZWEI NULLEN SIND NOCH KEINE ENTWARNUNG, solange nicht jeder Soll-Artikel
   * angesehen wurde — dieselbe Zurückhaltung, mit der die Fahrzeugliste ihr
   * „im grünen Bereich" gatet. Eine grüne Kante widerspräche der Liste
   * daneben, die für dasselbe Fahrzeug „1 von 2 erfasst" zeigt.
   */
  it("gibt ohne vollständige Erfassung keine grüne Entwarnung", () => {
    // BEIDE abgelaufenen Meldungen weg — sonst stünde links eine 1 und der
    // Fall prüfte nicht mehr, was sein Name sagt. Übrig bleibt a3 (grün):
    // erfasst 1 von 2, also unvollständig.
    t.db.delete(lagerortVerfall)
      .where(inArray(lagerortVerfall.id, ["verfall-a1", "verfall-grabstein"])).run();
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT)).slice(2)).toEqual([
      { zahl: 0, beschriftung: "abgelaufen", ton: undefined },
      { zahl: 0, beschriftung: "läuft ab", ton: undefined },
    ]);
  });

  it("gibt einem Fahrzeug ganz ohne Soll keine Entwarnung", () => {
    t.db.delete(sollPositionen).where(eq(sollPositionen.fahrzeugId, "fz-1")).run();
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT))).toEqual([
      { zahl: 0, beschriftung: "Soll-Positionen", ton: undefined },
      { zahl: 0, beschriftung: "Fächer", ton: undefined },
      // ⚠️ DIE MELDUNGEN BLEIBEN GEZÄHLT, auch ohne Soll — die Liste zählt sie
      // ebenfalls, und die Verfallsseite zeigt sie. Nur die ENTWARNUNG entfällt:
      // „null von null" wäre eine Aussage über nichts.
      { zahl: 2, beschriftung: "abgelaufen", ton: "rot" },
      { zahl: 0, beschriftung: "läuft ab", ton: undefined },
    ]);
  });

  /**
   * ⚠️ DIE WARNZAHLEN FOLGEN DEN MELDUNGEN, DIE ERFASSUNG DEM SOLL — und
   * `verfall-grabstein` ist genau der Fall, der beides trennt. Die Meldung sitzt
   * auf a2, und a2 hat auf fz-1 nur eine ENTFERNTE Position. Sie zählt trotzdem
   * links mit, weil die Fahrzeugliste sie zählt; in der Erfassung taucht sie
   * NICHT auf, sonst meldete das Fahrzeug „3 von 2 erfasst".
   */
  it("zählt die Meldung zu einem Grabstein in der Warnzahl, nicht in der Erfassung", () => {
    const kennzahlen = verfallKennzahlen(
      sollFuerFahrzeug(t.db, "fz-1"),
      verfallFuerLagerort(t.db, "fz-1", JETZT),
    );
    expect(kennzahlen).toEqual({
      abgelaufen: 2, warnend: 0, erfasst: 2, sollArtikel: 2,
    });
  });

  /**
   * ⚠️ DER PARITÄTSTEST — AKZEPTANZKRITERIUM 2 ALS AUSFÜHRBARE PRÜFUNG.
   *
   * „Die Aussage widerspricht der Fahrzeugliste nicht" ist bis hierher ein Satz
   * in einem Kommentar; hier ist er eine Rechnung. Beide Flächen lesen dieselbe
   * Datenbank, also MÜSSEN alle vier Zahlen übereinstimmen — und zwar auf einem
   * Fahrzeug, dessen Meldungen NICHT deckungsgleich mit seinem Soll sind, sonst
   * beweist der Vergleich nichts.
   *
   * Dieser Test hätte den ersten Anlauf gefangen: der filterte die Warnzahlen
   * aufs aktive Soll und hätte hier 1 gegen 2 gestellt.
   */
  it("nennt dieselben vier Zahlen wie die Fahrzeugliste eine Ebene darüber", () => {
    const zeile = fahrzeugUebersicht(t.db, JETZT).find((z) => z.id === "fz-1")!;
    const kennzahlen = verfallKennzahlen(
      sollFuerFahrzeug(t.db, "fz-1"),
      verfallFuerLagerort(t.db, "fz-1", JETZT),
    );
    expect(kennzahlen).toEqual({
      abgelaufen: zeile.verfallAbgelaufen,
      warnend: zeile.verfallWarnend,
      erfasst: zeile.verfallErfasst,
      sollArtikel: zeile.verfallSollArtikel,
    });
    // Die Gegenprobe zum Vergleich selbst: stimmten beide Seiten nur deshalb
    // überein, weil Meldungen und Soll dieselbe Menge sind, wäre er wertlos.
    expect(kennzahlen.abgelaufen).toBeGreaterThan(kennzahlen.sollArtikel - 1);
    expect(verfallFuerLagerort(t.db, "fz-1", JETZT).size)
      .toBeGreaterThan(kennzahlen.sollArtikel);
  });

  it("reicht die echte SollZeile samt geteiltem Fahrzeugbestand an den Editor", () => {
    const [editor] = elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), SollEditor);
    const props = editor.props as React.ComponentProps<typeof SollEditor>;
    expect(props.positionen.map((position) => position.id)).toEqual([
      "p-a",
      "p-b",
      "p-c",
      "p-grabstein",
    ]);
    expect(props.positionen.filter((position) => position.artikelId === "a1").map((position) => ({
      handlagerFach: position.handlagerFach,
      fahrzeugBestand: position.fahrzeugBestand,
      handlagerBestand: position.handlagerBestand,
    }))).toEqual([
      { handlagerFach: "C2", fahrzeugBestand: 2, handlagerBestand: 7 },
      { handlagerFach: "C2", fahrzeugBestand: 2, handlagerBestand: 7 },
    ]);
    expect(props.positionen.some((position) => "ist" in position)).toBe(false);
    expect(props.artikel.map((eintrag) => eintrag.id)).toEqual(["a1", "a2", "a3"]);
  });

  it("baut je aktivem Artikel genau eine Verfallszeile mit allen Faechertexten", () => {
    const [editor] = elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), VerfallEditor);
    const props = editor.props as React.ComponentProps<typeof VerfallEditor>;
    expect(props.eintraege).toEqual([
      {
        artikelId: "a1",
        artikelName: "Mullbinde",
        fachText: "Fach A · Fach B",
        verfall: "2025-01",
        statusTon: "rot",
        statusText: expect.any(String),
        // IDA-232: aus der Quelle — 2025-01 ist abgelaufen.
        abgelaufen: true,
        // DRK-303: Obergrenze und Auswahl des Aussondern-Dialogs.
        // ⚠️ `verfall` (2025-01) und der Verfall der CHARGE (2030-01) gehen hier
        // auseinander — genau dafuer gibt es `lagerort_verfall`: am Fahrzeug ist
        // die Charge oft geraten, massgeblich ist, was auf der Packung steht.
        bestand: 2,
        // IDA-232: die SUMME beider Fächer (3 + 2), wie „unter Soll" in der
        // Fahrzeugliste rechnet.
        soll: 5,
        einheit: "Stk",
        chargen: [
          { id: "charge-a1", chargenNr: "LOT-1", verfall: "2030-01", rest: 2 },
        ],
      },
      {
        artikelId: "a3",
        artikelName: "Dreiecktuch",
        fachText: "Fach C",
        verfall: "2028-12",
        statusTon: "ok",
        statusText: expect.any(String),
        abgelaufen: false,
        bestand: 0,
        soll: 1,
        einheit: "Stk",
        chargen: [],
      },
    ]);
    expect(props.eintraege.some((eintrag) => eintrag.artikelId === "a2")).toBe(false);
  });

  it("benennt die inaktive aktuelle Vorlage und liefert nur andere aktive Alternativen", () => {
    const [template] = elementeVomTyp(
      fahrzeugInhalt(t.db, "fz-1", JETZT),
      TemplateVerknuepfung,
    );
    expect(template.props).toEqual({
      fahrzeugId: "fz-1",
      aktuelleVorlage: { id: "tpl-inaktiv", name: "Alte RTW-Vorlage" },
      vorlagen: [{ id: "tpl-aktiv", name: "Aktive Alternative" }],
      hatPositionen: true,
      // DRK-309: `einheitenart` reist mit — „Vorlage aus dieser Einheit
      // erstellen" faellt auf das neutrale Wort, weil die Fixture den
      // Zwischenstand traegt. Ohne die Prop stuende dort wieder „Fahrzeug".
      einheitenart: null,
    });
  });

  it("laesst eine aktive aktuelle Vorlage in der Liste, damit das Feld sie zeigen kann", () => {
    t.db.update(lagerorte).set({ templateId: "tpl-aktiv" }).where(eq(lagerorte.id, "fz-1")).run();
    const [template] = elementeVomTyp(
      fahrzeugInhalt(t.db, "fz-1", JETZT),
      TemplateVerknuepfung,
    );
    expect(template.props.aktuelleVorlage).toEqual({ id: "tpl-aktiv", name: "Aktive Alternative" });
    expect(template.props.vorlagen).toEqual([{ id: "tpl-aktiv", name: "Aktive Alternative" }]);
  });

  it("ordnet die Reiter und sendet nur JSON-sichere Inselprops", () => {
    const seite = fahrzeugInhalt(t.db, "fz-1", JETZT);
    // IDA-232: Tagesgeschäft vor Einrichtung — der erste Reiter ist der
    // Startreiter. Die Zahl hinter „Soll" ist die der aktiven Positionen,
    // hinter „Bestand & Verfall" dieselbe wie die Kachel „abgelaufen".
    const [reiter] = elementeVomTyp(seite, FahrzeugReiter);
    const eintraege = (reiter.props as React.ComponentProps<typeof FahrzeugReiter>).reiter;
    expect(eintraege.map(({ schluessel, titel, zusatz }) => ({ schluessel, titel, zusatz })))
      .toEqual([
        { schluessel: "bestand", titel: "Bestand & Verfall", zusatz: "2 abgelaufen" },
        // Keine Flasche an der Einheit — der Reiter steht, ohne Zahl.
        { schluessel: "sauerstoff", titel: "Sauerstoff", zusatz: undefined },
        { schluessel: "soll", titel: "Soll", zusatz: "3" },
        // Keine Plombe angelegt — dann auch keine Zahl.
        { schluessel: "plomben", titel: "Plomben", zusatz: undefined },
        { schluessel: "einstellungen", titel: "Einstellungen", zusatz: undefined },
      ]);
    // Die Einrichtung steht im Reiter „Einstellungen", nicht mehr auf der Seite.
    const einstellungen = eintraege.find((eintrag) => eintrag.schluessel === "einstellungen")!;
    expect(elementeVomTyp(einstellungen.inhalt, "h2").map((ueberschrift) => textVon(ueberschrift)))
      .toEqual(["Art", "Vorlage", "Fachplan", "Versorgt aus", "Status"]);  // IDA-450: "Versorgt aus", sobald es das Bund-Lager gibt
    expect(elementeVomTyp(einstellungen.inhalt, TemplateVerknuepfung)).toHaveLength(1);
    expect(elementeVomTyp(einstellungen.inhalt, FahrzeugAktivToggle)).toHaveLength(1);

    for (const [typ, name] of [
      [SollEditor, "SollEditor"],
      [TemplateVerknuepfung, "TemplateVerknuepfung"],
      [VerfallEditor, "VerfallEditor"],
      [PlombenEditor, "PlombenEditor"],
      [SauerstoffAmFahrzeug, "SauerstoffAmFahrzeug"],
      [FachplanWahl, "FachplanWahl"],
    ] as const) {
      const [insel] = elementeVomTyp(seite, typ);
      expect(istRekursivJsonSicher(insel.props), name).toBe(true);
    }

    const [kopf] = elementeVomTyp(seite, SeitenKopf);
    // IDA-232: Stilllegen und Löschen stehen NICHT mehr im Kopf.
    expect(elementeVomTyp(kopf.props.aktionen, FahrzeugAktivToggle)).toHaveLength(0);
    const [toggle] = elementeVomTyp(seite, FahrzeugAktivToggle);
    // DRK-309: `einheitenart` reist mit — die Rückfrage vor dem Löschen nennt
    // dieselbe Art wie der Chip in der Kopfzeile. `null` ist hier der
    // Zwischenstand, den die Fixture nicht setzt.
    expect(toggle.props)
      .toEqual({ id: "fz-1", name: "RTW 1", aktiv: true, einheitenart: null });
    expect(istRekursivJsonSicher(toggle.props)).toBe(true);
  });
});

describe("Fahrzeugblatt — Kopf und Kacheln (IDA-232)", () => {
  it("trägt an einer aktiven Einheit EINE Hauptaktion, das Aufladen und das Menü", () => {
    const [kopf] = elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), SeitenKopf);
    const aktionen = kopf.props.aktionen;
    const [check] = elementeVomTyp(aktionen, CheckDurchfuehrenKnopf);
    expect(check.props).toEqual({ fahrzeugId: "fz-1", beschriftung: "Check durchführen", primaer: true });
    // Der Einstieg in die Zählseite: neutral, ein Anker mit `href`, kein `size`.
    const zaehlen = elementeVomTyp(aktionen, Button).find((k) => textVon(k.props.children as ReactNode) === "Zählen");
    expect(zaehlen?.props.href).toBe("/verwaltung/fahrzeuge/fz-1/zaehlen");
    expect(zaehlen?.props.type).toBeUndefined();
    expect(zaehlen?.props.size).toBeUndefined();
    expect(elementeVomTyp(aktionen, AufladenDialog)).toHaveLength(1);
    expect(elementeVomTyp(aktionen, WeitereAktionen)).toHaveLength(1);
    // Der Druck steht im Menü, nicht als eigener Knopf.
    expect(elementeVomTyp(aktionen, ChecklisteKnopf)).toHaveLength(0);
  });

  it("zeigt an einer inaktiven Einheit nur den Druck und nennt den Status im Kopf", () => {
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const [kopf] = elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), SeitenKopf);
    const aktionen = kopf.props.aktionen;
    expect(elementeVomTyp(aktionen, CheckDurchfuehrenKnopf)).toHaveLength(0);
    expect(elementeVomTyp(aktionen, Button).some((k) => textVon(k.props.children as ReactNode) === "Zählen")).toBe(false);
    expect(elementeVomTyp(aktionen, AufladenDialog)).toHaveLength(0);
    expect(elementeVomTyp(aktionen, ChecklisteKnopf)).toHaveLength(1);
    expect(textVon(kopf.props.beschreibung as ReactNode)).toContain("inaktiv");
  });

  /**
   * DIE KACHELN FÜHREN HIN — aber nur mit einer Zahl über null; ein Link auf
   * eine leere Auswahl wäre eine Sackgasse.
   */
  it("verlinkt die Kacheln auf Reiter und Statusfilter", () => {
    expect(kachelZiele(fahrzeugInhalt(t.db, "fz-1", JETZT))).toEqual([
      "/verwaltung/fahrzeuge/fz-1?reiter=soll",
      "/verwaltung/fahrzeuge/fz-1?reiter=soll",
      // Startreiter — er steht nicht in der Adresse.
      "/verwaltung/fahrzeuge/fz-1?status=abgelaufen",
      undefined,
    ]);
    verfallSetzenImTest("a3", "2026-09");
    expect(kachelZiele(fahrzeugInhalt(t.db, "fz-1", JETZT))[3])
      .toBe("/verwaltung/fahrzeuge/fz-1?status=laeuft-ab");
  });
});

describe("Fahrzeugblatt — Sauerstoff", () => {
  const ANGELEGT = new Date("2026-08-01T08:00:00Z");

  function flascheAnlegen(id: string, lagerortId: string, aktiv = true): void {
    t.db.insert(o2Flaschen).values({
      id, name: `O2 ${id}`, lagerortId, groesseLiter: 2,
      nennfuelldruckBar: 200, aktiv, createdAt: ANGELEGT,
    }).run();
  }

  function messen(flascheId: string, druckBar: number): void {
    t.db.insert(o2Messungen).values({
      id: `m-${flascheId}`, flascheId, ts: ANGELEGT, druckBar,
      quelleTyp: "token", quelleId: "111-111", kommentar: null,
    }).run();
  }

  function sauerstoffReiter() {
    const [reiter] = elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), FahrzeugReiter);
    return (reiter.props as React.ComponentProps<typeof FahrzeugReiter>).reiter
      .find((eintrag) => eintrag.schluessel === "sauerstoff")!;
  }

  it("zeigt ohne Flasche keine Sauerstoff-Kachel", () => {
    expect(kachelDaten(fahrzeugInhalt(t.db, "fz-1", JETZT)).map((k) => k.beschriftung))
      .not.toContain("Sauerstoff: Wechsel fällig");
  });

  it("zählt fällige Wechsel nur an aktiven Flaschen dieser Einheit und verlinkt den Reiter", () => {
    flascheAnlegen("voll", "fz-1");
    flascheAnlegen("leer", "fz-1");
    flascheAnlegen("aus", "fz-1", false);
    t.db.insert(lagerorte).values({ id: "fz-2", name: "KTW 2", typ: "fahrzeug", aktiv: true }).run();
    flascheAnlegen("fremd", "fz-2");
    messen("voll", 190);
    messen("leer", 40);
    messen("aus", 10);
    messen("fremd", 10);

    const seite = fahrzeugInhalt(t.db, "fz-1", JETZT);
    const kachel = elementeVomTyp(seite, Kachel)
      .find((k) => k.props.beschriftung === "Sauerstoff: Wechsel fällig")!;
    expect(kachel.props).toMatchObject({
      zahl: 1, ton: "rot", href: "/verwaltung/fahrzeuge/fz-1?reiter=sauerstoff",
    });

    const reiter = sauerstoffReiter();
    expect(reiter.zusatz).toBe("1 Wechsel fällig");
    const [insel] = elementeVomTyp(reiter.inhalt, SauerstoffAmFahrzeug);
    const zeilen = insel.props.zeilen as { id: string; letzteMessungText: string | null }[];
    expect(zeilen.map((z) => z.id).sort()).toEqual(["aus", "leer", "voll"]);
    expect(zeilen.every((z) => typeof z.letzteMessungText === "string")).toBe(true);
    expect(insel.props.fahrzeugId).toBe("fz-1");
  });

  it("gibt Entwarnung nur, wenn jede aktive Flasche gemessen ist", () => {
    flascheAnlegen("voll", "fz-1");
    flascheAnlegen("neu", "fz-1");
    messen("voll", 190);
    const kachel = () => elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), Kachel)
      .find((k) => k.props.beschriftung === "Sauerstoff: Wechsel fällig")!;
    expect(kachel().props).toMatchObject({ zahl: 0, ton: undefined });
    expect(sauerstoffReiter().zusatz).toBe("2");

    messen("neu", 150);
    expect(kachel().props).toMatchObject({ zahl: 0, ton: "ok" });
  });
});

describe("FahrzeugAktivToggle und echter Loeschdialog", () => {
  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "interner Text" })],
    ["Reject", async () => { throw new Error("Framework-Text"); }],
  ])("aendert den sichtbaren Status bei %s nicht optimistisch", async (
    _fall,
    antwort,
  ) => {
    mocks.setAktiv.mockImplementationOnce(antwort);
    await mount(<FahrzeugAktivToggle id="fz-1" name="RTW 1" aktiv einheitenart="fahrzeug" />);
    await clickElement(query("button[role='switch']"));
    await warte();

    expect(mocks.setAktiv).toHaveBeenCalledWith({ id: "fz-1", aktiv: false });
    expect(query("button[role='switch']").getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("Aktiv");
    expect(query(".ant-alert-warning").textContent)
      // DRK-309: OHNE Nomen — derselbe Satz gilt für Fahrzeug und Tasche, und
      // die Art steht im selben Block schon am Schalter daneben.
      .toContain("Der Status konnte nicht geändert werden. Versuch es bitte noch einmal.");
  });

  /**
   * DRK-309 — DIE RUECKFRAGE VOR DEM LOESCHEN NENNT DIESELBE ART WIE DER KOPF.
   *
   * ⚠️ DAS IST DIE FOLGENREICHSTE BESCHRIFTUNG DES BLATTES. „Fahrzeug löschen"
   * über einer Einheit, deren Kopfzeile einen Chip „Tasche" trägt, widerspricht
   * sich in derselben Ansicht — und zwar genau dort, wo jemand etwas
   * Unumkehrbares bestätigen soll. Ein Widerspruch dort kostet entweder das
   * Vertrauen in die Angabe oder die falsche Einheit.
   */
  it("beschriftet Schalter und Löschknopf nach der Art der Einheit", async () => {
    await mount(
      <FahrzeugAktivToggle
        id="ta-1" name="Sanitätstasche 1" aktiv einheitenart="tasche" />,
    );

    expect(query("button[role='switch']").getAttribute("aria-label"))
      .toBe("Tasche aktiv");
    expect(document.body.textContent).toContain("Tasche löschen");
    expect(document.body.textContent).not.toContain("Fahrzeug löschen");
  });

  it("faellt beim Zwischenstand auf das neutrale Wort zurueck", async () => {
    await mount(
      <FahrzeugAktivToggle
        id="offen-1" name="Rucksack Betreuung" aktiv einheitenart={null} />,
    );

    // ⚠️ DAS OBERWORT, NICHT DER CHIPTEXT: „nicht zugeordnet aktiv" waere kein
    // Deutsch. Der Zustand „nicht zugeordnet" steht daneben im Abschnitt „Art".
    expect(query("button[role='switch']").getAttribute("aria-label"))
      .toBe("Einheit aktiv");
    expect(document.body.textContent).toContain("Einheit löschen");
    expect(document.body.textContent).not.toContain("Fahrzeug löschen");
  });

  it("uebernimmt den sichtbaren Status nach erfolgreichem ActionErgebnis", async () => {
    await mount(<FahrzeugAktivToggle id="fz-1" name="RTW 1" aktiv einheitenart="fahrzeug" />);
    await clickElement(query("button[role='switch']"));
    await warte();

    expect(query("button[role='switch']").getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Inaktiv");
    // IDA-232: der Kopf (Check, Aufladen, Status-Chip) hängt am Status.
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "interner Text" })],
    ["Reject", async () => { throw new Error("Framework-Text"); }],
  ])("loescht result-aware, haelt bei %s offen und navigiert erst bei Erfolg", async (
    _fall,
    antwort,
  ) => {
    mocks.loeschen.mockImplementationOnce(antwort);
    await mount(<FahrzeugAktivToggle id="fz-1" name="RTW 1" aktiv einheitenart="fahrzeug" />);
    await clickElement(hostKnopf("Fahrzeug löschen"));
    await warteAuf(
      () => document.body.querySelector("[aria-label='Namen zur Bestätigung eingeben']") !== null,
      "Namensbestaetigung",
    );
    await portalFuellen("[aria-label='Namen zur Bestätigung eingeben']", "RTW 1");
    const loeschen = queryPortal<HTMLButtonElement>("button[data-rolle='loeschen']");
    await clickElement(loeschen);
    await warteAuf(
      () => (document.body.textContent ?? "").includes("Das Löschen hat nicht geklappt."),
      "Loeschfehler",
    );

    expect(mocks.loeschen).toHaveBeenCalledWith("lagerort", "fz-1");
    expect(queryPortal(".ant-modal")).toBeTruthy();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Framework-Text");

    mocks.loeschen.mockResolvedValueOnce({ ok: true });
    await clickElement(queryPortal("button[data-rolle='loeschen']"));
    await warteAuf(() => mocks.push.mock.calls.length === 1, "Navigation nach Loeschen");
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/fahrzeuge");
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "interner Text" })],
    ["Reject", async () => { throw new Error("Framework-Text"); }],
  ])("laesst auch den Deaktivieren-Dialog bei %s offen", async (
    _fall,
    antwort,
  ) => {
    mocks.pruefen.mockResolvedValueOnce({
      ok: true,
      wert: { loeschbar: false, grund: "Noch verknüpft", kannDeaktivieren: true },
    });
    mocks.deaktivieren.mockImplementationOnce(antwort);
    await mount(<FahrzeugAktivToggle id="fz-1" name="RTW 1" aktiv einheitenart="fahrzeug" />);
    await clickElement(hostKnopf("Fahrzeug löschen"));
    await warteAuf(
      () => document.body.querySelector("button[data-rolle='deaktivieren']") !== null,
      "Deaktivieren-Ausgang",
    );
    await clickElement(queryPortal("button[data-rolle='deaktivieren']"));
    await warteAuf(
      () => (document.body.textContent ?? "").includes("Das Deaktivieren hat nicht geklappt."),
      "Deaktivierfehler",
    );

    expect(mocks.deaktivieren).toHaveBeenCalledWith("lagerort", "fz-1");
    expect(queryPortal(".ant-modal")).toBeTruthy();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Framework-Text");

    mocks.deaktivieren.mockResolvedValueOnce({ ok: true });
    await clickElement(queryPortal("button[data-rolle='deaktivieren']"));
    await warteAuf(() => mocks.push.mock.calls.length === 1, "Navigation nach Deaktivieren");
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/fahrzeuge");
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "interner Text" })],
    ["Reject", async () => { throw new Error("Framework-Text"); }],
  ])("uebersetzt eine fehlgeschlagene Loeschpruefung bei %s in einen festen Status", async (
    _fall,
    antwort,
  ) => {
    mocks.pruefen.mockImplementationOnce(antwort);
    await mount(<FahrzeugAktivToggle id="fz-1" name="RTW 1" aktiv einheitenart="fahrzeug" />);
    await clickElement(hostKnopf("Fahrzeug löschen"));
    await warteAuf(
      () => (document.body.textContent ?? "").includes("Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal."),
      "fester Pruefstatus",
    );
    expect(mocks.pruefen).toHaveBeenCalledWith("lagerort", "fz-1");
    expect(document.body.textContent).not.toContain("Framework-Text");
  });

  it("enthaelt keine Exceptiontexte und nur die zugeordneten Actions", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/fahrzeuge/[id]/FahrzeugAktivToggle.tsx",
      "utf8",
    );
    expect(quelle).not.toMatch(/\.message\b/);
    expect(quelle).toContain("setFahrzeugAktiv");
    expect(quelle).toContain("pruefeLoeschbar");
    expect(quelle).toContain("loescheElement");
    expect(quelle).toContain("deaktiviereElement");
  });
});

describe("Fahrzeugblatt — Geräte aus der Wartung", () => {
  it("zeigt sie unter ihrem Fach und ohne Geräte nichts", () => {
    const html = renderToStaticMarkup(
      <WartungsgeraeteImFach gruppen={[{ fach: "G3", namen: ["Stromerzeuger"] }, { fach: "", namen: ["Kochplatte"] }]} />,
    );
    expect(html).toContain("Geräte aus der Wartung");
    expect(html).toContain("G3");
    expect(html).toContain("Stromerzeuger");
    expect(html).toContain("Ohne Fach");
    expect(renderToStaticMarkup(<WartungsgeraeteImFach gruppen={[]} />)).toBe("");
  });
});
