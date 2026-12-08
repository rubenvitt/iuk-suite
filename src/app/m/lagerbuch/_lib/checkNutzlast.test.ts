import { describe, it, expect } from "vitest";
import { checkNutzlast, zaehleAblaufende, geraetBeantwortet,
         type CheckZaehlung } from "./checkNutzlast";
import { ausZivilzeit } from "./zeit";

const LEER: CheckZaehlung = { ist: {}, nachfuell: {}, geraete: {}, druck: {}, verfaelle: {} };
const BASIS = {
  fahrzeugId: "rtw-1",
  positionen: [
    { id: "sp1", artikelId: "a1", soll: 4 },
    { id: "sp2", artikelId: "a1", soll: 2 },   // DERSELBE Artikel, zweites Fach
    { id: "sp3", artikelId: "a2", soll: 1 },
  ],
  geraete: [{ id: "g1" }, { id: "g2" }],
  flaschen: [{ id: "f1", nennfuelldruckBar: 200 }, { id: "f2", nennfuelldruckBar: 300 }],
};

describe("checkNutzlast — die vier Vorbelegungen (§5.8.1)", () => {
  it("ein fehlender Ist-Wert ergibt 0 — NICHT mehr das Soll (DRK-304)", () => {
    /*
     * Die Vorbelegung auf das Soll war die Aktion „Alles auf Soll", die DRK-304
     * entfernt. Hier steht, was die Nutzlast daraus macht: dasselbe, was die
     * Oberflaeche anzeigt. Faellt die Zeile auf `?? p.soll` zurueck, schickte
     * diese Funktion still etwas anderes, als auf dem Schirm stand — und die
     * Soll-Werte sind deshalb je Position VERSCHIEDEN (4/2/1), damit die
     * Zusicherung nicht zufaellig auch fuer einen einheitlichen Wert traegt.
     */
    const n = checkNutzlast({ ...BASIS, z: LEER });
    expect(n.positionen).toEqual([
      { sollPositionId: "sp1", ist: 0, nachfuellMenge: 0, boxMenge: 0 },
      { sollPositionId: "sp2", ist: 0, nachfuellMenge: 0, boxMenge: 0 },
      { sollPositionId: "sp3", ist: 0, nachfuellMenge: 0, boxMenge: 0 },
    ]);
  });

  it("ein gezaehlter Wert schlaegt die Vorbelegung — auch die 0", () => {
    // `??` und NICHT `||`: eine gezaehlte 0 ist eine Aussage („Fach leer"). Mit
    // `||` faellt sie auf den Fallback zurueck — seit DRK-304 ebenfalls 0, was
    // den Fehler UNSICHTBAR machte. Deshalb prueft die Zeile unten einen Wert,
    // den `||` verfaelschen WUERDE: `sp1` auf 3 gezaehlt, Soll 4.
    const n = checkNutzlast({ ...BASIS, z: { ...LEER, ist: { sp1: 0, sp2: 3 } } });
    expect(n.positionen[0]).toEqual({ sollPositionId: "sp1", ist: 0, nachfuellMenge: 0, boxMenge: 0 });
    expect(n.positionen[1]).toEqual({ sollPositionId: "sp2", ist: 3, nachfuellMenge: 0, boxMenge: 0 });
  });

  it("es werden ALLE Positionen gesendet, auch unveraenderte", () => {
    expect(checkNutzlast({ ...BASIS, z: { ...LEER, ist: { sp2: 1 } } }).positionen).toHaveLength(3);
  });

  it("IDA-377: ein unbeantwortetes Gerät wird NICHT gesendet — keine Vorbelegung auf „In Ordnung“", () => {
    const n = checkNutzlast({ ...BASIS, z: LEER });
    expect(n.geraete).toEqual([]);
    // Vorhanden, aber ohne Zustand, ist ebenfalls nicht beantwortet.
    const halb = checkNutzlast({ ...BASIS, z: { ...LEER, geraete: { g1: { vorhanden: true } } } });
    expect(halb.geraete).toEqual([]);
  });

  it("IDA-377: „fehlt“ ist eine Antwort und trägt keinen Zustand", () => {
    const n = checkNutzlast({
      ...BASIS, z: { ...LEER, geraete: { g1: { vorhanden: false, zustand: "In Ordnung" } } },
    });
    expect(n.geraete).toEqual([{ geraetId: "g1", vorhanden: false }]);
  });

  it("IDA-377: ein nicht abgelesener Druck wird NICHT gesendet — keine Vorbelegung auf den Nennfülldruck", () => {
    expect(checkNutzlast({ ...BASIS, z: LEER }).flaschen).toEqual([]);
  });

  it("ein abgelesener Druck von 0 wird gesendet", () => {
    expect(checkNutzlast({ ...BASIS, z: { ...LEER, druck: { f1: 0 } } }).flaschen)
      .toEqual([{ flascheId: "f1", druckBar: 0 }]);
  });

  it("IDA-448: sendet den Verfall nur beim Tausch oder solange keiner erfasst ist", () => {
    const flaschen = [
      { id: "f1", nennfuelldruckBar: 200, verfallErfasst: true },
      { id: "f2", nennfuelldruckBar: 300 },
      { id: "f3", nennfuelldruckBar: 200, verfallErfasst: true },
    ];
    const n = checkNutzlast({
      ...BASIS, flaschen,
      z: {
        ...LEER,
        druck: { f1: 190, f2: 280, f3: 200 },
        tausch: { f3: true },
        o2Verfall: { f1: "2030-01", f2: "2028-04", f3: "2029-11" },
      },
    });
    expect(n.flaschen).toEqual([
      { flascheId: "f1", druckBar: 190 },
      { flascheId: "f2", druckBar: 280, verfall: "2028-04" },
      { flascheId: "f3", druckBar: 200, getauscht: true, verfall: "2029-11" },
    ]);
  });

  it("IDA-448: ein unvollständiger Monat wird ausgelassen, nicht gesendet", () => {
    const n = checkNutzlast({ ...BASIS, z: { ...LEER, druck: { f1: 190 }, o2Verfall: { f1: "2028-" } } });
    expect(n.flaschen).toEqual([{ flascheId: "f1", druckBar: 190 }]);
  });
});

