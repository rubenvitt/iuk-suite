import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import WahlcodeSeite from "./page";

/** `/w`: Code von Hand. Nur die Form wird geprüft, die Datenbank sieht erst der Stimmzettel. */
async function aufruf(code?: string | string[]): Promise<{ html?: string; ziel?: string }> {
  try {
    const el = (await WahlcodeSeite({ searchParams: Promise.resolve(code === undefined ? {} : { code }) })) as ReactElement;
    return { html: renderToStaticMarkup(el) };
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return { ziel: digest.split(";")[2] };
    throw e;
  }
}

describe("Wahlcode eingeben", () => {
  it("leeres Formular, ohne Meldung", async () => {
    const { html } = await aufruf();
    expect(html).toContain("Wahlcode eingeben");
    expect(html).toContain('name="code"');
    expect(html).toContain('method="get"');
    expect(html).not.toContain('role="alert"');
  });

  it("abgetippt mit Kleinbuchstaben, Leerzeichen und Verwechslern → Stimmzettel in der einen Schreibweise", async () => {
    expect(await aufruf(" k7qm 3xrp 9tdf ")).toEqual({ ziel: "/w/K7QM-3XRP-9TDF" });
    expect(await aufruf("k7qm-3xrp-9tdo")).toEqual({ ziel: "/w/K7QM-3XRP-9TD0" });
    expect(await aufruf("K7QM\t3XRP\n9TDF")).toEqual({ ziel: "/w/K7QM-3XRP-9TDF" });
  });

  it("formloser Code bleibt mit Meldung am Feld stehen", async () => {
    const { html } = await aufruf("123");
    expect(html).toContain("Diesen Code kennen wir nicht.");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('value="123"');
  });

  it("leer abgeschickt: sagt, was fehlt", async () => {
    const { html } = await aufruf("  ");
    expect(html).toContain("Bitte gib deinen Wahlcode ein.");
  });

  it("mehrfacher Parameter gilt nicht als Eingabe", async () => {
    const { html } = await aufruf(["A", "B"]);
    expect(html).not.toContain('role="alert"');
  });
});
