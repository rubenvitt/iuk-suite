// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  FRIST_MS, SCHLUESSEL, bleibtZuViel, erinnerungsSatz, fachSatz, gueltige, leseMerkliste,
  merkeNachCheck, nachCheck, ohne, seitText, vergiss, vergissFluechtig, wannText,
  type CheckPositionFuerMerkliste, type UeberbestandEintrag,
} from "./ueberbestand";

/** 07.12.2026, 15:00 in Berlin (MEZ, UTC+1). */
const JETZT = Date.UTC(2026, 11, 7, 14, 0);
const STUNDE = 3_600_000;

const RTW = { id: "fz-1", name: "RTW 1", einheitenart: "fahrzeug" as const };

function pos(teil: Partial<CheckPositionFuerMerkliste> = {}): CheckPositionFuerMerkliste {
  return {
    sollPositionId: "sp-1", fachLabel: "G3", artikelName: "Kühlkompresse",
    soll: 4, sollMax: null, ist: 4, aufgefuellt: 0, inBox: 0, ...teil,
  };
}

function eintrag(teil: Partial<UeberbestandEintrag> = {}): UeberbestandEintrag {
  return {
    fahrzeugId: "fz-1", fahrzeugName: "RTW 1", einheitenart: "fahrzeug",
    sollPositionId: "sp-1", fachLabel: "G3", artikelName: "Kühlkompresse",
    menge: 3, seit: JETZT - 5 * STUNDE, ...teil,
  };
}

describe("bleibtZuViel", () => {
  it("zählt, was nach Box und Auffüllen über „OK bis“ an Bord bleibt", () => {
    expect(bleibtZuViel(pos({ ist: 7 }))).toBe(3);
    expect(bleibtZuViel(pos({ ist: 7, inBox: 2 }))).toBe(1);
    expect(bleibtZuViel(pos({ ist: 7, inBox: 3 }))).toBe(0);
    expect(bleibtZuViel(pos({ ist: 7, sollMax: 6 }))).toBe(1);
  });

  it("zählt aufgefüllt über die Lücke hinaus mit (IDA-444)", () => {
    // 1 gezählt, eine Packung mit 6 hineingelegt: 7 bei Soll 4.
    expect(bleibtZuViel(pos({ ist: 1, aufgefuellt: 6 }))).toBe(3);
    expect(bleibtZuViel(pos({ ist: 1, aufgefuellt: 3 }))).toBe(0);
    expect(bleibtZuViel(pos({ ist: 1, aufgefuellt: 6, sollMax: 8 }))).toBe(0);
  });
});

describe("nachCheck", () => {
  it("ersetzt je gezählter Position, was das Gerät wusste — auch durch nichts", () => {
    const bisher = [eintrag(), eintrag({ sollPositionId: "sp-2", fachLabel: "G4" })];
    const neu = nachCheck(bisher, {
      fahrzeug: RTW, jetzt: JETZT,
      positionen: [pos({ ist: 4 }), pos({ sollPositionId: "sp-2", fachLabel: "G4", ist: 6 })],
    });
    expect(neu).toEqual([
      { ...eintrag({ sollPositionId: "sp-2", fachLabel: "G4" }), menge: 2, seit: JETZT },
    ]);
  });

  it("lässt stehen, was dieser Check nicht gezählt hat (Kurzcheck) und andere Einheiten", () => {
    const bisher = [eintrag(), eintrag({ fahrzeugId: "fz-2", fahrzeugName: "KTW 1" })];
    const neu = nachCheck(bisher, {
      fahrzeug: RTW, jetzt: JETZT, positionen: [pos({ sollPositionId: "sp-9", ist: 4 })],
    });
    expect(neu).toEqual(bisher);
  });
});

describe("gueltige", () => {
  it("vergisst nach 48 Stunden und verwirft Kaputtes", () => {
    const roh = [
      eintrag({ seit: JETZT - FRIST_MS + 60_000 }),
      eintrag({ sollPositionId: "sp-alt", seit: JETZT - FRIST_MS }),
      { ...eintrag(), menge: 0 },
      { ...eintrag(), menge: "3" },
      null,
      "Quatsch",
    ];
    expect(gueltige(roh, JETZT).map((e) => e.sollPositionId)).toEqual(["sp-1"]);
    expect(gueltige({ nicht: "Liste" }, JETZT)).toEqual([]);
  });
});

