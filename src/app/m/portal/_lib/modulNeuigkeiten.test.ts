import { describe, expect, it } from "vitest";

import type { Neuigkeit } from "@/app/m/portal/_lib/neuigkeiten/auswahl";
import { absatz } from "@/app/m/portal/_lib/neuigkeiten/typen";
import {
  MODUL_NEUIGKEITEN_HOECHSTENS, modulNeuigkeitenDaten, ungeleseneImModul,
} from "@/app/m/portal/_lib/modulNeuigkeiten";

function n(modul: string, slug: string, datum: string): Neuigkeit {
  return { modul, slug, datum, uhrzeit: "12:00", titel: `Titel ${slug}`, inhalt: [absatz("Text.")], modulTitel: modul.toUpperCase(), icon: "apps" };
}

// Neueste zuerst, wie `ALLE_NOTIZEN`.
const ALLE = [
  n("lagerbuch", "c", "2026-11-20"),
  n("wartung", "w", "2026-11-19"),
  n("lagerbuch", "b", "2026-11-18"),
  n("lagerbuch", "a", "2026-11-01"),
];
const HEUTE = "2026-11-21";

describe("ungeleseneImModul", () => {
  it("nimmt ohne jeden Stand nur die Notizen des Moduls aus dem Erstbesuchsfenster", () => {
    // 14 Tage vor dem 21. ist der 7. — `a` vom 1. liegt davor.
    expect(ungeleseneImModul(ALLE, "lagerbuch", null, null, HEUTE).map((x) => x.slug)).toEqual(["c", "b"]);
  });

  it("zeigt ohne Erstbesuch und ohne Stand nichts — mit Stand aber wie sonst", () => {
    expect(ungeleseneImModul(ALLE, "lagerbuch", null, null, HEUTE, false)).toEqual([]);
    const alt = { bis: "2000-01-01", schluessel: [] };
    expect(ungeleseneImModul(ALLE, "lagerbuch", alt, null, HEUTE, false).map((x) => x.slug)).toEqual(["c", "b", "a"]);
  });

  it("zeigt nicht, was die Person auf der Neuigkeiten-Seite schon gesehen hat", () => {
    const portal = { bis: "2026-11-18", schluessel: ["lagerbuch/b"] };
    expect(ungeleseneImModul(ALLE, "lagerbuch", portal, null, HEUTE).map((x) => x.slug)).toEqual(["c"]);
  });

  it("zeigt nicht, was im Modul schon gelesen ist — und das gilt nur für dieses Modul", () => {
    const imModul = { bis: "2026-11-20", schluessel: ["lagerbuch/c"] };
    expect(ungeleseneImModul(ALLE, "lagerbuch", null, imModul, HEUTE)).toEqual([]);
    expect(ungeleseneImModul(ALLE, "wartung", null, null, HEUTE).map((x) => x.slug)).toEqual(["w"]);
  });

  it("zeigt eine Notiz, die nach dem Lesen im Modul dazukam", () => {
    const imModul = { bis: "2026-11-18", schluessel: ["lagerbuch/b"] };
    expect(ungeleseneImModul(ALLE, "lagerbuch", null, imModul, HEUTE).map((x) => x.slug)).toEqual(["c"]);
  });
});

describe("modulNeuigkeitenDaten", () => {
  it("ist null, wenn es nichts Ungelesenes gibt", () => {
    expect(modulNeuigkeitenDaten("lagerbuch", [], "https://iuk-ue.de")).toBeNull();
  });

  it("zeigt höchstens drei, zählt alle und verlinkt auf die jüngste", () => {
    const viele = Array.from({ length: 5 }, (_, i) => n("lagerbuch", `s${i}`, `2026-11-2${5 - i}`));
    const daten = modulNeuigkeitenDaten("lagerbuch", viele, "https://iuk-ue.de")!;
    expect(daten.eintraege).toHaveLength(MODUL_NEUIGKEITEN_HOECHSTENS);
    expect(daten.anzahl).toBe(5);
    expect(daten.modulTitel).toBe("LAGERBUCH");
    expect(daten.eintraege[0]).toMatchObject({ slug: "s0", datumText: "25. November 2026" });
    expect(daten.alleHref).toBe("https://iuk-ue.de/neuigkeiten#s0");
    expect(daten.ausblendenAuf).toBeNull();
  });

  it("blendet sich im Portal auf der Neuigkeiten-Seite aus und kommt ohne Portal-Adresse aus", () => {
    const daten = modulNeuigkeitenDaten("portal", [n("portal", "p", "2026-11-20")], null)!;
    expect(daten.ausblendenAuf).toBe("/neuigkeiten");
    expect(daten.alleHref).toBeNull();
  });

  it("gibt nur Serialisierbares über die RSC-Grenze", () => {
    const daten = modulNeuigkeitenDaten("lagerbuch", ALLE.slice(0, 1), "https://iuk-ue.de");
    expect(JSON.parse(JSON.stringify(daten))).toEqual(daten);
  });
});
