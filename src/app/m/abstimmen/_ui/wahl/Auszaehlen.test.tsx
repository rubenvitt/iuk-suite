// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, exists, fill, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";
import { fingerabdruck } from "../../_lib/wahl/oberflaeche";
import { erzeugeAuszaehlschluessel, verschluesseleStimmzettel } from "../../_lib/wahl/urne/krypto";

const urneLaden = vi.hoisted(() => vi.fn());
const auszaehlen = vi.hoisted(() => vi.fn());
vi.mock("../../_actions/wahl", () => ({
  urneLaden: (...a: unknown[]) => urneLaden(...a),
  auszaehlen: (...a: unknown[]) => auszaehlen(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { Auszaehlen } from "./Auszaehlen";

async function warte(bis: () => boolean) {
  for (let i = 0; i < 100 && !bis(); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

beforeEach(() => { urneLaden.mockReset(); auszaehlen.mockReset(); });
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); });

describe("Auszaehlen", () => {
  it("zeigt den Fingerabdruck des erwarteten Schlüssels, aus dem öffentlichen Schlüssel der Wahl", async () => {
    const s = await erzeugeAuszaehlschluessel();
    await mount(<App><Auszaehlen wahlId="w1" oeffentlich={s.oeffentlich} stimmen={3} /></App>);
    const text = query("[data-rolle='erwarteter-schluessel']").textContent!;
    expect(text).toContain("Erwarteter Schlüssel");
    expect(text).toContain(fingerabdruck(s.oeffentlich));
    expect(fingerabdruck(s.oeffentlich)).toMatch(/^[A-Z0-9_-]{6}$/);
  });

  it("ohne WebCrypto: bleibender Hinweis, Auszählen gesperrt", async () => {
    const s = await erzeugeAuszaehlschluessel();
    vi.stubGlobal("crypto", {});
    await mount(<App><Auszaehlen wahlId="w1" oeffentlich={s.oeffentlich} stimmen={3} /></App>);
    expect(exists("[data-rolle='ohne-krypto']")).toBe(true);
    expect(query("[data-rolle='ohne-krypto']").textContent).toContain("sichere Verbindung");
    expect(query<HTMLButtonElement>("[data-rolle='auszaehlen-start']").disabled).toBe(true);
    expect(urneLaden).not.toHaveBeenCalled();
  });

  it("ein fremder Schlüssel: klare Meldung, keine Action", async () => {
    const richtig = await erzeugeAuszaehlschluessel();
    const fremd = await erzeugeAuszaehlschluessel();
    await mount(<App><Auszaehlen wahlId="w1" oeffentlich={richtig.oeffentlich} stimmen={3} /></App>);
    await fill("#auszaehlen-schluessel", fremd.privat);
    await click("[data-rolle='auszaehlen-start']");
    await warte(() => !!document.querySelector("[data-rolle='auszaehlen-meldung']"));
    expect(query("[data-rolle='auszaehlen-meldung']").textContent).toContain("Dieser Schlüssel passt nicht zu dieser Wahl.");
    expect(urneLaden).not.toHaveBeenCalled();
    expect(auszaehlen).not.toHaveBeenCalled();
  });

  it("Text ohne Schlüssel: dieselbe Meldung, keine Action", async () => {
    const richtig = await erzeugeAuszaehlschluessel();
    await mount(<App><Auszaehlen wahlId="w1" oeffentlich={richtig.oeffentlich} stimmen={3} /></App>);
    await fill("#auszaehlen-schluessel", "irgendwas");
    await click("[data-rolle='auszaehlen-start']");
    await warte(() => !!document.querySelector("[data-rolle='auszaehlen-meldung']"));
    expect(query("[data-rolle='auszaehlen-meldung']").textContent).toContain("Dieser Schlüssel passt nicht zu dieser Wahl.");
    expect(urneLaden).not.toHaveBeenCalled();
  });

  it("der richtige Schlüssel: je Urnenzeile ein Zettelschlüssel, kaputte als nicht lesbarer Platzhalter, nie der Auszählschlüssel", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const a = await verschluesseleStimmzettel({ art: "auswahl", enthaltung: true }, s.oeffentlich, "w1");
    const b = await verschluesseleStimmzettel({ art: "auswahl", gewaehlt: ["k1"] }, s.oeffentlich, "w1");
    urneLaden.mockResolvedValue({ ok: true, daten: [{ id: "u1", chiffre: a }, { id: "u2", chiffre: b }, { id: "u3", chiffre: "kaputt" }] });
    auszaehlen.mockResolvedValue({ ok: true, daten: null });
    await mount(<App><Auszaehlen wahlId="w1" oeffentlich={s.oeffentlich} stimmen={3} /></App>);
    // Wie aus der Datei: Text drumherum, der Schlüssel auf eigener Zeile.
    await fill("#auszaehlen-schluessel", `Auszählschlüssel\n\n${s.privat}\n`);
    await click("[data-rolle='auszaehlen-start']");
    await warte(() => auszaehlen.mock.calls.length > 0);
    expect(urneLaden).toHaveBeenCalledWith("w1");
    const [id, zettel] = auszaehlen.mock.calls[0] as [string, { urneId: string; zettelSchluessel: string }[]];
    expect(id).toBe("w1");
    expect(zettel.map((z) => z.urneId).sort()).toEqual(["u1", "u2", "u3"]);
    expect(zettel.find((z) => z.urneId === "u3")!.zettelSchluessel.length).toBeGreaterThan(0);
    expect(zettel.find((z) => z.urneId === "u1")!.zettelSchluessel).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(auszaehlen.mock.calls)).not.toContain("ABST1.");
  });
});
