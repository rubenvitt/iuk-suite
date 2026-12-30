// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RueckgaengigRahmen } from "@/core/rueckgaengig/Rueckgaengig";
import { clickElement, fillElement, mount, query, queryAll, queryPortal, rerender, unmount } from "@/app/m/qr/_lib/test-dom";
import { umfrageSignatur } from "../../_lib/umfrage/eingabe";
import { STRUKTUR_GESPERRT } from "../../_lib/umfrage/oberflaeche";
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

type Over = { fragen?: Frage[]; antworten?: number; status?: "entwurf" | "offen" | "geschlossen"; id?: string; titel?: string; einleitung?: string };
function baukasten(over: Over = {}) {
  return (
    <App><RueckgaengigRahmen>
      <Baukasten
        umfrage={{
          id: over.id ?? "u1",
          titel: over.titel ?? "Rückblick",
          einleitung: over.einleitung ?? "",
          abschluss: "Danke!",
          fragen: over.fragen ?? FRAGEN,
          frist: null,
          status: over.status ?? "entwurf",
          gespeicherterStatus: over.status ?? "entwurf",
          geheimnis: "G".repeat(24),
        }}
        antworten={over.antworten ?? 0}
        link={`http://abstimmen.localtest.me/u/${"G".repeat(24)}`}
      />
    </RueckgaengigRahmen></App>
  );
}