describe("checkNutzlast — IDA-461: das Ablaufdatum des Erste-Hilfe-Kastens", () => {
  const mit = (ablaufMonat: string | undefined, antwort: Record<string, unknown>) => checkNutzlast({
    ...BASIS, geraete: [{ id: "g1", ablaufMonat }],
    z: { ...LEER, geraete: { g1: { vorhanden: true, zustand: "In Ordnung", ...antwort } } },
  }).geraete[0];

  it("sendet den abgelesenen Monat, wenn er vom gespeicherten abweicht", () => {
    expect(mit("", { ablauf: "2031-05" })).toEqual({
      geraetId: "g1", vorhanden: true, zustand: "In Ordnung", ablauf: "2031-05",
    });
    expect(mit("2026-10", { ablauf: "2031-05" }).ablauf).toBe("2031-05");
  });

  it("sendet nichts, wenn der Monat stimmt, fehlt oder halb getippt ist", () => {
    expect(mit("2031-05", { ablauf: "2031-05" })).not.toHaveProperty("ablauf");
    expect(mit("2031-05", {})).not.toHaveProperty("ablauf");
    expect(mit("2031-05", { ablauf: "" })).not.toHaveProperty("ablauf");
    expect(mit("", { ablauf: "2031-1" })).not.toHaveProperty("ablauf");
  });

  it("ein Gerät ohne Ablauffeld sendet nie einen Monat — auch nicht aus einem alten Entwurf", () => {
    expect(mit(undefined, { ablauf: "2031-05" })).not.toHaveProperty("ablauf");
  });

  it("ein fehlender Kasten trägt kein Datum", () => {
    expect(mit("", { vorhanden: false, ablauf: "2031-05" })).toEqual({ geraetId: "g1", vorhanden: false });
  });
});

describe("geraetBeantwortet — IDA-377", () => {
  it("beantwortet ist „fehlt“ oder ein gewählter Zustand", () => {
    expect(geraetBeantwortet(undefined)).toBe(false);
    expect(geraetBeantwortet({})).toBe(false);
    expect(geraetBeantwortet({ vorhanden: true })).toBe(false);
    expect(geraetBeantwortet({ bemerkung: "x" })).toBe(false);
    expect(geraetBeantwortet({ vorhanden: false })).toBe(true);
    expect(geraetBeantwortet({ vorhanden: true, zustand: "Defekt" })).toBe(true);
  });
});

describe("checkNutzlast — der Geraete-Override-Pfad (Review-Fix T43)", () => {
  /**
   * `z.geraete[g.id] ?? GERAET_VORBELEGUNG`: bislang befuhr KEIN Test den
   * Override-Zweig selbst — jeder Fall liess `z.geraete` leer. Eine Mutation, die
   * die Vorbelegung erzwingt und `z.geraete` gar nicht mehr liest, blieb dadurch
   * unentdeckt gruen. `toEqual` statt `toMatchObject`, weil bei einer Nutzlast das
   * UEBERZAEHLIGE Feld die gefaehrlichere Richtung ist: was mitgeschickt wird,
   * landet in `checks.ergebnis` und damit in Produktionsdaten (T37).
   */
  it("ein gemeldeter Wert MIT bemerkung schlaegt die Vorbelegung und traegt sie mit", () => {
    const n = checkNutzlast({
      ...BASIS,
      z: { ...LEER, geraete: { g1: { vorhanden: false, zustand: "Defekt", bemerkung: "Kabel gerissen" } } },
    });
    expect(n.geraete[0]).toEqual({
      geraetId: "g1", vorhanden: false, bemerkung: "Kabel gerissen",
    });
  });

  it("ein gemeldeter Wert OHNE bemerkung traegt KEIN bemerkung-Feld", () => {
    const n = checkNutzlast({
      ...BASIS,
      z: { ...LEER, geraete: { g1: { vorhanden: true, zustand: "Gebrauchsspuren" } } },
    });
    expect(n.geraete[0]).toEqual({ geraetId: "g1", vorhanden: true, zustand: "Gebrauchsspuren" });
    // `toEqual` normalisiert einen Wert `undefined` als gleichwertig zu einem
    // fehlenden Schluessel (Review-Fix T43, Runde 2) — ein UNBEDINGTES
    // `bemerkung: a.bemerkung` bliebe damit unentdeckt. Die Zusage betrifft den
    // Schluessel selbst, deshalb hier ausdruecklich geprueft.
    expect("bemerkung" in n.geraete[0]).toBe(false);
  });
});

