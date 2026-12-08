// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fillElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import type { Frage } from "../../_lib/umfrage/fragen";

/**
 * Der Baukasten: was eine Umfrage beim Bauen verlieren oder verfälschen könnte. Karten anfügen, Optionen per
 * Enter, Reihenfolge per Knopf, die Sperre nach der ersten Antwort, Autospeichern nach 800 ms Ruhe (und dass
 * ein Fehlschlag nichts verliert), die Probleme neben „Öffnen“.
 *
 * Die Actions sind gemockt (Falle 9: direkt importiert, nie als Prop gereicht).
 */
const a = vi.hoisted(() => ({
  speichern: vi.fn(),
  oeffnen: vi.fn(),
  schliessen: vi.fn(),
  duplizieren: vi.fn(),
  loeschen: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("../../_actions/umfrage", () => ({
  umfrageSpeichern: (...x: unknown[]) => a.speichern(...x),
  umfrageOeffnen: (...x: unknown[]) => a.oeffnen(...x),
  umfrageSchliessen: (...x: unknown[]) => a.schliessen(...x),
  umfrageDuplizieren: (...x: unknown[]) => a.duplizieren(...x),
  umfrageLoeschen: (...x: unknown[]) => a.loeschen(...x),
  antwortAbgeben: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: a.push, refresh: a.refresh }) }));

const { Baukasten, AUTOSPEICHERN_RUHE_MS } = await import("./Baukasten");

const FRAGEN: Frage[] = [
  { id: "f1", art: "einfach", titel: "Wie war der Abend?", pflicht: true, optionen: [{ id: "o1", text: "Gut" }, { id: "o2", text: "Schlecht" }] },
  { id: "f2", art: "kurztext", titel: "Was fehlt?", pflicht: false },
];

function baukasten(over: { fragen?: Frage[]; antworten?: number; status?: "entwurf" | "offen" | "geschlossen" } = {}) {
  return (
    <App>
      <Baukasten
        umfrage={{
          id: "u1",
          titel: "Rückblick",
          einleitung: "",
          abschluss: "Danke!",
          fragen: over.fragen ?? FRAGEN,
          frist: null,
          status: over.status ?? "entwurf",
          geheimnis: "G".repeat(24),
        }}
        antworten={over.antworten ?? 0}
        link={`http://abstimmen.localtest.me/u/${"G".repeat(24)}`}
      />
    </App>
  );
}

const karten = () => queryAll("[data-rolle='frage-karte']");
const titelDerKarten = () => karten().map((k) => k.querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!.value);
function knopf(text: string, wurzel: ParentNode = document): HTMLButtonElement {
  const k = Array.from(wurzel.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === text);
  if (!k) throw new Error(`Knopf nicht gefunden: ${text}`);
  return k;
}
async function warte(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => {
  for (const f of Object.values(a)) f.mockReset();
  a.speichern.mockResolvedValue({ ok: true, daten: null });
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

describe("Baukasten", () => {
  it("„Frage hinzufügen“ öffnet die Artwahl; eine Kachel fügt eine Karte an", async () => {
    await mount(baukasten());
    expect(karten()).toHaveLength(2);
    await clickElement(query("[data-rolle='frage-hinzufuegen']"));
    const kachel = queryPortal<HTMLButtonElement>("[data-rolle='art-kachel'][data-art='janein']");
    expect(kachel.textContent).toContain("Ja/Nein");
    await clickElement(kachel);
    expect(karten()).toHaveLength(3);
    expect(karten()[2].getAttribute("data-art")).toBe("janein");
    // Die neue Karte bekommt den Fokus im Fragetext.
    expect(document.activeElement).toBe(karten()[2].querySelector("[data-rolle='frage-titel']"));
  });

  it("Enter in der letzten Option legt eine neue an und setzt den Fokus hinein", async () => {
    await mount(baukasten());
    const optionen = () => karten()[0].querySelectorAll<HTMLInputElement>("[data-rolle='option-text']");
    expect(optionen()).toHaveLength(2);
    const letzte = optionen()[1];
    await act(async () => {
      letzte.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(optionen()).toHaveLength(3);
    expect(optionen()[2].value).toBe("");
    expect(document.activeElement).toBe(optionen()[2]);
  });

  it("„nach oben“ vertauscht die Karte mit ihrer Vorgängerin", async () => {
    await mount(baukasten());
    expect(titelDerKarten()).toEqual(["Wie war der Abend?", "Was fehlt?"]);
    const oben = karten()[1].querySelector<HTMLButtonElement>("[data-rolle='nach-oben']")!;
    expect(karten()[0].querySelector<HTMLButtonElement>("[data-rolle='nach-oben']")!.disabled).toBe(true);
    await clickElement(oben);
    expect(titelDerKarten()).toEqual(["Was fehlt?", "Wie war der Abend?"]);
  });

  it("mit Antworten: Art wechseln und Struktur gesperrt, mit sichtbarem Grund", async () => {
    await mount(baukasten({ antworten: 3, status: "offen" }));
    const karte = karten()[0];
    expect(karte.querySelector<HTMLButtonElement>("[data-rolle='art-wechseln']")!.disabled).toBe(true);
    expect(karte.querySelector<HTMLButtonElement>("[data-rolle='option-entfernen']")!.disabled).toBe(true);
    expect(karte.querySelector<HTMLButtonElement>("[data-rolle='frage-loeschen']")!.disabled).toBe(true);
    expect(query<HTMLButtonElement>("[data-rolle='frage-hinzufuegen']").disabled).toBe(true);
    expect(query("[data-rolle='sperre']").textContent).toContain("hat schon Antworten");
    // Texte bleiben änderbar.
    expect(karte.querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!.disabled).toBe(false);
  });

  it("ohne Antworten ist Art wechseln frei und wechselt über die Artwahl", async () => {
    await mount(baukasten());
    const wechseln = karten()[1].querySelector<HTMLButtonElement>("[data-rolle='art-wechseln']")!;
    expect(wechseln.disabled).toBe(false);
    await clickElement(wechseln);
    await clickElement(queryPortal("[data-rolle='art-kachel'][data-art='langtext']"));
    expect(karten()[1].getAttribute("data-art")).toBe("langtext");
    expect(titelDerKarten()[1]).toBe("Was fehlt?");
  });

  it("speichert 800 ms nach der letzten Änderung, einmal, mit dem letzten Stand", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    expect(AUTOSPEICHERN_RUHE_MS).toBe(800);
    await mount(baukasten());
    const titel = karten()[1].querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!;
    await fillElement(titel, "Was hat gefehlt");
    await warte(500);
    await fillElement(titel, "Was hat gefehlt?");
    await warte(500);
    expect(a.speichern).not.toHaveBeenCalled();
    expect(query("[data-rolle='speicherstatus']").textContent).toBe("Ungespeichert");
    await warte(400);
    expect(a.speichern).toHaveBeenCalledTimes(1);
    const [umfrageId, eingabe] = a.speichern.mock.calls[0] as [string, { titel: string; fragen: Frage[] }];
    expect(umfrageId).toBe("u1");
    expect(eingabe.titel).toBe("Rückblick");
    expect(eingabe.fragen[1].titel).toBe("Was hat gefehlt?");
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
  });

  it("ein Fehlschlag verliert nichts und bietet „Erneut versuchen“", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    a.speichern.mockResolvedValueOnce({ ok: false, fehler: "Das ging nicht." });
    await mount(baukasten());
    const titel = karten()[1].querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!;
    await fillElement(titel, "Neu");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(query("[data-rolle='speicherstatus']").textContent).toBe("Nicht gespeichert");
    expect(query("[data-rolle='speicherfehler']").textContent).toContain("Das ging nicht.");
    expect(titel.value).toBe("Neu");
    await clickElement(knopf("Erneut versuchen"));
    await warte(0);
    expect(a.speichern).toHaveBeenCalledTimes(2);
    expect((a.speichern.mock.calls[1][1] as { fragen: Frage[] }).fragen[1].titel).toBe("Neu");
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
  });

  it("neben „Öffnen“ stehen die Probleme; öffnen wird dann nicht versucht", async () => {
    const leer: Frage[] = [{ ...FRAGEN[0], optionen: [{ id: "o1", text: "Gut" }, { id: "o2", text: "" }] }, { ...FRAGEN[1], titel: "" }];
    await mount(baukasten({ fragen: leer }));
    const probleme = query("[data-rolle='probleme']").textContent;
    expect(probleme).toContain("Frage 1: Option 2 ist leer.");
    expect(probleme).toContain("Frage 2 braucht einen Text.");
    await clickElement(query("[data-rolle='umfrage-oeffnen']"));
    expect(a.oeffnen).not.toHaveBeenCalled();
  });

  it("eine fertige Umfrage öffnet: erst speichern, dann öffnen", async () => {
    a.oeffnen.mockResolvedValue({ ok: true, daten: null });
    await mount(baukasten());
    expect(document.querySelector("[data-rolle='probleme']")).toBeNull();
    await clickElement(query("[data-rolle='umfrage-oeffnen']"));
    await act(async () => {});
    expect(a.oeffnen).toHaveBeenCalledWith("u1");
    expect(a.refresh).toHaveBeenCalled();
  });

  it("die Vorschau zeigt die Fragen live, wie Teilnehmende sie sehen", async () => {
    await mount(baukasten());
    const vorschau = () => query("[data-rolle='vorschau']").textContent ?? "";
    expect(vorschau()).toContain("Wie war der Abend?");
    await fillElement(karten()[0].querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!, "Wie fandest du den Abend?");
    expect(vorschau()).toContain("Wie fandest du den Abend?");
  });
});
