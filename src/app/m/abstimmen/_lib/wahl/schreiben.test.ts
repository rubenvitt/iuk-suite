import { describe, expect, it } from "vitest";
import { MAX_KANDIDIERENDE, neueKandidaten, wahlEingabe } from "./schreiben";
import { wahlArt } from "./art";
import { passtInUrne } from "./urne/krypto";

const LANG = "Ä".repeat(120);

/** Die größte Wahl, die die Eingabe zulässt: `MAX_KANDIDIERENDE` Personen mit höchstens langen Namen. */
function groessteEingabe(plaetze: number) {
  return wahlEingabe.parse({
    titel: "Wahl",
    plaetze,
    reihenfolge: "eingabe",
    kandidaten: Array.from({ length: MAX_KANDIDIERENDE }, () => ({ name: LANG, zusatz: "z".repeat(200) })),
  });
}

describe("neueKandidaten — die Höchstzahl passt ins 1024-Byte-Padding", () => {
  it("MAX_KANDIDIERENDE Personen mit längsten Namen passen im Modus „einzeln“ (alle Plätze)", () => {
    const e = groessteEingabe(MAX_KANDIDIERENDE);
    expect(wahlArt(e.kandidaten.length, e.plaetze)).toBe("einzeln");
    const liste = neueKandidaten(e);
    expect(liste).not.toBeNull();
    expect(liste).toHaveLength(MAX_KANDIDIERENDE);
    expect(new Set(liste!.map((k) => k.id)).size).toBe(MAX_KANDIDIERENDE);
  });

  it("und im Modus „auswahl“ mit den meisten Plätzen, die noch eine Auswahl sind", () => {
    const e = groessteEingabe(MAX_KANDIDIERENDE - 1);
    expect(wahlArt(e.kandidaten.length, e.plaetze)).toBe("auswahl");
    expect(neueKandidaten(e)).not.toBeNull();
  });

  it("die Kandidaten-IDs sind kurz genug: ein Zettel mit MAX_KANDIDIERENDE + 5 Personen passt auch noch", () => {
    const ids = neueKandidaten(groessteEingabe(MAX_KANDIDIERENDE))!.map((k) => k.id);
    const mehr = [...ids, ...ids.slice(0, 5).map((id) => `${id}x`)];
    expect(passtInUrne({ art: "einzeln", kandidatenIds: mehr, plaetze: mehr.length })).toBe(true);
  });
});
