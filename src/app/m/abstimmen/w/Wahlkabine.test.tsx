// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { clickElement, exists, fillElement, mount, query, queryAll, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";
import type { StimmzettelDaten } from "../_lib/wahl/abfragen";
import { ENDZUSTAENDE } from "./zustaende";
import { merkeOhneAntwort } from "./ohneAntwort";

/**
 * `/w` ist die eine Adresse der Stimmabgabe. Der Code reist im Fragment (`/w#<CODE>`) oder wird eingetippt; den
 * Server erreicht er nur im Rumpf der Actions. Geprüft wird, dass er die Adresszeile sofort verlässt, dass jeder
 * Zustand des Stimmzettels ankommt, und dass das Eingabefeld ihn nie in eine Adresse schreibt.
 *
 * Die Actions sind gemockt (Falle 9: direkt importiert, nicht als Prop gereicht).
 */
const oeffnen = vi.hoisted(() => vi.fn());
vi.mock("../_actions/wahl", () => ({ stimmzettelOeffnen: oeffnen, stimmeAbgeben: vi.fn() }));

const { Wahlkabine } = await import("./Wahlkabine");
const { UNKLAR, WOHL_ANGEKOMMEN } = await import("./Stimmzettel");

const CODE = "K7QM-3XRP-9TDF";
const DATEN: StimmzettelDaten = {
  code: CODE,
  wahlId: "wahl-1",
  titel: "Jugendsprecher:in 2027",
  beschreibung: "Zwei Plätze.",
  art: "auswahl",
  plaetze: 2,
  kandidaten: [
    { id: "k-anna", name: "Anna", zusatz: "Gruppe Nord" },
    { id: "k-ben", name: "Ben", zusatz: null },
  ],
  oeffentlicherSchluessel: "pk",
};

function adresse(url: string) {
  window.history.replaceState(null, "", url);
}

function knopf(text: string): HTMLButtonElement {
  const k = queryAll<HTMLButtonElement>("button").find((b) => b.textContent?.trim() === text);
  if (!k) throw new Error(`Knopf nicht gefunden: ${text}`);
  return k;
}

const text = () => document.body.textContent ?? "";

beforeEach(() => {
  window.sessionStorage.clear();
  oeffnen.mockReset();
  oeffnen.mockResolvedValue({ ok: true, daten: DATEN });
  adresse("/w");
});

afterEach(async () => {
  await unmount();
});

describe("Link mit dem Code im Fragment", () => {
  it("nimmt den Code aus der Adresszeile, bevor er ihn dem Server im Rumpf gibt, und zeigt den Stimmzettel", async () => {
    adresse(`/w#${CODE}`);
    let adresseBeimAufruf = "";
    oeffnen.mockImplementation(async () => {
      adresseBeimAufruf = window.location.href;
      return { ok: true, daten: DATEN };
    });
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));

    expect(oeffnen).toHaveBeenCalledWith(CODE);
    expect(adresseBeimAufruf).not.toContain(CODE);
    expect(window.location.href).not.toContain(CODE);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/w");
    expect(query("h1").textContent).toBe("Jugendsprecher:in 2027");
    expect(text()).toContain("Zwei Plätze.");
    expect(text()).toContain("Gruppe Nord");
  });

  it("unter /m/abstimmen auf einem fremden Suite-Host bleibt der Pfad stehen, nur das Fragment geht", async () => {
    adresse(`/m/abstimmen/w#${encodeURIComponent("k7qm 3xrp 9tdf")}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));
    expect(oeffnen).toHaveBeenCalledWith("k7qm 3xrp 9tdf");
    expect(window.location.pathname).toBe("/m/abstimmen/w");
    expect(window.location.hash).toBe("");
  });

  it("ein zweiter Link im selben Tab (nur das Fragment ändert sich) öffnet dessen Stimmzettel", async () => {
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));
    const zweiter = { ...DATEN, code: "AAAA-BBBB-CCCC", titel: "Kassenprüfung" };
    oeffnen.mockResolvedValueOnce({ ok: true, daten: zweiter });
    await act(async () => {
      window.history.replaceState(null, "", "/w#AAAA-BBBB-CCCC");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await vi.waitFor(() => expect(query("h1").textContent).toBe("Kassenprüfung"));
    expect(oeffnen).toHaveBeenLastCalledWith("AAAA-BBBB-CCCC");
    expect(window.location.hash).toBe("");
  });

  it("schon benutzt, ungültig, beendet: der Satz der Abgabe, kein Stimmzettel, kein Weg", async () => {
    for (const fehler of ["Dieser Code wurde schon benutzt.", "Dieser Code ist nicht mehr gültig.", "Die Wahl ist beendet."]) {
      oeffnen.mockResolvedValueOnce({ ok: false, fehler });
      adresse(`/w#${CODE}`);
      await mount(<Wahlkabine />);
      await vi.waitFor(() => expect(query("h1").textContent).toBe(fehler));
      expect(exists("form")).toBe(false);
      expect(exists("button")).toBe(false);
      await unmount();
    }
  });

  it("unbekannter Code: ruhige Seite, „Code eingeben“ führt zum Feld", async () => {
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Diesen Code kennen wir nicht." });
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(query("h1").textContent).toBe("Diesen Code kennen wir nicht."));
    expect(text()).toContain("Am sichersten scannst du den QR-Code.");
    await clickElement(knopf("Code eingeben"));
    expect(query("h1").textContent).toBe("Wahlcode eingeben");
    expect(exists("input#wahlcode")).toBe(true);
  });

  it("noch nicht begonnen: „Neu laden“ fragt mit dem Code aus dem Speicher noch einmal — die Adresse kennt ihn nicht mehr", async () => {
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Die Wahl hat noch nicht begonnen." });
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(query("h1").textContent).toBe("Die Wahl hat noch nicht begonnen."));
    await clickElement(knopf("Neu laden"));
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));
    expect(oeffnen).toHaveBeenCalledTimes(2);
    expect(oeffnen).toHaveBeenLastCalledWith(CODE);
  });

  it("ohne Verbindung: sagt es und versucht es auf Knopfdruck noch einmal", async () => {
    oeffnen.mockRejectedValueOnce(new Error("Failed to fetch"));
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(text()).toContain("Noch einmal"));
    await clickElement(knopf("Noch einmal"));
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));
    expect(oeffnen).toHaveBeenLastCalledWith(CODE);
  });
});

