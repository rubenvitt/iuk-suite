// @vitest-environment jsdom

/**
 * IDA-485 — DIE INSEL „Zählung erfassen": Entwurf je Einheit, Entscheidungen, Speichern.
 *
 * Das Tippen in antds AutoComplete sieht nur Playwright; hier kommt das Abgetippte als Entwurf
 * herein, so wie ein Neuladen der Seite es wiederherstellt.
 */

import { App } from "antd";
import { act, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ladeEntwurf, speichereEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { clickElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import { leereErfassung, type Erfassung, type ZaehlzettelDaten } from "../../../_lib/zaehlzettel";

const speichern = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("../../../_actions/zaehlzettel", () => ({ zaehlzettelSpeichern: speichern }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

const { ZaehlzettelErfassung } = await import("./ZaehlzettelErfassung");
const zeige = (el: ReactElement) => mount(<App>{el}</App>);

const DATEN: ZaehlzettelDaten = {
  fahrzeuge: [
    {
      id: "fz-1", name: "RTW 83-01", kennung: null, faecher: ["1", "2"],
      positionen: [
        { id: "p1", artikelId: "a1", fachLabel: "1", soll: 6 },
        { id: "p2", artikelId: "a2", fachLabel: "2", soll: 2 },
      ],
    },
    { id: "fz-2", name: "KTW 85-01", kennung: null, faecher: [], positionen: [] },
  ],
  artikel: [
    { id: "a1", name: "Verbandpäckchen mittel", einheit: "Stk.", kategorie: "Verband" },
    { id: "a2", name: "Rettungsdecke", einheit: "Stk.", kategorie: null },
  ],
  kategorien: ["Verband"],
};

const SCHLUESSEL = "lagerbuch:zaehlzettel:fz-1";

function legeEntwurf(stand: Erfassung) {
  speichereEntwurf(SCHLUESSEL, { stand, geaendert: Date.now(), pfad: "/", sendung: null });
}

const knopf = (text: string) => {
  const b = queryAll<HTMLButtonElement>("button").find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`Kein Knopf „${text}“: ${queryAll("button").map((x) => x.textContent).join(" | ")}`);
  return b;
};

const ruhe = () => act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  speichern.mockReset();
  refresh.mockReset();
});

afterEach(async () => { await unmount(); });

describe("ZaehlzettelErfassung", () => {
  it("zeigt ohne Zählung die leere Fläche und alle Einheiten", async () => {
    await zeige(<ZaehlzettelErfassung daten={DATEN} start={null} />);
    expect(queryAll('nav[aria-label="Einheiten"] button').map((b) => b.textContent)).toEqual([
      expect.stringContaining("RTW 83-01"), expect.stringContaining("KTW 85-01"),
    ]);
    expect(query("section[aria-label='Vergleich mit dem Lagerbuch']").textContent).toContain("Noch nichts erfasst");
  });

  it("stellt den Entwurf wieder her, entscheidet im Klartext und speichert in einem Schritt", async () => {
    legeEntwurf({
      ...leereErfassung(),
      zeilen: [
        { id: "z2", artikelId: "a2", text: "", anzahl: 2 },
        { id: "z1", artikelId: "a1", text: "", anzahl: 8 },
      ],
    });
    speichern.mockResolvedValue({ ok: true, wert: { geaendert: 1 } });

    await zeige(<ZaehlzettelErfassung daten={DATEN} start="fz-1" />);
    await ruhe();

    const vergleich = query("section[aria-label='Vergleich mit dem Lagerbuch']").textContent ?? "";
    expect(vergleich).toContain("Andere Anzahl als im Lagerbuch");
    expect(vergleich).toContain("1 offen");
    expect(query('nav[aria-label="Einheiten"]').textContent).toContain("2 gezählt");
    expect(knopf("0 Änderungen speichern").disabled).toBe(true);

    await clickElement(knopf("Soll auf 8 ändern"));
    await clickElement(knopf("1 Änderung speichern"));
    await ruhe();
    expect(queryPortal(".ant-modal").textContent).toContain("Soll von Verbandpäckchen mittel auf 8 ändern (bisher 6)");

    await clickElement(queryPortal<HTMLButtonElement>(".ant-modal .ant-btn-primary"));
    await ruhe();
    expect(speichern).toHaveBeenCalledWith({
      fahrzeugId: "fz-1",
      aenderungen: [{ art: "soll", sollPositionId: "p1", soll: 8 }],
    });
    expect(refresh).toHaveBeenCalled();
    expect(ladeEntwurf(SCHLUESSEL)).toBeNull();
  });

  it("verlangt beim Aufnehmen ein Fach, bevor gespeichert werden kann", async () => {
    legeEntwurf({
      ...leereErfassung(),
      zeilen: [{ id: "z1", artikelId: "a2", text: "", anzahl: 2 }, { id: "z0", artikelId: "a1", text: "", anzahl: 6 }],
    });
    await zeige(<ZaehlzettelErfassung daten={{
      ...DATEN,
      fahrzeuge: [{ ...DATEN.fahrzeuge[0]!, positionen: [DATEN.fahrzeuge[0]!.positionen[0]!] }],
    }} start="fz-1" />);
    await ruhe();

    await clickElement(knopf("Aufs Fahrzeug, Soll 2"));
    await clickElement(knopf("1 Änderung speichern"));
    await ruhe();
    expect(queryPortal(".ant-modal").textContent).toContain("Das Fach fehlt.");
    expect(queryPortal<HTMLButtonElement>(".ant-modal .ant-btn-primary").disabled).toBe(true);
  });

  it("hält die Einheiten auseinander", async () => {
    legeEntwurf({ ...leereErfassung(), zeilen: [{ id: "z1", artikelId: "a1", text: "", anzahl: 8 }] });
    await zeige(<ZaehlzettelErfassung daten={DATEN} start="fz-1" />);
    await ruhe();
    await clickElement(queryAll<HTMLButtonElement>('nav[aria-label="Einheiten"] button')[1]!);
    await ruhe();
    expect(query("section[aria-label='Vergleich mit dem Lagerbuch']").textContent).toContain("Noch nichts erfasst");
    expect(ladeEntwurf<Erfassung>(SCHLUESSEL)?.stand.zeilen).toHaveLength(1);
  });
});
