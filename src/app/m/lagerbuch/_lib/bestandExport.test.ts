import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bestandStatus, bestandExportZeilen, bestandExportDateiname,
  type BestandExportEingabe,
} from "./bestandExport";

function eingabe(p: Partial<BestandExportEingabe> = {}): BestandExportEingabe {
  return {
    name: "Mullbinde 8cm", fach: "A2", kategorie: "Verbandmaterial", bestand: 12, einheit: "Stk.",
    mindestbestand: 20, aktiv: true, unterMindest: true,
    naechsteCharge: { chargenNr: "L-42", verfall: "2026-08" },
    naechsteAblaufText: "faellig 08/26",
    ...p,
  };
}

/** Die drei Faelle 1:1 aus ../lagerbuch/src/lib/bestand-export.test.ts:32-36. */
describe("bestandStatus", () => {
  it("schlaegt alles: inaktiv", () => {
    expect(bestandStatus({ aktiv: false, unterMindest: true })).toBe("inaktiv");
    expect(bestandStatus({ aktiv: false, unterMindest: false })).toBe("inaktiv");
  });
  it("dann Mindestbestand", () => {
    expect(bestandStatus({ aktiv: true, unterMindest: true })).toBe("unter Mindestbestand");
  });
  it("sonst ok", () => {
    expect(bestandStatus({ aktiv: true, unterMindest: false })).toBe("ok");
  });
});

describe("bestandExportZeilen", () => {
  it("bildet die zehn Felder flach ab", () => {
    expect(bestandExportZeilen([eingabe()])[0]).toEqual({
      artikel: "Mullbinde 8cm", fach: "A2", kategorie: "Verbandmaterial", bestand: 12, einheit: "Stk.",
      mindestbestand: 20, status: "unter Mindestbestand",
      charge: "L-42", verfall: "2026-08", hinweis: "faellig 08/26",
    });
  });

  it("setzt „ohne Kategorie“ auf Leerstring, wie Charge und Verfall", () => {
    expect(bestandExportZeilen([eingabe({ kategorie: null })])[0]?.kategorie).toBe("");
  });

  /**
   * LEERSTRING, NICHT "–": in Excel bleibt die Zelle so leer und stoert Filter
   * und Sortierung nicht (bestand-export.ts:48-51). Ein "schoeneres" Zeichen
   * machte jede Filterung ueber diese drei Spalten unbrauchbar.
   */
  it("setzt fehlende Charge, Verfall und Hinweis auf Leerstring", () => {
    const z = bestandExportZeilen([
      eingabe({ naechsteCharge: null, naechsteAblaufText: null }),
    ])[0];
    expect(z.charge).toBe("");
    expect(z.verfall).toBe("");
    expect(z.hinweis).toBe("");
    expect(JSON.stringify(z)).not.toContain("–");  // kein Halbgeviertstrich
  });

  it("behaelt die Reihenfolge der uebergebenen Liste", () => {
    const zeilen = bestandExportZeilen([
      eingabe({ name: "B" }), eingabe({ name: "A" }),
    ]);
    expect(zeilen.map((z) => z.artikel)).toEqual(["B", "A"]);
  });
});

