// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { Button } from "antd";
import { eq } from "drizzle-orm";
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
  sollPositionen,
  templatePositionen,
} from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import { HANDLAGER_ID } from "../../../../_lib/konstanten";
import { FachBlatt } from "../../../../_ui/fachblatt/FachBlatt";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { FahrzeugAktivToggle } from "./FahrzeugAktivToggle";
import { FachplanWahl } from "./FachplanWahl";
import { TemplateVerknuepfung } from "./TemplateVerknuepfung";
import { VerfallEditor } from "./VerfallEditor";
import { WeitereAktionen } from "./WeitereAktionen";
import { CheckDurchfuehrenKnopf } from "../CheckDurchfuehrenKnopf";
import { AufladenDialog } from "./AufladenDialog";
import { renderToStaticMarkup } from "react-dom/server";
import FahrzeugBlatt, { dynamic, einstellungenInhalt, fahrzeugInhalt, WartungsgeraeteImFach } from "./page";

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

const blatt = () => elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), FachBlatt)[0]!.props as unknown as React.ComponentProps<typeof FachBlatt>;

describe("Fahrzeugblatt als Server Component", () => {
  it("ist dynamisch, Next-16-kompatibel und besitzt den aeusseren Rueckweg", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(FahrzeugBlatt).toBeTypeOf("function");
    const seite = fahrzeugInhalt(t.db, "fz-1", JETZT);
    const [kopf] = elementeVomTyp(seite, SeitenKopf);
    const zurueck = (kopf.props as {
      zurueck?: { titel: string; href: string };
    }).zurueck;
    expect(zurueck).toEqual({ titel: "Fahrzeuge", href: "/verwaltung/fahrzeuge" });

    t.db.update(lagerorte).set({ einheitenart: "tasche" }).where(eq(lagerorte.id, "fz-1")).run();
    expect(elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), SeitenKopf)[0]!.props.zurueck)
      .toEqual({ titel: "Taschen", href: "/verwaltung/taschen" });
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

  it("gibt dem Blatt jedes Fach mit seinem Material und dem, was da ist", () => {
    const { daten } = blatt();
    expect(daten.positionen.map((p) => [p.id, p.fach, p.soll, p.da, p.sollGesamt])).toEqual([
      ["p-c", "Fach C", 1, 0, 1],
      // a1 liegt in zwei Fächern: 2 sind da, gebraucht werden zusammen 5.
      ["p-a", "Fach A", 3, 2, 5],
      ["p-b", "Fach B", 2, 2, 5],
    ]);
    expect(daten.vorrat.artikel.map((a) => a.id)).toEqual(expect.arrayContaining(["a1", "a2", "a3"]));
    expect(daten.vorrat.artikel.map((a) => a.id)).not.toContain("a-inaktiv");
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
      einstellungenInhalt(t.db, "fz-1"),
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
      einstellungenInhalt(t.db, "fz-1"),
      TemplateVerknuepfung,
    );
    expect(template.props.aktuelleVorlage).toEqual({ id: "tpl-aktiv", name: "Aktive Alternative" });
    expect(template.props.vorlagen).toEqual([{ id: "tpl-aktiv", name: "Aktive Alternative" }]);
  });

  it("stellt die Einrichtung auf eine eigene Ansicht mit Rückweg aufs Blatt", () => {
    const seite = einstellungenInhalt(t.db, "fz-1");
    // IDA-450: „Versorgt aus", sobald es das Bund-Lager gibt.
    expect(renderToStaticMarkup(<>{seite}</>).match(/<h2[^>]*>([^<]+)/g)!.map((h) => h.replace(/<[^>]*>/, "")))
      .toEqual(["Art", "Vorlage", "Fachplan", "Versorgt aus", "Status"]);
    expect(elementeVomTyp(seite, SeitenKopf)[0]!.props.zurueck).toEqual({ titel: "RTW 1", href: "/verwaltung/fahrzeuge/fz-1" });
    const [toggle] = elementeVomTyp(seite, FahrzeugAktivToggle);
    // DRK-309: die Rückfrage vor dem Löschen nennt die Art der Einheit.
    expect(toggle!.props).toEqual({ id: "fz-1", name: "RTW 1", aktiv: true, einheitenart: null });
    expect(() => einstellungenInhalt(t.db, "fehlt")).toThrow("NEXT_NOT_FOUND");
  });

  it("sendet nur JSON-sichere Inselprops", () => {
    const { daten, bestand } = blatt();
    expect(istRekursivJsonSicher({ daten, bestand })).toBe(true);
    const einstellungen = einstellungenInhalt(t.db, "fz-1");
    for (const typ of [TemplateVerknuepfung, FachplanWahl, FahrzeugAktivToggle]) {
      expect(istRekursivJsonSicher(elementeVomTyp(einstellungen, typ)[0]!.props)).toBe(true);
    }
  });
});

describe("Fahrzeugblatt — Kopf", () => {
  const kopf = () => elementeVomTyp(fahrzeugInhalt(t.db, "fz-1", JETZT), SeitenKopf)[0]!;
  const zeile = () => renderToStaticMarkup(<>{kopf().props.beschreibung as ReactNode}</>).replace(/<[^>]*>/g, "|");

  it("trägt an einer aktiven Einheit Check, Auffüllen, Zählen und das Menü", () => {
    const aktionen = kopf().props.aktionen;
    expect(elementeVomTyp(aktionen, CheckDurchfuehrenKnopf)[0]!.props).toMatchObject({ fahrzeugId: "fz-1", primaer: true });
    expect(elementeVomTyp(aktionen, AufladenDialog)).toHaveLength(1);
    expect(elementeVomTyp(aktionen, Button).map((b) => b.props.href)).toEqual(["/verwaltung/fahrzeuge/fz-1/zaehlen"]);
    expect(elementeVomTyp(aktionen, WeitereAktionen)).toHaveLength(1);
    // IDA-232: Stilllegen und Löschen stehen nicht neben der täglichen Aktion.
    expect(elementeVomTyp(aktionen, FahrzeugAktivToggle)).toHaveLength(0);
  });

  it("bietet an einer stillgelegten nur das Menü und sagt es im Kopf", () => {
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const aktionen = kopf().props.aktionen;
    for (const typ of [CheckDurchfuehrenKnopf, AufladenDialog, Button]) expect(elementeVomTyp(aktionen, typ)).toHaveLength(0);
    expect(elementeVomTyp(aktionen, WeitereAktionen)).toHaveLength(1);
    expect(zeile()).toContain("außer Dienst");
  });

  it("nennt Kennung, letzten Check und die Vorlage mit ihren Abweichungen", () => {
    expect(zeile()).toContain("UE-RK 1234");
    expect(zeile()).toContain("noch nie geprüft");
    expect(zeile()).toContain("Vorlage Alte RTW-Vorlage");
    t.db.insert(templatePositionen).values({ id: "tp", templateId: "tpl-inaktiv", fachLabel: "Fach C", sort: 1, artikelId: "a3", soll: 9 }).run();
    t.db.update(sollPositionen).set({ templatePositionId: "tp" }).where(eq(sollPositionen.id, "p-c")).run();
    expect(zeile()).toContain("Vorlage Alte RTW-Vorlage, 1 Abweichung|");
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