describe("checkNutzlast — die Verfaelle sind die EINE Ausnahme", () => {
  it("sendet NUR die geaenderten", () => {
    /**
     * `CheckFlow.tsx:153-155`. Ein FEHLENDER Eintrag heisst „unangetastet"
     * (`check.ts:151-152`). Wer das mit der Alles-senden-Konvention der uebrigen
     * Listen „vereinheitlicht", LOESCHT bei jedem Check jede Verfallsangabe, die
     * niemand angefasst hat.
     */
    // IDA-412: geschlüsselt nach Fach (sollPositionId).
    const n = checkNutzlast({ ...BASIS, z: { ...LEER, verfaelle: { sp1: "2026-09" } } });
    expect(n.verfaelle).toEqual([{ sollPositionId: "sp1", verfall: "2026-09" }]);
  });

  it("ein LEERER String wird zu null — das ist 'loeschen', nicht 'unangetastet'", () => {
    expect(checkNutzlast({ ...BASIS, z: { ...LEER, verfaelle: { sp1: "" } } }).verfaelle)
      .toEqual([{ sollPositionId: "sp1", verfall: null }]);
    expect(checkNutzlast({ ...BASIS, z: { ...LEER, verfaelle: { sp2: null } } }).verfaelle)
      .toEqual([{ sollPositionId: "sp2", verfall: null }]);
  });

  it("`undefined` wird gar nicht gesendet", () => {
    expect(checkNutzlast({ ...BASIS, z: { ...LEER, verfaelle: { a1: undefined } } }).verfaelle)
      .toEqual([]);
  });

  it("wirft einen formal falschen Monat gar nicht erst ein", () => {
    // Der Server lehnt ihn ohnehin ab (MONAT_REGEX in der Zod-Form, Teil 4). Hier
    // wird er ausgelassen, damit ein Tippfehler nicht den GANZEN Check-Abschluss
    // ablehnt — die uebrigen Angaben sind davon unberuehrt.
    const n = checkNutzlast({ ...BASIS, z: { ...LEER, verfaelle: { sp1: "2026-13", sp2: "2026-09" } } });
    expect(n.verfaelle).toEqual([{ sollPositionId: "sp2", verfall: "2026-09" }]);
  });
});

describe("checkNutzlast — nachfuellMenge wird hier NICHT geklemmt", () => {
  it("reicht den Wert durch, auch wenn er ueber der Luecke liegt", () => {
    /**
     * Die Klemmung auf max(0, soll − ist) ist SERVERSEITIG (`check.ts:95`) und
     * bleibt es; der Client-Deckel (`max={luecke}`) ist Bequemlichkeit vor dem
     * Serverfehler (§5.15, Punkt 8). Eine zweite Klemmung hier verdeckte, ob die
     * serverseitige noch da ist.
     */
    const n = checkNutzlast({ ...BASIS, z: { ...LEER, ist: { sp1: 4 }, nachfuell: { sp1: 99 } } });
    expect(n.positionen[0]).toEqual({ sollPositionId: "sp1", ist: 4, nachfuellMenge: 99, boxMenge: 0 });
  });
});

describe("zaehleAblaufende — die Live-Vorschau '{n} laufen ab'", () => {
  const NOW = ausZivilzeit(2026, 6, 15, 12, 0, 0, 0);
  const S = { rotTage: 31, gelbTage: 56 };

  it("zaehlt jede gemeldete Angabe, deren Ampel NICHT gruen ist", () => {
    expect(zaehleAblaufende(
      { a1: "2026-06", a2: "2026-07", a3: "2028-01" }, S, NOW,
    )).toBe(2);
  });

  it("ignoriert leere und geloeschte Angaben", () => {
    expect(zaehleAblaufende({ a1: "", a2: null, a3: undefined }, S, NOW)).toBe(0);
  });

  it("ignoriert formal falsche Monate, statt zu werfen", () => {
    // Die Vorschau laeuft bei JEDEM Tastendruck. Ein Wurf hier braeche die
    // Eingabe waehrend des Tippens ab — „2026-1" ist ein Zwischenzustand.
    expect(zaehleAblaufende({ a1: "2026-1", a2: "2026-06" }, S, NOW)).toBe(1);
  });

  it("zaehlt die Pseudo-Charge nicht mit", () => {
    expect(zaehleAblaufende({ a1: "2099-12" }, S, NOW)).toBe(0);
  });
});
