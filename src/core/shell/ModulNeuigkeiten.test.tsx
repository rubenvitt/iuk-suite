// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pfad = vi.hoisted(() => vi.fn(() => "/"));
vi.mock("next/navigation", () => ({ usePathname: pfad }));
vi.mock("@/app/m/portal/modulNeuigkeitenAktion", () => ({
  merkeModulNeuigkeitenGelesenAction: vi.fn(async () => undefined),
}));

import { exists, mount, query, queryAll, unmount, clickElement } from "@/app/m/qr/_lib/test-dom";
import { MenueNeuigkeiten, ModulNeuigkeiten } from "@/core/shell/ModulNeuigkeiten";
import { merkeModulNeuigkeitenGelesenAction } from "@/app/m/portal/modulNeuigkeitenAktion";
import type { ModulNeuigkeitenDaten } from "@/app/m/portal/_lib/modulNeuigkeiten";

const DATEN: ModulNeuigkeitenDaten = {
  modul: "lagerbuch",
  modulTitel: "Lagerbuch",
  eintraege: [
    {
      slug: "mangel-melden", datum: "2026-11-20", datumText: "20. November 2026", titel: "Mängel melden",
      inhalt: [{ art: "absatz", text: "Im Check steht jetzt „Mangel melden“." }, { art: "hinweis", text: "Einmal neu laden." }],
    },
    {
      slug: "fach-zaehlen", datum: "2026-11-18", datumText: "18. November 2026", titel: "Fächer zählen",
      inhalt: [{ art: "liste", punkte: ["Fach", "Gerät"] }],
    },
  ],
  anzahl: 4,
  alleHref: "https://iuk-ue.de/neuigkeiten#mangel-melden",
  ausblendenAuf: null,
};

const HINWEIS = '[data-testid="modul-neuigkeiten"]';
const UMSCHALTER = '[data-testid="modul-neuigkeiten-umschalter"]';

beforeEach(() => {
  vi.useFakeTimers();
  pfad.mockReturnValue("/");
  vi.mocked(merkeModulNeuigkeitenGelesenAction).mockClear();
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

describe("ModulNeuigkeiten", () => {
  it("steht zu da: Modul, jüngster Titel und die Zahl aller ungelesenen", async () => {
    await mount(<ModulNeuigkeiten daten={DATEN} />);
    expect(query(UMSCHALTER).textContent).toContain("Neu in Lagerbuch");
    expect(query(UMSCHALTER).textContent).toContain("Mängel melden");
    expect(query('[data-testid="modul-neuigkeiten-anzahl"]').textContent).toBe("4");
    expect(query(UMSCHALTER).getAttribute("aria-expanded")).toBe("false");
    // Zugeklappt ist der Inhalt nicht bedienbar.
    expect(query(`#${CSS.escape(query(UMSCHALTER).getAttribute("aria-controls")!)}`).hasAttribute("inert")).toBe(true);
    expect(merkeModulNeuigkeitenGelesenAction).not.toHaveBeenCalled();
  });

  it("aufklappen zeigt die Notizen und merkt sie als gelesen — einmal", async () => {
    await mount(<ModulNeuigkeiten daten={DATEN} />);
    await clickElement(query(UMSCHALTER));
    expect(query(HINWEIS).dataset.offen).toBe("ja");
    expect(queryAll('[data-testid="modul-neuigkeit"]')).toHaveLength(2);
    expect(exists('[data-testid="modul-neuigkeit-hinweis"]')).toBe(true);
    expect(query("a").textContent).toContain("2 weitere in den Neuigkeiten");
    expect(merkeModulNeuigkeitenGelesenAction).toHaveBeenCalledWith("lagerbuch");

    // Zuklappen nach dem Lesen schickt die Zeile weg.
    await clickElement(query(UMSCHALTER));
    expect(query(HINWEIS).dataset.phase).toBe("geht");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(exists(HINWEIS)).toBe(false);
    expect(merkeModulNeuigkeitenGelesenAction).toHaveBeenCalledTimes(1);
  });

  it("das Kreuz merkt und schickt weg, ohne aufzuklappen", async () => {
    await mount(<ModulNeuigkeiten daten={DATEN} />);
    await clickElement(query('[data-testid="modul-neuigkeiten-schliessen"]'));
    expect(merkeModulNeuigkeitenGelesenAction).toHaveBeenCalledWith("lagerbuch");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(exists(HINWEIS)).toBe(false);
  });

  it("ohne weitere heißt der Link „Alle Neuigkeiten“, ohne Zahl kein Zähler", async () => {
    await mount(<ModulNeuigkeiten daten={{ ...DATEN, eintraege: DATEN.eintraege.slice(0, 1), anzahl: 1 }} />);
    expect(exists('[data-testid="modul-neuigkeiten-anzahl"]')).toBe(false);
    expect(query("a").textContent).toContain("Alle Neuigkeiten");
  });

  it("steht im Portal nicht auf der Neuigkeiten-Seite", async () => {
    pfad.mockReturnValue("/neuigkeiten");
    await mount(<ModulNeuigkeiten daten={{ ...DATEN, modul: "portal", ausblendenAuf: "/neuigkeiten" }} />);
    expect(exists(HINWEIS)).toBe(false);
  });
});

describe("MenueNeuigkeiten (Desktop)", () => {
  it("öffnet ein Blatt neben dem Menü, merkt beim Öffnen, Escape schickt die Zeile weg", async () => {
    await mount(<MenueNeuigkeiten daten={DATEN} />);
    expect(query('[data-testid="menue-neuigkeiten-knopf"]').textContent).toContain("Neuigkeiten");
    expect(exists('[data-testid="menue-neuigkeiten-blatt"]')).toBe(false);

    await clickElement(query('[data-testid="menue-neuigkeiten-knopf"]'));
    const blatt = document.querySelector<HTMLElement>('[data-testid="menue-neuigkeiten-blatt"]')!;
    expect(blatt.getAttribute("role")).toBe("dialog");
    expect(blatt.querySelectorAll('[data-testid="modul-neuigkeit"]')).toHaveLength(2);
    expect(merkeModulNeuigkeitenGelesenAction).toHaveBeenCalledWith("lagerbuch");

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('[data-testid="menue-neuigkeiten-blatt"]')).toBeNull();
    // Erst das Blatt, dann faltet sich die Zeile — zwei Zeitgeber nacheinander.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(exists('[data-testid="menue-neuigkeiten"]')).toBe(false);
  });
});
