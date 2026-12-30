// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import dayjs from "dayjs";
import {
  HALTBARKEIT_MS, PRAEFIX, deserialisiere, fingerabdruck, entwurfSchluessel, ladeEntwurf, loescheAlleEntwuerfe,
  loescheEntwurf, raeumeAuf, serialisiere, speichereEntwurf, vergissFluechtig,
} from "./ablage";
import { entwurfMeldung } from "./meldung";
import { istVeralteteAktion, wartezeit } from "./senden";

beforeEach(() => {
  delete document.documentElement.dataset.person;
  localStorage.clear();
  vergissFluechtig();
});

const eintrag = (stand: unknown, geaendert = Date.now()) => ({ stand, geaendert, pfad: "/x", sendung: null });

describe("ablage", () => {
  it("legt ab, liest zurück und löscht", () => {
    expect(speichereEntwurf("m:a", eintrag({ ist: { p1: 3 } }))).toBe(true);
    expect(localStorage.getItem(PRAEFIX + "m:a")).not.toBeNull();
    expect(ladeEntwurf<{ ist: Record<string, number> }>("m:a")?.stand.ist.p1).toBe(3);
    expect(entwurfSchluessel()).toEqual(["m:a"]);
    loescheEntwurf("m:a");
    expect(ladeEntwurf("m:a")).toBeNull();
  });

  it("nimmt dayjs und Date mit", () => {
    const d = dayjs("2026-11-04T18:00:00Z");
    const zurueck = deserialisiere<{ d: dayjs.Dayjs; t: Date; s: string }>(
      serialisiere({ d, t: new Date("2026-01-02T00:00:00Z"), s: "x" }),
    );
    expect(dayjs.isDayjs(zurueck.d)).toBe(true);
    expect(zurueck.d.toISOString()).toBe(d.toISOString());
    expect(zurueck.t).toBeInstanceOf(Date);
    expect(zurueck.s).toBe("x");
  });

  it("verwirft alte Entwürfe, auch mit offener Sendung", () => {
    const alt = Date.now() - HALTBARKEIT_MS - 1;
    speichereEntwurf("m:alt", eintrag({ a: 1 }, alt));
    speichereEntwurf("m:sendung", { ...eintrag({ a: 1 }, alt), sendung: { id: "s", nutzlast: {}, seit: alt, versuche: 1 } });
    speichereEntwurf("m:frisch", eintrag({ a: 1 }));
    raeumeAuf();
    expect(ladeEntwurf("m:alt")).toBeNull();
    expect(ladeEntwurf("m:sendung")).toBeNull();
    expect(ladeEntwurf("m:frisch")).not.toBeNull();
  });

  it("liest den neuesten Stand, auch wenn localStorage voll ist", () => {
    speichereEntwurf("m:v", eintrag({ a: 1 }));
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("QuotaExceeded");
    };
    try {
      speichereEntwurf("m:v", eintrag({ a: 2 }));
      expect(ladeEntwurf<{ a: number }>("m:v")?.stand.a).toBe(2);
    } finally {
      Storage.prototype.setItem = orig;
    }
  });

  it("gibt einem Serverstand einen kurzen, stabilen Fingerabdruck", () => {
    expect(fingerabdruck({ a: 1, b: "x" })).toBe(fingerabdruck({ a: 1, b: "x" }));
    expect(fingerabdruck({ a: 1, b: "x" })).not.toBe(fingerabdruck({ a: 1, b: "y" }));
    expect(fingerabdruck({ a: 1 })).toMatch(/^[0-9a-z]{1,7}$/);
  });

  it("trägt im Arbeitsspeicher weiter, wenn localStorage wirft", () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("QuotaExceeded");
    };
    try {
      expect(speichereEntwurf("m:voll", eintrag({ a: 2 }))).toBe(false);
      expect(ladeEntwurf<{ a: number }>("m:voll")?.stand.a).toBe(2);
    } finally {
      Storage.prototype.setItem = orig;
    }
  });

  it("übersteht kaputten Inhalt", () => {
    localStorage.setItem(PRAEFIX + "m:kaputt", "{nicht json");
    expect(ladeEntwurf("m:kaputt")).toBeNull();
  });
});

/** Ein neuer Seitenaufruf unter dieser Marke: der flüchtige Speicher ist leer, `localStorage` bleibt. */
function alsPerson(marke: string) {
  vergissFluechtig();
  document.documentElement.dataset.person = marke;
}
const A = "k-00000000000000aa";
const B = "k-00000000000000bb";
const KARTE = "h-00000000000000cc";
const KARTE2 = "h-00000000000000dd";

