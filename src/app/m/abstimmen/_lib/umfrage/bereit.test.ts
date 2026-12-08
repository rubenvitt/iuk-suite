import { describe, expect, it } from "vitest";
import { bereitZumOeffnen } from "./bereit";
import type { Frage } from "./fragen";

const EINFACH: Frage = { id: "f1", art: "einfach", titel: "Wie war es?", pflicht: true, optionen: [{ id: "a", text: "Gut" }, { id: "b", text: "Schlecht" }] };
const TEXT: Frage = { id: "f2", art: "kurztext", titel: "Was fehlt?", pflicht: false };
const ABSCHNITT: Frage = { id: "s1", art: "abschnitt", titel: "Teil 2", pflicht: false };

describe("bereitZumOeffnen", () => {
  it("eine fertige Umfrage hat keine Probleme", () => {
    expect(bereitZumOeffnen([ABSCHNITT, EINFACH, TEXT])).toEqual([]);
  });

  it("ohne echte Frage — eine Zwischenüberschrift zählt nicht", () => {
    expect(bereitZumOeffnen([])).toEqual([{ frageId: null, text: "Die Umfrage braucht mindestens eine Frage." }]);
    expect(bereitZumOeffnen([ABSCHNITT])).toEqual([{ frageId: null, text: "Die Umfrage braucht mindestens eine Frage." }]);
  });

  it("leere Fragetexte nennen die Nummer der Frage; Zwischenüberschriften zählen nicht mit", () => {
    expect(bereitZumOeffnen([ABSCHNITT, EINFACH, { ...TEXT, titel: "   " }])).toEqual([
      { frageId: "f2", text: "Frage 2 braucht einen Text." },
    ]);
    expect(bereitZumOeffnen([{ ...ABSCHNITT, titel: "" }, EINFACH])).toEqual([
      { frageId: "s1", text: "Eine Zwischenüberschrift braucht einen Text." },
    ]);
  });

  it("leere Optionen werden je Option genannt", () => {
    const f: Frage = { ...EINFACH, optionen: [{ id: "a", text: "Gut" }, { id: "b", text: "" }, { id: "c", text: " " }] };
    expect(bereitZumOeffnen([f])).toEqual([
      { frageId: "f1", text: "Frage 1: Option 2 ist leer." },
      { frageId: "f1", text: "Frage 1: Option 3 ist leer." },
    ]);
  });

  it("Optionen an Arten ohne Optionen stören nicht", () => {
    expect(bereitZumOeffnen([{ ...TEXT, optionen: [{ id: "x", text: "" }] }])).toEqual([]);
  });
});
