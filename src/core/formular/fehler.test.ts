import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { pruefFehler, pruefSatz, SEITE_VERALTET, zodFehler } from "./fehler";

const schema = z.object({
  name: z.string().min(1, "Der Name fehlt."),
  anzahl: z.number().int().min(1).max(20),
  art: z.enum(["a", "b"]),
  text: z.string().max(5),
  liste: z.array(z.string()).min(1),
});

describe("Prüffehler sagen, was fehlt", () => {
  it("nennt die Sätze der Felder statt auf eine Markierung zu verweisen", () => {
    expect(pruefFehler({ fach: "Gib das Fach an", name: "Der Name fehlt." }))
      .toEqual({ ok: false, fehler: "Gib das Fach an. Der Name fehlt.", feldFehler: { fach: "Gib das Fach an", name: "Der Name fehlt." } });
  });

  it("nennt jeden Satz einmal und höchstens drei", () => {
    expect(pruefSatz({ a: "A.", b: "A.", c: "B.", d: "C.", e: "D." })).toBe("A. B. C. Dazu ein weiterer Punkt.");
    expect(pruefSatz({})).toBe(SEITE_VERALTET);
  });

  it("lässt kein Englisch von zod durch, und der eigene Satz geht vor", () => {
    const e = schema.safeParse({ name: "", anzahl: 30, art: "x", text: "zu lang", liste: [] });
    expect(zodFehler(e.error)).toEqual({
      name: "Der Name fehlt.",
      anzahl: "Die Zahl darf höchstens 20 sein.",
      art: "Bitte einen der angebotenen Werte wählen.",
      text: "Der Text ist zu lang. Höchstens 5 Zeichen sind möglich.",
      liste: "Bitte mindestens einen Eintrag wählen.",
    });
    expect(zodFehler(schema.safeParse({}).error)?.anzahl).toBe("Hier fehlt noch eine Angabe.");
  });

  /** Die Wendungen, mit denen niemand etwas anfangen kann. Wer eine braucht, schreibt den Satz dazu. */
  it("keine nichtssagende Meldung im Quelltext", () => {
    const VERBOTEN = /["'`](?:Bitte die (?:markierten Felder|Angaben) prüfen\.?|Ungültige (?:Eingabe|Anfrage|Auswahl|Antwort)\.?|(?:Speichern|Löschen|Anlegen|Import|Vorschau|Aussondern|Kopieren|Anmerkung|Umbuchen) (?:ist )?(?:fehlgeschlagen|hat nicht geklappt|nicht möglich)\.?)["'`]/;
    const treffer = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
      .filter((d) => /\.tsx?$/.test(d) && !d.includes(".test."))
      .flatMap((d) => readFileSync(join(process.cwd(), "src", d), "utf8").split("\n")
        .flatMap((zeile, i) => (VERBOTEN.test(zeile) ? [`${d}:${i + 1}`] : [])));
    expect(treffer).toEqual([]);
  });
});