describe("Bindung an die Person (IDA-509)", () => {
  it("zeigt den Entwurf eines anderen Kontos nicht und löscht ihn beim Seitenaufruf", () => {
    alsPerson(A);
    speichereEntwurf("m:a", eintrag({ von: "A" }));
    alsPerson(B);
    expect(ladeEntwurf("m:a")).toBeNull();
    expect(entwurfSchluessel()).toEqual([]);
    raeumeAuf();
    expect(localStorage.length).toBe(0);
  });

  it("behält den Entwurf, wenn nur die Sitzung abgelaufen ist", () => {
    alsPerson(A);
    speichereEntwurf("m:a", eintrag({ von: "A" }));
    alsPerson("");
    raeumeAuf();
    expect(ladeEntwurf("m:a")).toBeNull();
    alsPerson(A);
    raeumeAuf();
    expect(ladeEntwurf<{ von: string }>("m:a")?.stand.von).toBe("A");
  });

  it("trennt Zugangskarten, ohne die Eingaben der anderen zu löschen", () => {
    alsPerson(KARTE);
    speichereEntwurf("m:check", eintrag({ ist: 3 }));
    alsPerson(KARTE2);
    raeumeAuf();
    expect(ladeEntwurf("m:check")).toBeNull();
    alsPerson(KARTE);
    expect(ladeEntwurf("m:check")).not.toBeNull();
  });

  it("zieht um, wenn die Karte in der offenen Seite wechselt", () => {
    alsPerson(KARTE);
    speichereEntwurf("m:check", eintrag({ ist: 3 }));
    document.documentElement.dataset.person = KARTE2;
    speichereEntwurf("m:check", eintrag({ ist: 4 }));
    expect(localStorage.length).toBe(1);
    loescheEntwurf("m:check");
    expect(localStorage.length).toBe(0);
  });

  it("glaubt keinem Eintrag, dessen Person nicht zum Schlüssel passt", () => {
    localStorage.setItem(`${PRAEFIX}${B}|m:a`, JSON.stringify({ ...eintrag({ a: 1 }), person: A }));
    alsPerson(B);
    expect(ladeEntwurf("m:a")).toBeNull();
  });

  it("übernimmt einen Eintrag von vor der Bindung einen Tag lang, aber ohne seine Sendung", () => {
    const alt = (geaendert: number) => JSON.stringify({
      ...eintrag({ a: 1 }, geaendert), sendung: { id: "s", nutzlast: {}, seit: geaendert, versuche: 1 },
    });
    localStorage.setItem(`${PRAEFIX}m:gestern`, alt(Date.now() - 1000));
    localStorage.setItem(`${PRAEFIX}m:aelter`, alt(Date.now() - 25 * 60 * 60 * 1000));
    alsPerson(A);
    raeumeAuf();
    expect(ladeEntwurf("m:gestern")).toMatchObject({ stand: { a: 1 }, sendung: null });
    expect(ladeEntwurf("m:aelter")).toBeNull();
    expect(Object.keys(localStorage)).toEqual([`${PRAEFIX}${A}|m:gestern`]);
  });

  it("nimmt beim Abmelden alles von diesem Host, sonst nichts", () => {
    localStorage.setItem("anderes", "x");
    alsPerson(KARTE);
    speichereEntwurf("m:karte", eintrag({ a: 1 }));
    alsPerson(A);
    speichereEntwurf("m:a", eintrag({ a: 1 }));
    loescheAlleEntwuerfe();
    expect(Object.keys(localStorage)).toEqual(["anderes"]);
    expect(ladeEntwurf("m:a")).toBeNull();
  });
});

describe("Zeitstempel (IDA-509)", () => {
  const JAHR = 365 * 24 * 60 * 60 * 1000;
  it("verwirft Einträge und Sendungen aus der Zukunft", () => {
    speichereEntwurf("m:g", eintrag({ a: 1 }, Date.now() + JAHR));
    speichereEntwurf("m:s", { ...eintrag({ a: 1 }), sendung: { id: "s", nutzlast: {}, seit: Date.now() + JAHR, versuche: 0 } });
    localStorage.setItem(`${PRAEFIX}m:t`, JSON.stringify({ ...eintrag({ a: 1 }), geaendert: "9", person: "" }));
    raeumeAuf();
    expect(localStorage.length).toBe(0);
  });

  it("verlängert die 14 Tage nicht durch Wiederherstellen, wohl aber durch eine Änderung", () => {
    const start = Date.now() - HALTBARKEIT_MS + 60_000;
    speichereEntwurf("m:a", eintrag({ a: 1 }, start));
    vergissFluechtig();
    const e = ladeEntwurf<{ a: number }>("m:a")!;
    speichereEntwurf("m:a", { ...e, geaendert: Date.now() });
    expect(ladeEntwurf("m:a")?.geaendert).toBe(start);
    expect(ladeEntwurf("m:a", Date.now() + 120_000)).toBeNull();

    speichereEntwurf("m:b", eintrag({ a: 1 }, start));
    speichereEntwurf("m:b", eintrag({ a: 2 }));
    expect(ladeEntwurf("m:b", Date.now() + 120_000)).not.toBeNull();
  });
});

describe("senden", () => {
  it("wartet 3, 6, 12, 24, dann 30 s", () => {
    expect([1, 2, 3, 4, 5, 9].map(wartezeit)).toEqual([3000, 6000, 12000, 24000, 30000, 30000]);
  });

  it("erkennt eine nach dem Rollout unbekannte Server Action", () => {
    const e = new Error("Server Action \"abc\" was not found on the server.");
    e.name = "UnrecognizedActionError";
    expect(istVeralteteAktion(e)).toBe(true);
    expect(istVeralteteAktion(new TypeError("Failed to fetch"))).toBe(false);
    expect(istVeralteteAktion(null)).toBe(false);
  });
});

describe("meldung", () => {
  it("nennt nur den Status", () => {
    expect(entwurfMeldung({ zustand: "wartet", naechsterVersuch: 12_400, wiederhergestellt: false }, 0)?.text)
      .toBe("Nicht gesendet. Neuer Versuch in 13 s.");
    expect(entwurfMeldung({ zustand: "wartet", naechsterVersuch: 10 ** 9, wiederhergestellt: false }, 0)?.text)
      .toBe("Nicht gesendet. Neuer Versuch in 30 s.");
    expect(entwurfMeldung({ zustand: "ruhe", naechsterVersuch: null, wiederhergestellt: true }, 0)?.art)
      .toBe("wiederhergestellt");
    expect(entwurfMeldung({ zustand: "ruhe", naechsterVersuch: null, wiederhergestellt: false }, 0)).toBeNull();
  });
});
