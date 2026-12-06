// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { click, exists, mount, query, rerender, unmount } from "@/app/m/qr/_lib/test-dom";
import {
  STANDARD_WARTUNGSTEXT,
  WARTUNGSTEXT_MAX,
  bereinigeWartungshinweis,
  parseWartungshinweis,
  setzeAktivenWartungshinweis,
  wartungshinweisKennung,
  wartungshinweisText,
} from "./index";
import { WARTUNGSHINWEIS_SPEICHER, WartungshinweisLeiste } from "./WartungshinweisLeiste";

describe("Wartungshinweis-Zustand", () => {
  afterEach(() => setzeAktivenWartungshinweis({ an: false, text: "" }));

  it("zeigt nichts, solange er aus ist", () => {
    expect(wartungshinweisText()).toBeNull();
  });

  it("zeigt den Text, sobald er an ist", () => {
    setzeAktivenWartungshinweis({ an: true, text: "Heute ab 18 Uhr Wartung." });
    expect(wartungshinweisText()).toBe("Heute ab 18 Uhr Wartung.");
  });

  it("nimmt bei leerem Text den Standard und kürzt zu lange Texte", () => {
    expect(bereinigeWartungshinweis({ an: true, text: "   " }).text).toBe(STANDARD_WARTUNGSTEXT);
    expect(bereinigeWartungshinweis({ an: true, text: "x".repeat(500) }).text).toHaveLength(WARTUNGSTEXT_MAX);
    expect(bereinigeWartungshinweis({ an: "1", text: "a\n  b" })).toEqual({ an: false, text: "a b" });
  });

  it("liest einen kaputten gespeicherten Wert als aus", () => {
    expect(parseWartungshinweis("{kaputt").an).toBe(false);
    expect(parseWartungshinweis(undefined).an).toBe(false);
    expect(parseWartungshinweis(JSON.stringify({ an: true, text: "X" }))).toEqual({ an: true, text: "X" });
  });

  it("gibt verschiedenen Texten verschiedene Kennungen", () => {
    expect(wartungshinweisKennung("a")).not.toBe(wartungshinweisKennung("b"));
    expect(wartungshinweisKennung("a")).toBe(wartungshinweisKennung("a"));
  });
});

describe("WartungshinweisLeiste", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(unmount);

  it("rendert im Server-HTML nichts, damit Geschlossenes nicht aufblitzt", () => {
    expect(renderToString(<WartungshinweisLeiste text="Wartung" />)).toBe("");
  });

  it("zeigt den Text und merkt sich das Schließen je Text", async () => {
    await mount(<WartungshinweisLeiste text="Wartung am Samstag" />);
    expect(query('[data-testid="wartungshinweis"]').textContent).toContain("Wartung am Samstag");
    expect(query('[data-testid="wartungshinweis"]').getAttribute("role")).toBe("status");

    await click('button[aria-label="Hinweis schließen"]');
    expect(exists('[data-testid="wartungshinweis"]')).toBe(false);
    expect(window.localStorage.getItem(WARTUNGSHINWEIS_SPEICHER)).toBe(wartungshinweisKennung("Wartung am Samstag"));

    await rerender(<WartungshinweisLeiste text="Wartung heute ab 18 Uhr" />);
    expect(exists('[data-testid="wartungshinweis"]')).toBe(true);
  });

  it("bleibt geschlossen, wenn dieses Gerät den Text schon geschlossen hat", async () => {
    window.localStorage.setItem(WARTUNGSHINWEIS_SPEICHER, wartungshinweisKennung("Wartung"));
    await mount(<WartungshinweisLeiste text="Wartung" />);
    expect(exists('[data-testid="wartungshinweis"]')).toBe(false);
  });

  it("zeigt nichts ohne Text", async () => {
    await mount(<WartungshinweisLeiste text={null} />);
    expect(exists('[data-testid="wartungshinweis"]')).toBe(false);
  });
});