describe("Code von Hand eingeben", () => {
  it("ohne Fragment: das Feld — ohne `name`, per POST: auch vor dem JavaScript landet der Code in keiner Adresse", async () => {
    await mount(<Wahlkabine />);
    expect(query("h1").textContent).toBe("Wahlcode eingeben");
    const form = query<HTMLFormElement>("form");
    expect(form.getAttribute("method")).toBe("post");
    expect(form.hasAttribute("action")).toBe(false);
    expect(query("input#wahlcode").hasAttribute("name")).toBe(false);
    expect(exists('[role="alert"]')).toBe(false);
    expect(oeffnen).not.toHaveBeenCalled();
  });

  it("abgetippt → Action mit dem Getippten, dann der Stimmzettel; die Adresse bleibt /w", async () => {
    await mount(<Wahlkabine />);
    await fillElement(query<HTMLInputElement>("input#wahlcode"), " k7qm 3xrp 9tdf ");
    await submitForm();
    await vi.waitFor(() => expect(text()).toContain("Stimme abgeben"));
    expect(oeffnen).toHaveBeenCalledWith(" k7qm 3xrp 9tdf ");
    expect(window.location.href).toMatch(/\/w$/);
  });

  it("leer abgeschickt: sagt, was fehlt, ohne den Server zu fragen", async () => {
    await mount(<Wahlkabine />);
    await fillElement(query<HTMLInputElement>("input#wahlcode"), "   ");
    await submitForm();
    expect(query('[role="alert"]').textContent).toBe("Bitte gib deinen Wahlcode ein.");
    expect(oeffnen).not.toHaveBeenCalled();
  });

  it("unbekannter Code bleibt mit Meldung am Feld stehen, das Getippte auch", async () => {
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Diesen Code kennen wir nicht." });
    await mount(<Wahlkabine />);
    await fillElement(query<HTMLInputElement>("input#wahlcode"), "123");
    await submitForm();
    await vi.waitFor(() => expect(exists('[role="alert"]')).toBe(true));
    expect(query('[role="alert"]').textContent).toBe("Diesen Code kennen wir nicht.");
    expect(query("input#wahlcode").getAttribute("aria-invalid")).toBe("true");
    expect(query<HTMLInputElement>("input#wahlcode").value).toBe("123");
  });

  it("ein Endzustand nach dem Eintippen ist die ruhige Seite, nicht eine Feldmeldung", async () => {
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    await mount(<Wahlkabine />);
    await fillElement(query<HTMLInputElement>("input#wahlcode"), CODE);
    await submitForm();
    await vi.waitFor(() => expect(query("h1").textContent).toBe("Dieser Code wurde schon benutzt."));
    expect(exists("form")).toBe(false);
  });
});

describe("neu geladen nach einer Abgabe ohne Antwort", () => {
  it("„schon benutzt“ ist dann die eigene Stimme: ruhig, kein Alarm", async () => {
    await merkeOhneAntwort(CODE);
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    await mount(<Wahlkabine />);
    await fillElement(query<HTMLInputElement>("input#wahlcode"), "k7qm 3xrp 9tdf");
    await submitForm();
    await vi.waitFor(() => expect(query("h1").textContent).toBe(WOHL_ANGEKOMMEN));
    expect(text()).not.toContain("Dieser Code wurde schon benutzt.");
  });

  it("„Wahl beendet“: wir wissen es nicht", async () => {
    await merkeOhneAntwort(CODE);
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Die Wahl ist beendet." });
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(query("h1").textContent).toBe(UNKLAR));
    expect(text()).not.toContain("Es werden keine Stimmen mehr angenommen.");
  });

  it("ein anderer Code im selben Tab bekommt die gewohnte Abweisung", async () => {
    await merkeOhneAntwort("AAAA-BBBB-CCCC");
    oeffnen.mockResolvedValueOnce({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    adresse(`/w#${CODE}`);
    await mount(<Wahlkabine />);
    await vi.waitFor(() => expect(query("h1").textContent).toBe("Dieser Code wurde schon benutzt."));
  });
});

describe("Endzustände: derselbe Wortlaut wie in der Action", () => {
  it("jede Überschrift steht wörtlich in `_actions/wahl.ts`", () => {
    const action = readFileSync(join(process.cwd(), "src/app/m/abstimmen/_actions/wahl.ts"), "utf8");
    for (const titel of Object.keys(ENDZUSTAENDE)) expect(action, titel).toContain(`"${titel}"`);
  });
});

describe("vom Server gerendert", () => {
  it("kennt das Fragment nicht: weder Feld noch Stimmzettel, nur die Kopfzeile und der Hinweis ohne JavaScript", () => {
    const html = renderToString(<Wahlkabine />);
    expect(html).toContain("Geheime Wahl");
    expect(html).not.toContain("wahlcode");
    expect(html).toContain("<noscript>");
  });
});