const karten = () => queryAll("[data-rolle='frage-karte']");
const titelDerKarten = () => karten().map((k) => k.querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!.value);
function knopf(text: string, wurzel: ParentNode = document): HTMLButtonElement {
  const k = Array.from(wurzel.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === text);
  if (!k) throw new Error(`Knopf nicht gefunden: ${text}`);
  return k;
}
const titelFeld = (i: number) => karten()[i].querySelector<HTMLInputElement>("[data-rolle='frage-titel']")!;
const optionsFelder = (i: number) => Array.from(karten()[i].querySelectorAll<HTMLInputElement>("[data-rolle='option-text']"));
async function enter(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
}
const ANGEBOT = "Ungespeicherte Änderungen wiederherstellen?";
/** Der Server-Stand der Standard-Fixture (`baukasten()`). */
const SERVER = { titel: "Rückblick", einleitung: "", abschluss: "Danke!", fragen: FRAGEN, frist: null as number | null };
/** Legt einen Merker an, wie der Baukasten ihn schreibt: Entwurf plus Signatur des Server-Stands darunter. */
function merkeFuer(id: string, entwurf: typeof SERVER, basis: typeof SERVER) {
  window.sessionStorage.setItem(`abstimmen:baukasten:${id}`, JSON.stringify({
    entwurf: { ...entwurf, frist: "" },
    basis: umfrageSignatur(basis),
  }));
}
async function warte(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => {
  window.sessionStorage.clear();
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

  it("Auswertung: Link mit Antwortzahl, bei null Antworten leise, aber erreichbar", async () => {
    await mount(baukasten({ antworten: 1, status: "offen", id: "u9" }));
    const eins = query<HTMLAnchorElement>("[data-rolle='auswertung']");
    expect(eins.textContent?.trim()).toBe("Auswertung (1 Antwort)");
    expect(eins.getAttribute("href")).toBe("/umfragen/u9/auswertung");
    await rerender(baukasten({ antworten: 12, status: "offen", id: "u9" }));
    expect(query("[data-rolle='auswertung']").textContent?.trim()).toBe("Auswertung (12 Antworten)");
    await rerender(baukasten({ antworten: 0, id: "u9" }));
    const keine = query<HTMLAnchorElement>("[data-rolle='auswertung']");
    expect(keine.textContent?.trim()).toBe("Auswertung");
    expect(keine.getAttribute("href")).toBe("/umfragen/u9/auswertung");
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
  it("eine Änderung während des Speicherns geht danach hinaus, nie zwei Läufe zugleich", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let fertig: (r: unknown) => void = () => {};
    a.speichern.mockImplementationOnce(() => new Promise((r) => { fertig = r; }));
    await mount(baukasten());
    await fillElement(titelFeld(1), "Erst");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(a.speichern).toHaveBeenCalledTimes(1);
    await fillElement(titelFeld(1), "Dann");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(a.speichern).toHaveBeenCalledTimes(1);
    await act(async () => { fertig({ ok: true, daten: null }); });
    await warte(0);
    expect(a.speichern).toHaveBeenCalledTimes(2);
    expect((a.speichern.mock.calls[1][1] as { fragen: Frage[] }).fragen[1].titel).toBe("Dann");
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
  });

  it("„nach unten“ verschiebt und lässt den Fokus auf dem Knopf der verschobenen Karte", async () => {
    const drei: Frage[] = [...FRAGEN, { id: "f3", art: "janein", titel: "Kommst du wieder?", pflicht: false }];
    await mount(baukasten({ fragen: drei }));
    await clickElement(karten()[0].querySelector<HTMLButtonElement>("[data-rolle='nach-unten']")!);
    expect(titelDerKarten()).toEqual(["Was fehlt?", "Wie war der Abend?", "Kommst du wieder?"]);
    expect(document.activeElement).toBe(karten()[1].querySelector("[data-rolle='nach-unten']"));
  });

  it("nach dem Löschen steht der Fokus in der nächsten Karte, sonst in der vorigen", async () => {
    await mount(baukasten());
    await clickElement(karten()[0].querySelector<HTMLButtonElement>("[data-rolle='frage-loeschen']")!);
    expect(titelDerKarten()).toEqual(["Was fehlt?"]);
    expect(document.activeElement).toBe(titelFeld(0));
    await fillElement(titelFeld(0), "x");
    await clickElement(query("[data-rolle='frage-hinzufuegen']"));
    await clickElement(queryPortal("[data-rolle='art-kachel'][data-art='janein']"));
    await clickElement(karten()[1].querySelector<HTMLButtonElement>("[data-rolle='frage-loeschen']")!);
    expect(document.activeElement).toBe(titelFeld(0));
  });

  it("„Rückgängig“ holt die gelöschte Karte zurück und setzt den Fokus in sie", async () => {
    await mount(baukasten());
    await clickElement(karten()[0].querySelector<HTMLButtonElement>("[data-rolle='frage-loeschen']")!);
    const zurueck = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes("Rückgängig"))!;
    await clickElement(zurueck);
    expect(titelDerKarten()).toEqual(["Wie war der Abend?", "Was fehlt?"]);
    expect(document.activeElement).toBe(titelFeld(0));
  });

  it("„Rückgängig“ nach dem Löschen holt nur die gelöschte Karte zurück — Änderungen seither bleiben", async () => {
    const drei: Frage[] = [...FRAGEN, { id: "f3", art: "janein", titel: "Kommst du wieder?", pflicht: false }];
    await mount(baukasten({ fragen: drei }));
    await clickElement(karten()[1].querySelector<HTMLButtonElement>("[data-rolle='frage-loeschen']")!);
    expect(titelDerKarten()).toEqual(["Wie war der Abend?", "Kommst du wieder?"]);
    // Während die Meldung steht, ändert jemand eine andere Karte.
    await fillElement(titelFeld(1), "Kommst du nächstes Jahr wieder?");
    const zurueck = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes("Rückgängig"))!;
    await clickElement(zurueck);
    expect(titelDerKarten()).toEqual(["Wie war der Abend?", "Was fehlt?", "Kommst du nächstes Jahr wieder?"]);
    expect(document.activeElement).toBe(titelFeld(1));
  });

  it("Duplizieren hält an, wenn der Stand nicht gespeichert werden konnte", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    a.speichern.mockResolvedValue({ ok: false, fehler: "Das ging nicht." });
    await mount(baukasten());
    await fillElement(titelFeld(1), "Neu");
    await clickElement(knopf("Duplizieren"));
    await warte(0);
    expect(a.duplizieren).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Kopie nicht angelegt");
  });

  it("offene Umfrage: eine leere neue Option hält die Korrektur daneben nicht auf", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await mount(baukasten({ status: "offen" }));
    await fillElement(titelFeld(0), "Wie war der Abend denn?");
    await enter(optionsFelder(0)[1]);
    expect(optionsFelder(0)).toHaveLength(3);
    // Sofort nach Enter keine rote Meldung …
    expect(karten()[0].textContent).not.toContain("Option 3 ist leer");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(a.speichern).toHaveBeenCalledTimes(1);
    const fragen = (a.speichern.mock.calls[0][1] as { fragen: Frage[] }).fragen;
    expect(fragen[0].titel).toBe("Wie war der Abend denn?");
    expect(fragen[0].optionen!.map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
    expect(query("[data-rolle='zurueckgehalten']").textContent).toContain("Leeres");
    // … erst nach der Ruhezeit, höflich angesagt.
    const meldung = karten()[0].querySelector("[data-rolle='karten-probleme']")!;
    expect(meldung.getAttribute("aria-live")).toBe("polite");
    expect(meldung.textContent).toContain("Frage 1: Option 3 ist leer.");
  });

  it("Struktur gesperrt, während der Baukasten offen war: „Strukturänderungen verwerfen“ rettet die Texte", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    a.speichern.mockResolvedValueOnce({ ok: false, fehler: STRUKTUR_GESPERRT });
    await mount(baukasten({ status: "offen" }));
    await fillElement(titelFeld(1), "Was fehlt dir?");
    await enter(optionsFelder(0)[1]);
    await fillElement(optionsFelder(0)[2], "Mittel");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(a.refresh).toHaveBeenCalled();
    // Die Seite liest neu: inzwischen gibt es eine Antwort.
    await rerender(baukasten({ status: "offen", antworten: 1 }));
    await clickElement(knopf("Strukturänderungen verwerfen"));
    expect(optionsFelder(0).map((o) => o.value)).toEqual(["Gut", "Schlecht"]);
    expect(titelFeld(1).value).toBe("Was fehlt dir?");
    await warte(AUTOSPEICHERN_RUHE_MS);
    const letzte = a.speichern.mock.calls.at(-1)![1] as { fragen: Frage[] };
    expect(letzte.fragen[0].optionen).toEqual(FRAGEN[0].optionen);
    expect(letzte.fragen[1].titel).toBe("Was fehlt dir?");
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
  });

  it("ein ungespeicherter Stand überlebt das Verlassen der Seite und lässt sich wiederherstellen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    a.speichern.mockResolvedValue({ ok: false, fehler: "Das ging nicht." });
    await mount(baukasten({ id: "u-weg" }));
    await fillElement(titelFeld(1), "Nicht verlieren");
    await warte(AUTOSPEICHERN_RUHE_MS);
    await unmount();
    await mount(baukasten({ id: "u-weg" }));
    expect(titelFeld(1).value).toBe("Was fehlt?");
    expect(document.body.textContent).toContain("Ungespeicherte Änderungen wiederherstellen?");
    await clickElement(knopf("Wiederherstellen"));
    expect(titelFeld(1).value).toBe("Nicht verlieren");
    // Gelingt das Speichern, ist der Merker weg.
    a.speichern.mockResolvedValue({ ok: true, daten: null });
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(query("[data-rolle='speicherstatus']").textContent).toMatch(/^Gespeichert/);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("„Verwerfen“ löscht den gemerkten Stand", async () => {
    merkeFuer("u1", { ...SERVER, titel: "Anders" }, SERVER);
    await mount(baukasten());
    await clickElement(knopf("Verwerfen"));
    expect(document.body.textContent).not.toContain(ANGEBOT);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("Löschen der Umfrage leert den Entwurf in der Sitzung (`abstimmen:baukasten:<id>`)", async () => {
    a.loeschen.mockResolvedValue({ ok: true, daten: null });
    // Der Speichern-Aufruf beim Abbau darf den Merker nicht neu anlegen: er schlägt fehl, die Umfrage ist weg.
    a.speichern.mockResolvedValue({ ok: false, fehler: "Nicht gefunden." });
    await mount(baukasten({ id: "u-weg" }));
    await fillElement(titelFeld(1), "Noch nicht gespeichert");
    expect(window.sessionStorage.getItem("abstimmen:baukasten:u-weg")).not.toBeNull();
    await clickElement(knopf("Umfrage löschen"));
    const bestaetigen = Array.from(document.body.querySelectorAll<HTMLButtonElement>(".ant-modal-confirm button")).find((b) => b.textContent?.trim() === "Löschen")!;
    await clickElement(bestaetigen);
    await act(async () => {});
    expect(a.loeschen).toHaveBeenCalledWith("u-weg");
    expect(a.push).toHaveBeenCalledWith("/umfragen");
    expect(window.sessionStorage.getItem("abstimmen:baukasten:u-weg")).toBeNull();
    await unmount();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(window.sessionStorage.getItem("abstimmen:baukasten:u-weg")).toBeNull();
  });

  it("gelingt das Speichern beim Verlassen, bietet der nächste Besuch nichts an", async () => {
    await mount(baukasten({ id: "u-gut" }));
    await fillElement(titelFeld(1), "Was fehlt noch?");
    // Vor der Ruhezeit verlassen: der Stand geht beim Abbau hinaus.
    expect(window.sessionStorage.length).toBe(1);
    await unmount();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(a.speichern).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.length).toBe(0);
    const gespeichert = (a.speichern.mock.calls[0][1] as { fragen: Frage[] }).fragen;
    await mount(baukasten({ id: "u-gut", fragen: gespeichert }));
    expect(document.body.textContent).not.toContain(ANGEBOT);
  });

  it("kein falsches Angebot, nur weil der Server normalisiert (Hilfetext, Leerzeichen am Ende)", async () => {
    const fragen: Frage[] = [FRAGEN[0], { id: "f2", art: "kurztext", titel: "Was fehlt?", hilfe: "Ehrlich", pflicht: false }];
    const server = { ...SERVER, einleitung: "Hallo", fragen };
    // Der Entwurf, wie der Baukasten ihn hielt: Leerzeichen am Ende, Schlüssel in Eingabereihenfolge.
    const entwurf = { ...server, einleitung: "Hallo ", fragen: [fragen[0], { pflicht: false, hilfe: "Ehrlich", titel: "Was fehlt?", art: "kurztext", id: "f2" } as Frage] };
    merkeFuer("u1", entwurf, server);
    await mount(baukasten({ einleitung: "Hallo", fragen }));
    expect(document.body.textContent).not.toContain(ANGEBOT);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("ging der Server seit dem Entwurf weiter, verfällt der Merker still", async () => {
    merkeFuer("u1", { ...SERVER, titel: "Mein Entwurf" }, { ...SERVER, titel: "Älterer Stand" });
    await mount(baukasten());
    expect(document.body.textContent).not.toContain(ANGEBOT);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("wer weiterschreibt statt wiederherzustellen, verwirft das Angebot und den alten Merker", async () => {
    merkeFuer("u1", { ...SERVER, titel: "Mein Entwurf" }, SERVER);
    await mount(baukasten());
    expect(document.body.textContent).toContain(ANGEBOT);
    expect(document.body.textContent).toContain("ersetzt, was jetzt hier steht");
    await fillElement(titelFeld(1), "Neu getippt");
    expect(document.body.textContent).not.toContain(ANGEBOT);
    const gemerkt = JSON.parse(window.sessionStorage.getItem("abstimmen:baukasten:u1")!) as { entwurf: { titel: string; fragen: Frage[] } };
    expect(gemerkt.entwurf.titel).toBe("Rückblick");
    expect(gemerkt.entwurf.fragen[1].titel).toBe("Neu getippt");
  });

  it("„Strukturänderungen verwerfen“ nennt, was wegfällt, und lässt sich rückgängig machen", async () => {
    await mount(baukasten({ antworten: 1, fragen: [{ ...FRAGEN[0], optionen: [...FRAGEN[0].optionen!, { id: "o3", text: "Mittel" }] }, FRAGEN[1]] }));
    // Der Server kennt o3 nicht (anderer Tab): die Struktur hier weicht ab.
    await rerender(baukasten({ antworten: 1 }));
    expect(query("[data-rolle='strukturkonflikt']").textContent).toContain("1 neue Option fällt weg, samt ihrem Text.");
    await clickElement(knopf("Strukturänderungen verwerfen"));
    expect(optionsFelder(0)).toHaveLength(2);
    const zurueck = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes("Rückgängig"))!;
    await clickElement(zurueck);
    expect(optionsFelder(0).map((o) => o.value)).toEqual(["Gut", "Schlecht", "Mittel"]);
  });

  it("offen: wartet mehr als Leeres (neue Frage mit Titel, ohne Option mit Text), heißt es nicht „Gespeichert“", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const warnen = vi.fn();
    window.addEventListener("beforeunload", warnen);
    try {
      await mount(baukasten({ status: "offen" }));
      await clickElement(query("[data-rolle='frage-hinzufuegen']"));
      await clickElement(queryPortal("[data-rolle='art-kachel'][data-art='einfach']"));
      await fillElement(titelFeld(2), "Kommst du wieder?");
      await warte(AUTOSPEICHERN_RUHE_MS);
      expect(query("[data-rolle='speicherstatus']").textContent).toBe("Nicht alles gespeichert");
      expect(query("[data-rolle='zurueckgehalten']").textContent).toContain("Nicht alles gespeichert");
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    } finally {
      window.removeEventListener("beforeunload", warnen);
    }
  });

  it("offen: der Hinweis nennt auch den Auslöser „ohne Titel“ (Option mit Text, Titel fehlt)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await mount(baukasten({ status: "offen" }));
    await clickElement(query("[data-rolle='frage-hinzufuegen']"));
    await clickElement(queryPortal("[data-rolle='art-kachel'][data-art='einfach']"));
    await fillElement(optionsFelder(2)[0], "Ja");
    await warte(AUTOSPEICHERN_RUHE_MS);
    const text = query("[data-rolle='zurueckgehalten']").textContent ?? "";
    expect(text).toContain("ohne Titel");
    expect(text).toContain("ohne Option mit Text");
  });

  it("ein Stand mit Wartegrund heißt nie „Gespeichert“, auch wenn schon der geladene einen hatte", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await mount(baukasten({ titel: "" }));
    await fillElement(titelFeld(1), "Anders");
    await warte(AUTOSPEICHERN_RUHE_MS);
    expect(a.speichern).not.toHaveBeenCalled();
    expect(query("[data-rolle='speicherstatus']").textContent).toBe("Ungespeichert");
  });
});
