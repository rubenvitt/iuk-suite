// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { Teilen } from "./Teilen";

const abruf = vi.fn<(url: string) => Promise<Response>>();
const teilen = vi.fn<(d: ShareData) => Promise<void>>();
const kannTeilen = vi.fn<(d: ShareData) => boolean>();
const geklickt: { href: string; download: string }[] = [];

/** Nur was `Teilen` liest — jsdoms Blob und Nodes Response vertragen sich nicht. */
function antwort(status: number): Response {
  return { ok: status === 200, status, blob: async () => new Blob([new Uint8Array([0x89, 0x50])], { type: "image/png" }) } as Response;
}

beforeEach(() => {
  geklickt.length = 0;
  abruf.mockReset().mockResolvedValue(antwort(200));
  teilen.mockReset().mockResolvedValue(undefined);
  kannTeilen.mockReset().mockReturnValue(true);
  vi.stubGlobal("fetch", abruf);
  Object.defineProperty(navigator, "share", { value: teilen, configurable: true });
  Object.defineProperty(navigator, "canShare", { value: kannTeilen, configurable: true });
  URL.createObjectURL = vi.fn(() => "blob:bild");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    geklickt.push({ href: this.getAttribute("href") ?? "", download: this.download });
  });
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const knopf = (text: string) => queryAll<HTMLButtonElement>("button").find((b) => b.textContent === text)!;

async function zeige(abgegeben = 12) {
  await mount(<Teilen bild="/wahlen/w1/ergebnis.png" titel="Jugendsprecher:in" abgegeben={abgegeben} flaeche="verwaltung" />);
}

describe("Teilen", () => {
  it("„Bild herunterladen“ zeigt auf das gewählte Format, mit sprechendem Dateinamen", async () => {
    await zeige();
    const laden = query<HTMLAnchorElement>("a[download]");
    expect(laden.getAttribute("href")).toBe("/wahlen/w1/ergebnis.png?format=hoch");
    expect(laden.download).toBe("ergebnis-jugendsprecher-in-hoch.png");
    await clickElement(query<HTMLInputElement>('input[value="quer"]'));
    expect(laden.getAttribute("href")).toBe("/wahlen/w1/ergebnis.png?format=quer");
    expect(query<HTMLImageElement>("img").getAttribute("src")).toBe("/wahlen/w1/ergebnis.png?format=quer");
  });

  it("Teilen mit Datei, wo das Gerät es kann", async () => {
    await zeige();
    await act(async () => { knopf("Teilen").click(); });
    expect(abruf).toHaveBeenCalledWith("/wahlen/w1/ergebnis.png?format=hoch");
    expect(teilen).toHaveBeenCalledTimes(1);
    const daten = teilen.mock.calls[0][0];
    expect(daten.files?.[0].name).toBe("ergebnis-jugendsprecher-in-hoch.png");
    expect(daten.files?.[0].type).toBe("image/png");
    expect(geklickt).toEqual([]);
  });

  it("sonst Download; ein abgebrochenes Teilen-Blatt meldet nichts", async () => {
    kannTeilen.mockReturnValue(false);
    await zeige();
    await act(async () => { knopf("Teilen").click(); });
    expect(teilen).not.toHaveBeenCalled();
    expect(geklickt).toEqual([{ href: "blob:bild", download: "ergebnis-jugendsprecher-in-hoch.png" }]);

    kannTeilen.mockReturnValue(true);
    teilen.mockRejectedValue(new DOMException("abgebrochen", "AbortError"));
    await act(async () => { knopf("Teilen").click(); });
    expect(query('[role="status"]').textContent).toBe("");
  });

  it("Bild nicht ladbar → Meldung", async () => {
    abruf.mockResolvedValue(antwort(404));
    await zeige();
    await act(async () => { knopf("Teilen").click(); });
    expect(query('[role="status"]').textContent).toBe("Das Bild ließ sich nicht laden. Versuch es noch einmal.");
  });

  it("Hinweis bei weniger als 3 Stimmen", async () => {
    await zeige(2);
    expect(document.body.textContent).toContain("Bei so wenigen Stimmen lässt sich erahnen, wer wie gewählt hat.");
    await unmount();
    await zeige(3);
    expect(document.body.textContent).not.toContain("Bei so wenigen Stimmen");
    expect(exists("fieldset")).toBe(true);
  });
});
