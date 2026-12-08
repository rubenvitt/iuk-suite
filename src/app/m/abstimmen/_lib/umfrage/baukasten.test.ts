import { describe, expect, it } from "vitest";
import {
  ART_INFO, artWechseln, dupliziere, entferne, fragenNummern, neueFrage, optionAnfuegen, optionEntfernen, verschiebe, vorschauFragen,
} from "./baukasten";
import { FRAGE_ARTEN, fragenSchema, strukturSignatur, type Frage } from "./fragen";

let n = 0;
const id = () => `id-${++n}`;

const EINFACH: Frage = { id: "f1", art: "einfach", titel: "Wie war es?", hilfe: "Ehrlich", pflicht: true, sonstiges: true, optionen: [{ id: "a", text: "Gut" }, { id: "b", text: "Schlecht" }] };
const ZAHL: Frage = { id: "f2", art: "zahl", titel: "Wie viele?", pflicht: false, min: 0, max: 10 };

describe("neueFrage", () => {
  it("jede Art ergibt eine Frage, die das Schema annimmt", () => {
    for (const art of FRAGE_ARTEN) {
      const f = neueFrage(art, id);
      expect(f.art).toBe(art);
      expect(fragenSchema.safeParse([f]).success).toBe(true);
    }
  });

  it("Auswahlarten beginnen mit einer leeren Option, die Skala mit 1–5", () => {
    expect(neueFrage("mehrfach", id).optionen).toHaveLength(1);
    expect(neueFrage("skala", id).skala).toEqual({ bis: 5 });
    expect(neueFrage("abschnitt", id).pflicht).toBe(false);
  });

  it("jede Art hat Titel, Satz und Zeichen", () => {
    for (const art of FRAGE_ARTEN) {
      expect(ART_INFO[art].titel).not.toBe("");
      expect(ART_INFO[art].satz).toMatch(/\.$/);
    }
  });
});

describe("artWechseln", () => {
  it("behält ID, Texte und Pflicht; Optionen bleiben zwischen Auswahlarten", () => {
    const m = artWechseln(EINFACH, "mehrfach");
    expect(m).toMatchObject({ id: "f1", art: "mehrfach", titel: "Wie war es?", hilfe: "Ehrlich", pflicht: true, optionen: EINFACH.optionen });
    expect(m.sonstiges).toBeUndefined();
    expect(artWechseln(EINFACH, "liste").sonstiges).toBe(true);
  });

  it("legt fremde Felder ab und ergänzt, was die neue Art braucht", () => {
    const t = artWechseln(EINFACH, "kurztext");
    expect(t.optionen).toBeUndefined();
    expect(t.sonstiges).toBeUndefined();
    expect(artWechseln(ZAHL, "mehrfach")).toMatchObject({ optionen: [expect.objectContaining({ text: "" })] });
    expect(artWechseln(ZAHL, "mehrfach").min).toBeUndefined();
    expect(artWechseln(ZAHL, "skala").skala).toEqual({ bis: 5 });
    expect(artWechseln(EINFACH, "abschnitt").pflicht).toBe(false);
  });
});

describe("Reihenfolge, Duplizieren, Entfernen", () => {
  const liste = [EINFACH, ZAHL, { ...ZAHL, id: "f3" }];

  it("verschiebe tauscht mit dem Nachbarn und bleibt an den Rändern stehen", () => {
    expect(verschiebe(liste, 1, -1).map((f) => f.id)).toEqual(["f2", "f1", "f3"]);
    expect(verschiebe(liste, 1, 1).map((f) => f.id)).toEqual(["f1", "f3", "f2"]);
    expect(verschiebe(liste, 0, -1)).toBe(liste);
    expect(verschiebe(liste, 2, 1)).toBe(liste);
  });

  it("die Reihenfolge ändert die Struktur-Signatur nicht", () => {
    expect(strukturSignatur(verschiebe(liste, 0, 1))).toBe(strukturSignatur(liste));
  });

  it("dupliziere fügt eine Kopie mit neuen IDs direkt dahinter ein", () => {
    const d = dupliziere(liste, 0, id);
    expect(d).toHaveLength(4);
    expect(d[1]).toMatchObject({ art: "einfach", titel: "Wie war es?", sonstiges: true });
    expect(d[1].id).not.toBe("f1");
    expect(d[1].optionen!.map((o) => o.text)).toEqual(["Gut", "Schlecht"]);
    expect(d[1].optionen!.map((o) => o.id)).not.toEqual(["a", "b"]);
    expect(fragenSchema.safeParse(d).success).toBe(true);
  });

  it("entferne nimmt genau eine Frage heraus", () => {
    expect(entferne(liste, 1).map((f) => f.id)).toEqual(["f1", "f3"]);
  });
});

describe("Optionen", () => {
  it("optionAnfuegen setzt eine leere Option hinter die angegebene", () => {
    const { frage, neueId } = optionAnfuegen(EINFACH, 0, id);
    expect(frage.optionen!.map((o) => o.text)).toEqual(["Gut", "", "Schlecht"]);
    expect(frage.optionen![1].id).toBe(neueId);
    expect(optionAnfuegen(EINFACH, undefined, id).frage.optionen!.map((o) => o.text)).toEqual(["Gut", "Schlecht", ""]);
  });

  it("optionEntfernen lässt die letzte Option stehen", () => {
    expect(optionEntfernen(EINFACH, "a").optionen!.map((o) => o.id)).toEqual(["b"]);
    const eine = optionEntfernen(EINFACH, "a");
    expect(optionEntfernen(eine, "b")).toBe(eine);
  });
});

describe("Nummern und Vorschau", () => {
  it("fragenNummern zählt nur Fragen, keine Zwischenüberschriften", () => {
    const s: Frage = { id: "s", art: "abschnitt", titel: "Teil", pflicht: false };
    expect(fragenNummern([s, EINFACH, s, ZAHL])).toEqual([null, 1, null, 2]);
  });

  it("vorschauFragen füllt leere Texte mit Platzhaltern, ohne die Eingabe zu ändern", () => {
    const leer: Frage = { ...EINFACH, titel: " ", optionen: [{ id: "a", text: "" }, { id: "b", text: "Nein" }] };
    const v = vorschauFragen([leer]);
    expect(v[0].titel).toBe("Frage ohne Text");
    expect(v[0].optionen!.map((o) => o.text)).toEqual(["Option 1", "Nein"]);
    expect(leer.titel).toBe(" ");
  });
});