describe("bestandExportDateiname", () => {
  /**
   * ⚠️ HIER STAND „aus LOKALER Zeit", UND DAS IST SEIT DRK-186 FALSCH — der
   * Dateiname entsteht jetzt in `Europe/Berlin` (`core/export/dateiname.ts`),
   * im Browser wie in einem Route Handler. Der alte Testtext wäre nicht nur
   * irreführend, sondern ZUFÄLLIG grün gewesen: `new Date("2026-01-09T00:00")`
   * ohne Zonenangabe wird LOKAL geparst, und auf einer Maschine östlich von
   * Berlin (etwa `TZ=Pacific/Auckland`) ergäbe derselbe Ausdruck den VORTAG.
   * Die Zeitpunkte stehen deshalb jetzt als UTC (`…Z`), also unabhängig davon,
   * wo der Test läuft. Die Zonenrechnung selbst prüft
   * `core/export/dateiname.test.ts`, inklusive verstellter `process.env.TZ`.
   */
  it("liefert bestand-YYYY-MM-DD.xlsx in Europe/Berlin", () => {
    expect(bestandExportDateiname(new Date("2026-07-05T11:37:00Z"))).toBe("bestand-2026-07-05.xlsx");
  });

  it("fuellt Monat und Tag auf zwei Stellen", () => {
    expect(bestandExportDateiname(new Date("2026-01-09T12:00:00Z"))).toBe("bestand-2026-01-09.xlsx");
  });

  /** Der Tageswechsel liegt an der BERLINER Mitternacht: 22:00 UTC im Sommer
   *  ist dort bereits der Folgetag. Genau diese Zeile war im alten Weg
   *  (`getFullYear()/getMonth()/getDate()`) nicht zuzusichern. */
  it("wechselt den Tag an der Berliner Mitternacht, nicht an der von UTC", () => {
    expect(bestandExportDateiname(new Date("2026-07-05T22:30:00Z"))).toBe("bestand-2026-07-06.xlsx");
  });

  it("passt zur Regex, die der E2E prueft", () => {
    expect(bestandExportDateiname(new Date("2026-07-05T10:00:00Z")))
      .toMatch(/^bestand-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });
});

/**
 * KEIN "use client" — Falle 6. `bestandExport.ts` liefert reine Funktionen
 * (`bestandExportZeilen` u.a.), die T165s Client-Insel importiert; mit
 * "use client" bekaeme ein Server-Konsument eine Client-Referenz statt der
 * Funktion. Diese Zusicherung steht nicht im Brief-Testtext (Schritt 1), aber
 * in jeder der drei Nachbardateien desselben Plans (bestellExport.test.ts,
 * bestellText.test.ts:57-60, etikettMasse.test.ts:53-56) — dasselbe Muster hier.
 *
 * K-4: ohneKommentare() statt Rohtext-Scan — `bestandExport.ts`s eigener
 * Kopfkommentar zitiert den Satz „KEIN \"use client\"" woertlich, ein
 * Rohtext-Scan waere auf seiner eigenen Begruendung rot.
 */
describe("Bauform", () => {
  it("traegt kein use client", () => {
    const quelle = readFileSync(join(__dirname, "bestandExport.ts"), "utf8");
    expect(ohneKommentare(quelle)).not.toMatch(/["']use client["']/);
  });
});

/**
 * Kopie von `ohneKommentare()` aus `_lib/bauform.test.ts` (K-4, Regel 1 der
 * Regeldatei fuer Teil 4). `bauform.test.ts` exportiert die Funktion nicht,
 * und diese Datei ist ein anderer Testkoerper, deshalb die lokale Kopie statt
 * eines Re-Exports.
 */
function ohneKommentare(quelle: string): string {
  let imBlock = false;
  return quelle
    .split("\n")
    .map((zeile) => {
      if (imBlock) {
        const zu = zeile.indexOf("*/");
        if (zu === -1) return "";
        imBlock = false;
        return " ".repeat(zu + 2) + zeile.slice(zu + 2);
      }
      const auf = zeile.indexOf("/*");
      if (auf !== -1 && !zeile.slice(0, auf).includes("*/")) {
        const zu = zeile.indexOf("*/", auf + 2);
        if (zu === -1) { imBlock = true; return zeile.slice(0, auf); }
        return zeile.slice(0, auf) + " ".repeat(zu + 2 - auf) + zeile.slice(zu + 2);
      }
      return zeile.trimStart().startsWith("//") ? "" : zeile;
    })
    .join("\n");
}

describe("bestandExportZeilen — ohne Verfall (IDA-380)", () => {
  it("schreibt fuer den Platzhalter 2099-12 „ohne Verfall\" in die Spalte Verfall", () => {
    const [z] = bestandExportZeilen([{
      name: "Dreiecktuch", fach: "A1", kategorie: null, bestand: 3, einheit: "Stk",
      mindestbestand: 1, aktiv: true, unterMindest: false,
      naechsteCharge: { chargenNr: "ohne", verfall: "2099-12" }, naechsteAblaufText: "ohne Verfall",
    }]);
    expect(z!.verfall).toBe("ohne Verfall");
  });
});
