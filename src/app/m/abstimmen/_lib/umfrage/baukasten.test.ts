import { describe, expect, it } from "vitest";
import { bereitZumOeffnen } from "./bereit";
import {
  ART_INFO, artWechseln, aufStrukturZurueck, dupliziere, speicherbarOffen, entferne, fragenNummern, neueFrage, optionAnfuegen, optionEntfernen,
  strukturVerlust, verschiebe, vorschauFragen, zurueckgehaltenerInhalt,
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

describe("speicherbarOffen — Leeres hält nur sich selbst zurück", () => {
  const basis: Frage[] = [EINFACH, { id: "f2", art: "kurztext", titel: "Was fehlt?", pflicht: false }];

  it("ohne Leeres geht alles hinaus, auch Tippfehler-Korrekturen", () => {
    const lokal = [{ ...EINFACH, titel: "Wie war es denn?" }, basis[1]];
    expect(speicherbarOffen(lokal, basis)).toEqual(lokal);
  });

  it("eine leere neue Option fehlt, die Korrektur daneben geht hinaus", () => {
    const lokal: Frage[] = [{ ...EINFACH, titel: "Korrigiert", optionen: [...EINFACH.optionen!, { id: "neu", text: " " }] }, basis[1]];
    const r = speicherbarOffen(lokal, basis);
    expect(r[0].titel).toBe("Korrigiert");
    expect(r[0].optionen!.map((o) => o.id)).toEqual(["a", "b"]);
    expect(bereitZumOeffnen(r)).toEqual([]);
  });

  it("ein geleerter gespeicherter Text behält den gespeicherten; eine leere neue Frage wartet ganz", () => {
    const lokal: Frage[] = [
      { ...EINFACH, titel: "", optionen: [{ id: "a", text: "" }, { id: "b", text: "Mies" }] },
      basis[1],
      { id: "f9", art: "kurztext", titel: "", pflicht: false },
      { id: "f8", art: "einfach", titel: "Neu", pflicht: false, optionen: [{ id: "x", text: "" }] },
    ];
    const r = speicherbarOffen(lokal, basis);
    expect(r.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(r[0].titel).toBe("Wie war es?");
    expect(r[0].optionen).toEqual([{ id: "a", text: "Gut" }, { id: "b", text: "Mies" }]);
    expect(bereitZumOeffnen(r)).toEqual([]);
  });
});

describe("aufStrukturZurueck — Strukturänderungen verwerfen", () => {
  const server: Frage[] = [EINFACH, ZAHL];

  it("Struktur vom Server, Texte und Pflicht aus dem Baukasten, Reihenfolge aus dem Baukasten", () => {
    const lokal: Frage[] = [
      { ...ZAHL, titel: "Wie viele genau?", pflicht: true, art: "kurztext", min: undefined, max: undefined },
      { ...EINFACH, titel: "Wie war's?", pflicht: false, sonstiges: false, optionen: [{ id: "b", text: "Mau" }, { id: "neu", text: "Mittel" }] },
      { id: "f7", art: "janein", titel: "Neu", pflicht: false },
    ];
    const r = aufStrukturZurueck(lokal, server);
    expect(strukturSignatur(r)).toBe(strukturSignatur(server));
    expect(r.map((f) => f.id)).toEqual(["f2", "f1"]);
    expect(r[0]).toMatchObject({ art: "zahl", min: 0, max: 10, titel: "Wie viele genau?", pflicht: true });
    expect(r[1]).toMatchObject({ titel: "Wie war's?", pflicht: false, sonstiges: true });
    expect(r[1].optionen).toEqual([{ id: "a", text: "Gut" }, { id: "b", text: "Mau" }]);
  });

  it("eine im Baukasten gelöschte Frage kommt zurück, ans Ende", () => {
    expect(aufStrukturZurueck([ZAHL], server).map((f) => f.id)).toEqual(["f2", "f1"]);
  });
});

describe("zurueckgehaltenerInhalt — wann „Gespeichert“ nicht stimmt", () => {
  const basis: Frage[] = [EINFACH];

  it("nur leere Optionen oder eine leere neue Frage: nichts mit Inhalt wartet", () => {
    expect(zurueckgehaltenerInhalt([{ ...EINFACH, optionen: [...EINFACH.optionen!, { id: "n", text: "" }] }], basis)).toBe(false);
    expect(zurueckgehaltenerInhalt([EINFACH, { id: "f9", art: "kurztext", titel: " ", pflicht: false }], basis)).toBe(false);
  });

  it("eine neue Frage mit Titel, aber ohne Option mit Text, wartet mit Inhalt", () => {
    expect(zurueckgehaltenerInhalt([EINFACH, { id: "f9", art: "einfach", titel: "Neu", pflicht: false, optionen: [{ id: "x", text: "" }] }], basis)).toBe(true);
  });

  it("ein neuer Titel einer Frage, deren Optionen alle leer sind, wartet mit Inhalt", () => {
    expect(zurueckgehaltenerInhalt([{ ...EINFACH, titel: "Anders", optionen: [{ id: "x", text: "" }] }], basis)).toBe(true);
    expect(zurueckgehaltenerInhalt([{ ...EINFACH, optionen: [{ id: "x", text: "" }] }], basis)).toBe(false);
    // Ein geleerter gespeicherter Optionstext behält seinen Text: der neue Titel geht mit hinaus.
    expect(zurueckgehaltenerInhalt([{ ...EINFACH, titel: "Anders", optionen: [{ id: "a", text: "" }] }], basis)).toBe(false);
  });
});

describe("strukturVerlust — was das Verwerfen kostet, in Worten", () => {
  it("zählt neue Fragen und Optionen", () => {
    const lokal: Frage[] = [
      { ...EINFACH, optionen: [...EINFACH.optionen!, { id: "neu", text: "Mittel" }] },
      ZAHL,
      { id: "f8", art: "janein", titel: "Neu", pflicht: false },
      { id: "f9", art: "janein", titel: "Auch neu", pflicht: false },
    ];
    expect(strukturVerlust(lokal, [EINFACH, ZAHL])).toBe("2 neue Fragen und 1 neue Option fallen weg, samt ihren Texten.");
  });

  it("nennt Artwechsel und gelöschte Fragen", () => {
    const lokal: Frage[] = [{ ...ZAHL, art: "kurztext", min: undefined, max: undefined }];
    expect(strukturVerlust(lokal, [EINFACH, ZAHL])).toBe("1 Frage bekommt ihre gespeicherte Art zurück. 1 gelöschte Frage kommt zurück.");
  });
});

describe("strukturVerlust — gelöschte Optionen", () => {
  it("nennt Optionen, die das Verwerfen zurückholt (nur bei Fragen, die es noch gibt)", () => {
    const lokal: Frage[] = [{ ...EINFACH, optionen: [EINFACH.optionen![0]] }, ZAHL];
    expect(strukturVerlust(lokal, [EINFACH, ZAHL])).toBe("1 gelöschte Option kommt zurück.");
    const zwei: Frage[] = [{ ...EINFACH, optionen: [] }, ZAHL];
    expect(strukturVerlust(zwei, [EINFACH, ZAHL])).toBe("2 gelöschte Optionen kommen zurück.");
  });

  it("gelöschte Optionen einer gelöschten Frage zählen nur als Frage", () => {
    expect(strukturVerlust([ZAHL], [EINFACH, ZAHL])).toBe("1 gelöschte Frage kommt zurück.");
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
