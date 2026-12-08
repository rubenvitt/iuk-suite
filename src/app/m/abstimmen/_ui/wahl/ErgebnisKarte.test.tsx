import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { zaehle } from "../../_lib/wahl/auszaehlung";
import { ergebnisAnzeige } from "../../_lib/wahl/ergebnisAnzeige";
import { ErgebnisKarte } from "./ErgebnisKarte";

const wahl = { titel: "Wahl", art: "auswahl" as const, plaetze: 1, kandidaten: [{ id: "a", name: "Anna", zusatz: null }, { id: "b", name: "Ben", zusatz: null }], ausgegeben: 5 };
const rahmen = { art: "auswahl" as const, kandidatenIds: ["a", "b"], plaetze: 1 };
const html = (n: number, ungueltig = 0) =>
  renderToStaticMarkup(<ErgebnisKarte anzeige={ergebnisAnzeige(wahl, zaehle(Array.from({ length: n }, () => ({ art: "auswahl" as const, gewaehlt: ["a"] })), rahmen, ungueltig))} />);

describe("ErgebnisKarte", () => {
  it("Hinweis auf erkennbare Einzelne bei 1–2 Stimmen, nicht bei 0 oder ab 3", () => {
    const hinweis = "Bei so wenigen Stimmen lässt sich erahnen, wer wie gewählt hat.";
    expect(html(2)).toContain(hinweis);
    expect(html(0)).not.toContain(hinweis);
    expect(html(3)).not.toContain(hinweis);
  });

  it("Ungültige nur, wenn es welche gibt", () => {
    expect(html(3)).not.toContain("Ungültig");
    expect(html(3, 1)).toContain("Ungültig");
  });
});