describe("ohne", () => {
  it("nimmt genau die eine Zeile weg („Erledigt“)", () => {
    const bisher = [eintrag(), eintrag({ sollPositionId: "sp-2" }), eintrag({ fahrzeugId: "fz-2" })];
    expect(ohne(bisher, { fahrzeugId: "fz-1", sollPositionId: "sp-1" }))
      .toEqual([bisher[1], bisher[2]]);
  });
});

describe("die Texte", () => {
  it("rechnet „gestern“ nach dem Kalendertag in der Suite-Zone, nicht nach 24 Stunden", () => {
    // 15:00 → eben, Minuten, Stunden
    expect(seitText(JETZT - 30_000, JETZT)).toBe("seit eben");
    expect(seitText(JETZT - 20 * 60_000, JETZT)).toBe("seit 20 Minuten");
    expect(seitText(JETZT - STUNDE, JETZT)).toBe("seit einer Stunde");
    expect(seitText(JETZT - 5 * STUNDE, JETZT)).toBe("seit 5 Stunden");
    // 07.12. 00:30 Uhr, Check am 06.12. um 23:00 Uhr: 1,5 Stunden, aber gestern.
    const nachMitternacht = Date.UTC(2026, 11, 6, 23, 30);
    expect(seitText(nachMitternacht - 1.5 * STUNDE, nachMitternacht)).toBe("seit gestern");
    expect(seitText(JETZT - 30 * STUNDE, JETZT)).toBe("seit gestern");
    expect(seitText(JETZT - 40 * STUNDE, JETZT)).toBe("seit vorgestern");
    expect(wannText(JETZT - 5 * STUNDE, JETZT)).toBe("vor 5 Stunden");
    expect(wannText(JETZT - 30 * STUNDE, JETZT)).toBe("gestern");
  });

  it("formt die Sätze für Startseite und Fach", () => {
    expect(erinnerungsSatz(eintrag({ seit: JETZT - 30 * STUNDE }), JETZT))
      .toBe("Auf RTW 1 liegen seit gestern 3 × Kühlkompresse zu viel.");
    expect(erinnerungsSatz(eintrag({ menge: 1, fahrzeugName: "Rucksack 2", einheitenart: "tasche" }), JETZT))
      .toBe("In Rucksack 2 liegt seit 5 Stunden 1 × Kühlkompresse zu viel.");
    expect(fachSatz(eintrag(), JETZT)).toBe("Vor 5 Stunden lagen hier 3 zu viel.");
    expect(fachSatz(eintrag({ menge: 1, seit: JETZT - 30 * STUNDE }), JETZT)).toBe("Gestern lag hier 1 zu viel.");
  });
});

describe("der Speicher", () => {
  beforeEach(() => {
    localStorage.clear();
    vergissFluechtig();
  });

  it("legt nach dem Check ab, liest zurück und vergisst auf „Erledigt“", () => {
    merkeNachCheck({ fahrzeug: RTW, jetzt: JETZT, positionen: [pos({ ist: 7 })] });
    expect(localStorage.getItem(SCHLUESSEL)).not.toBeNull();
    expect(leseMerkliste(JETZT)).toEqual([{ ...eintrag(), seit: JETZT }]);
    expect(leseMerkliste(JETZT + FRIST_MS)).toEqual([]);
    vergiss({ fahrzeugId: "fz-1", sollPositionId: "sp-1" }, JETZT);
    expect(leseMerkliste(JETZT)).toEqual([]);
    expect(localStorage.getItem(SCHLUESSEL)).toBeNull();
  });

  it("übersteht einen kaputten Speicherstand", () => {
    localStorage.setItem(SCHLUESSEL, "{nicht json");
    expect(leseMerkliste(JETZT)).toEqual([]);
    merkeNachCheck({ fahrzeug: RTW, jetzt: JETZT, positionen: [pos({ ist: 5 })] });
    expect(leseMerkliste(JETZT).map((e) => e.menge)).toEqual([1]);
  });
});
