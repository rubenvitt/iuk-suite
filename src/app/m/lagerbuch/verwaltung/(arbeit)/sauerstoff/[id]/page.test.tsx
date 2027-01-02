// @vitest-environment jsdom

import { act, isValidElement, type ReactElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { lagerorte, o2Flaschen, o2Messungen, users } from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import type { LagerortOption } from "../../../../_lib/lesepfade/bz";
import { Dienst } from "../../../../_ui/Dienst";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { MessungForm } from "./MessungForm";
import { Messungen, type MessungAnzeige } from "./Messungen";
import { ReferenzFelder } from "./ReferenzFelder";
import { dynamic, o2FlascheInhalt } from "./page";

const mocks = vi.hoisted(() => ({ speichern: vi.fn() }));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("../../../../_actions/sauerstoff", () => ({
  flascheSpeichern: (...args: unknown[]) => mocks.speichern(...args),
  setFlascheAktiv: vi.fn(),
}));

vi.mock("../../../../_actions/loeschen", () => ({
  pruefeLoeschbar: vi.fn(),
  loescheElement: vi.fn(),
  deaktiviereElement: vi.fn(),
}));

const SEITEN_QUELLE = readFileSync(
  "src/app/m/lagerbuch/verwaltung/(arbeit)/sauerstoff/[id]/page.tsx",
  "utf8",
);
const MESSUNG_QUELLE = readFileSync(
  "src/app/m/lagerbuch/verwaltung/(arbeit)/sauerstoff/[id]/MessungForm.tsx",
  "utf8",
);
const NOW = new Date("2026-08-07T12:00:00Z");
const echtesGetComputedStyle = window.getComputedStyle;

let t: TestDb;

beforeAll(() => {
  window.getComputedStyle = (element: Element) => echtesGetComputedStyle(element);
});

afterAll(() => {
  window.getComputedStyle = echtesGetComputedStyle;
});

function elementeVomTyp(wert: ReactNode, typ: unknown): ReactElement[] {
  if (Array.isArray(wert)) return wert.flatMap((kind) => elementeVomTyp(kind, typ));
  if (!isValidElement(wert)) return [];
  const treffer = wert.type === typ ? [wert] : [];
  const kinder = (wert.props as { children?: ReactNode }).children;
  return [...treffer, ...elementeVomTyp(kinder, typ)];
}

function istRekursivJsonSicher(wert: unknown): boolean {
  if (wert === null || typeof wert === "string" || typeof wert === "boolean") return true;
  if (typeof wert === "number") return Number.isFinite(wert);
  if (Array.isArray(wert)) return wert.every(istRekursivJsonSicher);
  if (typeof wert !== "object" || isValidElement(wert) || wert instanceof Date) return false;
  if (Object.getPrototypeOf(wert) !== Object.prototype) return false;
  return Object.values(wert).every(istRekursivJsonSicher);
}

async function warte(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function blur(selector: string): Promise<void> {
  const feld = query<HTMLElement>(selector);
  await act(async () => {
    feld.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await warte();
}

beforeEach(() => {
  mocks.speichern.mockReset().mockResolvedValue({ ok: true, wert: { id: "flasche-1" } });

  t = migrierteTestDb("lagerbuch-t142-");
  t.db.insert(lagerorte).values({
    id: "rtw-1",
    name: "RTW 1",
    typ: "fahrzeug",
    kennung: "UE-RK 1234",
    einheitenart: "fahrzeug" as const,
    aktiv: true,
  }).run();
  t.db.insert(users).values({
    id: "sub-1",
    name: "Anna Beispiel",
    email: null,
    lastLoginAt: NOW,
  }).run();
  t.db.insert(o2Flaschen).values([
    {
      id: "flasche-1",
      name: "O2 Detail",
      lagerortId: "rtw-1",
      groesseLiter: null,
      nennfuelldruckBar: 200,
      aktiv: true,
      createdAt: NOW,
      // IDA-448: Ende Juli 2026 abgelaufen, gemessen am 07.08.2026.
      verfall: "2026-07",
    },
    {
      id: "flasche-ohne",
      name: "O2 Unbekannt",
      lagerortId: "rtw-1",
      groesseLiter: 2,
      nennfuelldruckBar: 200,
      aktiv: true,
      createdAt: NOW,
    },
  ]).run();
  t.db.insert(o2Messungen).values([
    {
      id: "messung-alt",
      flascheId: "flasche-1",
      ts: new Date("2026-08-06T10:00:00Z"),
      druckBar: 120,
      quelleTyp: "oidc",
      quelleId: "sub-1",
      kommentar: null,
    },
    {
      id: "messung-check",
      flascheId: "flasche-1",
      ts: NOW,
      druckBar: 20,
      quelleTyp: "token",
      quelleId: "token-rtw-1",
      kommentar: "Kontrolle",
    },
  ]).run();
});

afterEach(async () => {
  await unmount();
  t.schliessen();
  vi.useRealTimers();
});

describe("Flaschenblatt als Server Component", () => {
  const kopf = (seite: ReactNode) => elementeVomTyp(seite, SeitenKopf)[0]!.props as {
    beschreibung: string; zurueck: unknown; aktionen: ReactNode;
  };

  it("sagt im Kopf, was an der Flasche zu tun ist", () => {
    // IDA-448: abgelaufen steht da, egal wie voll die Flasche ist.
    expect(kopf(o2FlascheInhalt(t.db, "flasche-1")).beschreibung).toBe("20 bar, 10 % voll, wechseln, abgelaufen 07/26");
    expect(kopf(o2FlascheInhalt(t.db, "flasche-1")).zurueck).toEqual({ titel: "Sauerstoff", href: "/verwaltung/sauerstoff" });
  });

  it("zeigt ohne Messung „noch nicht gemessen“ statt 0 Prozent", () => {
    expect(kopf(o2FlascheInhalt(t.db, "flasche-ohne")).beschreibung).toBe("noch nicht gemessen");
  });

  it("IDA-559: wartet auf die Bestätigung der Wartung", () => {
    expect(kopf(o2FlascheInhalt(t.db, "flasche-ohne", { akten: new Map(), offen: new Set(["flasche-ohne"]) })).beschreibung)
      .toBe("noch nicht gemessen, Wartung muss noch bestätigen");
  });

  it("nennt eine stillgelegte Flasche zuerst so", () => {
    t.sqlite.prepare("update o2_flaschen set aktiv = 0 where id = 'flasche-1'").run();
    const { beschreibung, aktionen } = kopf(o2FlascheInhalt(t.db, "flasche-1"));
    expect(beschreibung).toMatch(/^außer Dienst, /);
    expect(elementeVomTyp(aktionen, Dienst)[0]!.props).toEqual({ art: "o2Flasche", id: "flasche-1", name: "O2 Detail", aktiv: false });
  });

  it("reicht die Angaben vollständig weiter und stellt die Messung davor", () => {
    const seite = o2FlascheInhalt(t.db, "flasche-1");
    const { lagerorte: orte, ...stammdaten } = elementeVomTyp(seite, ReferenzFelder)[0]!.props as { lagerorte: LagerortOption[] };
    expect(stammdaten).toEqual({
      id: "flasche-1",
      name: "O2 Detail",
      lagerortId: "rtw-1",
      groesseLiter: null,
      nennfuelldruckBar: 200,
      wechselAbProzent: 25,
      // IDA-441: Altdaten ohne Fach.
      fachLabel: null,
      verfall: "2026-07",
    });
    expect(orte.map((o) => o.id)).toContain("rtw-1");
    expect(elementeVomTyp(seite, MessungForm)[0]!.props).toEqual({ flascheId: "flasche-1" });
  });

  it("übergibt die Messungen als JSON-sichere Zeilen, neueste zuerst", () => {
    const { zeilen } = elementeVomTyp(o2FlascheInhalt(t.db, "flasche-1"), Messungen)[0]!.props as { zeilen: MessungAnzeige[] };
    expect(zeilen).toEqual([
      { id: "messung-check", wann: "07.08. 14:00", druckBar: 20, ausCheck: true, wer: "token-rtw-1", kommentar: "Kontrolle" },
      { id: "messung-alt", wann: "06.08. 12:00", druckBar: 120, ausCheck: false, wer: "Anna Beispiel", kommentar: null },
    ]);
    expect(istRekursivJsonSicher(zeilen)).toBe(true);
  });

  it("liefert für eine unbekannte ID notFound und exportiert force-dynamic", () => {
    expect(() => o2FlascheInhalt(t.db, "fehlt")).toThrow("NEXT_NOT_FOUND");
    expect(dynamic).toBe("force-dynamic");
  });

  it("hält antd Table und funktionale Zellrenderer vollständig aus der RSC-Datei", () => {
    expect(SEITEN_QUELLE)
      .not.toMatch(/import\s*\{[^}]*\bTable\b[^}]*\}\s*from\s*["']antd["']/);
    expect(SEITEN_QUELLE).not.toMatch(/<Table\b/);
    expect(SEITEN_QUELLE).not.toMatch(/\brender\s*:/);
  });

  it("verwendet für neue Alerts die antd-v6-Prop title", () => {
    expect(MESSUNG_QUELLE).toMatch(/<Alert[\s\S]*?title=/);
    expect(MESSUNG_QUELLE).not.toMatch(/<Alert[\s\S]*?\bmessage=/);
  });
});

const pillen = (name: string) => queryAll(`[role='group'][aria-label='${name}'] button`);
const pille = async (name: string, text: string) => { await clickElement(pillen(name).find((p) => p.textContent === text)!); await warte(); };

describe("Messungen", () => {
  const CHECK: MessungAnzeige = { id: "m-1", wann: "07.08. 14:00", druckBar: 20, ausCheck: true, wer: "RTW 1", kommentar: null };
  const HAND: MessungAnzeige = { ...CHECK, id: "m-2", druckBar: 120, ausCheck: false, wer: "Beispiel" };
  const ids = () => queryAll("[data-zeile]").map((z) => z.getAttribute("data-zeile"));

  it("trennt Messungen aus dem Check von denen von Hand", async () => {
    await mount(<Messungen zeilen={[CHECK, HAND]} />);
    expect(ids()).toEqual(["m-1", "m-2"]);
    await pille("Herkunft", "Beim Check");
    expect(ids()).toEqual(["m-1"]);
    await pille("Herkunft", "Von Hand");
    expect(ids()).toEqual(["m-2"]);
  });

  it("bietet die Trennung nur an, wenn es beides gibt", async () => {
    await mount(<Messungen zeilen={[HAND]} />);
    expect(pillen("Herkunft")).toHaveLength(0);
  });

  it("sagt, wenn noch nie gemessen wurde", async () => {
    await mount(<Messungen zeilen={[]} />);
    expect(document.body.textContent).toContain("Noch keine Messung");
  });
});

describe("ReferenzFelder", () => {
  const ORTE: LagerortOption[] = [
    { id: "handlager", name: "Handlager", typ: "lager", kennung: null, einheitenart: null },
    { id: "rtw-1", name: "RTW 1", typ: "fahrzeug", kennung: null, einheitenart: "fahrzeug", faecher: ["Fach 1", "Fach 2"] },
  ];
  function mounten(groesseLiter: number | null = null) {
    return mount(
      <ReferenzFelder
        id="flasche-1" name="O2 Detail" lagerortId="rtw-1" groesseLiter={groesseLiter} nennfuelldruckBar={200}
        wechselAbProzent={25} fachLabel="Fach 1" verfall="2027-05" lagerorte={ORTE}
      />,
    );
  }

  async function speichern(): Promise<void> {
    await clickElement(queryAll("button").find((b) => b.textContent === "Speichern")!);
    await warte();
  }

  it("zeigt alle Felder und nennt die Wechselgrenze in bar", async () => {
    await mounten(10);
    expect(["Name", "Größe in Litern", "Nennfülldruck", "Wechselhinweis ab Prozent vom Nennfülldruck"]
      .map((label) => query<HTMLInputElement>(`input[aria-label='${label}']`).value)).toEqual(["O2 Detail", "10", "200", "25"]);
    expect(document.body.textContent).toContain("Wechseln ab 50 bar");
  });

  it("speichert erst mit „Speichern“, vollständig und mit null als undefined", async () => {
    await mounten();
    await fill("input[aria-label='Name']", "  O2 Reserve  ");
    await blur("input[aria-label='Name']");
    await fill("input[aria-label='Nennfülldruck']", "300");
    expect(mocks.speichern).not.toHaveBeenCalled();
    // Die bar-Zahl folgt dem Entwurf: 25 % von 300 bar.
    expect(document.body.textContent).toContain("Wechseln ab 75 bar");

    await speichern();
    // ⚠️ `wechselAbProzent` und `verfall` SIND TEIL JEDES PAYLOADS, auch unangefasst: `flascheSpeichern`
    // schreibt die Stammzeile ganz und belegte ein fehlendes Feld mit der Vorgabe (DRK-308, IDA-448).
    expect(mocks.speichern).toHaveBeenCalledTimes(1);
    expect(mocks.speichern).toHaveBeenCalledWith({
      id: "flasche-1",
      name: "O2 Reserve",
      lagerortId: "rtw-1",
      groesseLiter: undefined,
      nennfuelldruckBar: 300,
      wechselAbProzent: 25,
      fachLabel: "Fach 1",
      verfall: "2027-05",
    });
    expect(query("[role='status']").textContent).toBe("Gespeichert");
  });

  it("lässt das Fach beim Umzug ins Lager weg und gibt es beim Zurückwechseln wieder", async () => {
    await mounten();
    await pille("Standort", "Handlager");
    expect(pillen("Fach")).toHaveLength(0);
    await speichern();
    expect(mocks.speichern).toHaveBeenLastCalledWith(expect.objectContaining({ lagerortId: "handlager", fachLabel: undefined }));

    await pille("Standort", "RTW 1");
    await pille("Fach", "Fach 2");
    await speichern();
    expect(mocks.speichern).toHaveBeenLastCalledWith(expect.objectContaining({ lagerortId: "rtw-1", fachLabel: "Fach 2" }));
  });

  /** Bei `ok:false` steht der Satz der Action da: nur er sagt, ob neu laden oder etwas anderes eintragen hilft. */
  it("zeigt bei ok:false den Satz der Action und behält die Eingabe", async () => {
    mocks.speichern.mockResolvedValueOnce({
      ok: false as const,
      fehler: "Diesen Lagerort gibt es nicht mehr. Lade die Seite neu.",
    });
    await mounten();
    await fill("input[aria-label='Name']", "O2 Reserve");
    await speichern();

    expect(query("[role='alert']").textContent)
      .toContain("Diesen Lagerort gibt es nicht mehr. Lade die Seite neu.");
    expect(query<HTMLInputElement>("input[aria-label='Name']").value).toBe("O2 Reserve");
  });

  it("zeigt beim Wurf einen festen Fehler und hält den Grund geheim", async () => {
    mocks.speichern.mockRejectedValueOnce(new Error("Pfad geheim"));
    await mounten();
    await speichern();

    expect(query("[role='alert']").textContent)
      .toContain("Die Sauerstoffflasche konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain("Pfad geheim");
  });
});
