import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * DIE ZAEHLER SIND MODUL-SINGLETONS. Ohne `vi.resetModules()` und ein frisches
 * `await import(...)` je Fall vergiftet der Fall, der einen Eimer leert, den
 * naechsten — und die Reihenfolge der Faelle entschiede ueber das Ergebnis.
 *
 * `vi.useFakeTimers()` steuert BEIDE Haelften zugleich: `gateSchranke.ts` liest
 * `Date.now()`, und `RateLimiter` benutzt per Vorgabe dieselbe Uhr
 * (`core/ratelimit.ts`, Konstruktor von `RateLimiter`). Nur so ist „nach Fensterende geht es weiter" ohne
 * echte Wartezeit pruefbar.
 */
type Schranke = typeof import("./gateSchranke");

async function frisch(env: Record<string, string> = {}): Promise<Schranke> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  return import("./gateSchranke");
}

const ENV_NAMEN = [
  "LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN",
  "LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN",
  "LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE",
];
const alt: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_NAMEN) { alt[k] = process.env[k]; delete process.env[k]; }
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-03T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  for (const k of ENV_NAMEN) {
    if (alt[k] === undefined) delete process.env[k];
    else process.env[k] = alt[k]!;
  }
});

describe("die Datei hat GENAU ZWEI Exporte", () => {
  it("gibt weder die Zaehler noch die Sperrzeit-Map heraus", async () => {
    /**
     * Ein vierter Aufrufer, der selbst buchen will, ist damit KONSTRUKTIV
     * ausgeschlossen — nicht durch eine Konvention. Die drei RateLimiter und die
     * Map bleiben modul-intern (§3.5.3).
     */
    const s = await frisch();
    expect(Object.keys(s).sort()).toEqual(["gateFehlversuchBuchen", "gateGesperrt"]);
  });
});

describe("EINE ERFOLGREICHE EINLOESUNG VERBRAUCHT KEIN BUDGET", () => {
  it("bleibt nach 100 Erfolgen in Folge offen", async () => {
    /**
     * DIE ZEILE, DIE DEN GANZEN ENTWURF TRAEGT. Genau das macht den modulweiten
     * Deckel vertretbar: wuerden Erfolge mitzaehlen, waere ein modulweites Limit
     * ein AUSFALL DER AUSGABE.
     *
     * Die Mutation, die ohne diesen Fall gruen bliebe: den Verbrauch vor die
     * Codepruefung ziehen — also das heutige Verhalten
     * (`lagerbuch/src/app/(gate)/actions.ts:19`). Genau dieser Fehler ist in
     * dieser Suite bereits produktiv eingetreten: feedback hat mit einem
     * IP-Limiter von 10/min „den Kernfall getoetet", 15 Ehrenamtliche aus einem
     * Vereins-WLAN.
     *
     * Der Test kann den Erfolgsfall nur so pruefen: er ruft
     * `gateFehlversuchBuchen` NICHT. Dass der Aufrufer das genauso haelt, ist
     * Aufgabe von Teil 4 — hier steht die Zusage, dass die Schranke selbst nichts
     * bucht, was ihr niemand meldet.
     */
    const s = await frisch();
    for (let i = 0; i < 100; i++) expect(s.gateGesperrt("cf:203.0.113.7")).toBeNull();
    expect(s.gateGesperrt("direkt")).toBeNull();
  });
});

describe("der Absender-Eimer", () => {
  it("weist den 6. Fehlversuch desselben Absenders ab", async () => {
    // 1:1 die heutige Zusage: 5 Fehlversuche je Absender und Minute
    // (`lagerbuch/src/lib/auth/rateLimit.ts:4-5`).
    const s = await frisch();
    for (let i = 0; i < 5; i++) {
      s.gateFehlversuchBuchen("cf:1.2.3.4");
      expect(s.gateGesperrt("cf:1.2.3.4"), `nach ${i + 1} Fehlversuchen`).toBeNull();
    }
    s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
  });

  it("trifft NUR diesen Absender", async () => {
    const s = await frisch();
    for (let i = 0; i < 6; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
    expect(s.gateGesperrt("cf:9.9.9.9")).toBeNull();
  });

  it("gibt nach Fensterende wieder frei", async () => {
    const s = await frisch();
    for (let i = 0; i < 6; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
    vi.advanceTimersByTime(60_001);
    expect(s.gateGesperrt("cf:1.2.3.4")).toBeNull();
  });

  it("liefert Restsekunden — NIE 0, und aufgerundet", async () => {
    /**
     * Ein `if (gateGesperrt(...))` waere in der letzten Sekunde sonst STILL
     * falsch. Die Aufrufer pruefen trotzdem ausdruecklich gegen `null` — die
     * Zusage steht im Typ, nicht in der Wahrheitswertumwandlung.
     */
    const s = await frisch();
    for (let i = 0; i < 6; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).toBe(60);
    vi.advanceTimersByTime(59_500);
    expect(s.gateGesperrt("cf:1.2.3.4")).toBe(1);   // 500 ms → 1, nicht 0
    vi.advanceTimersByTime(600);
    expect(s.gateGesperrt("cf:1.2.3.4")).toBeNull();
  });
});

describe("die modulweiten Deckel", () => {
  it("greifen auch bei jedem Versuch von einem ANDEREN Absenderschluessel", async () => {
    /**
     * Der Absenderschluessel ist rotierbar (§3.5.2) — wer den Container direkt
     * erreicht, faelscht `cf-connecting-ip`. Deshalb tragen NUR diese beiden
     * Zaehler die eigentliche Abwehr: ihr Schluessel ist der einzige, den niemand
     * rotieren kann.
     */
    const s = await frisch({ LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "8" });
    for (let i = 0; i < 8; i++) s.gateFehlversuchBuchen(`cf:10.0.0.${i}`);
    expect(s.gateGesperrt("cf:10.0.0.0")).toBeNull();       // noch offen
    s.gateFehlversuchBuchen("cf:10.0.0.99");                // der 9. Versuch
    // Ab jetzt ist JEDER Absender gesperrt, auch ein voellig neuer.
    expect(s.gateGesperrt("cf:172.16.0.1")).not.toBeNull();
  });

  it("sperrt bei der Minutenbremse fuer 60 Sekunden", async () => {
    const s = await frisch({ LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "2" });
    for (let i = 0; i < 3; i++) s.gateFehlversuchBuchen(`cf:10.0.0.${i}`);
    expect(s.gateGesperrt("cf:neu")).toBe(60);
    vi.advanceTimersByTime(60_001);
    expect(s.gateGesperrt("cf:neu")).toBeNull();
  });

  it("sperrt bei der Stundenbremse fuer 3600 Sekunden", async () => {
    const s = await frisch({
      LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "60",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "600",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "3",
    });
    for (let i = 0; i < 4; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:egal")).toBe(3600);
    vi.advanceTimersByTime(3_600_001);
    expect(s.gateGesperrt("cf:egal")).toBeNull();
  });

  it("liefert die GROESSTE der drei Restzeiten", async () => {
    // Wer den Stundendeckel gerissen hat, soll nicht „noch 12 Sekunden" lesen.
    const s = await frisch({
      LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "60",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "600",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "2",
    });
    for (let i = 0; i < 3; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    vi.advanceTimersByTime(59_000);
    expect(s.gateGesperrt("cf:1.2.3.4")).toBe(3600 - 59);
  });
});

describe("die Kette ist KURZSCHLIESSEND", () => {
  it("ein bereits gesperrter Absender verbraucht das modulweite Budget NICHT mit", async () => {
    /**
     * Sonst legte ein einzelner Klopfer die Ausgabe fuer ALLE lahm: er
     * verbrauchte mit seinen eigenen, laengst gesperrten Versuchen den
     * modulweiten Deckel.
     *
     * Aufbau: Absender-Eimer 2, modulweiter Minutendeckel 5. Nach 3 Versuchen
     * desselben Absenders ist ER gesperrt, aber der modulweite Zaehler steht erst
     * bei 2 — die weiteren 20 Versuche desselben Absenders duerfen ihn nicht
     * weitertreiben.
     */
    const s = await frisch({
      LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "2",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "5",
    });
    for (let i = 0; i < 23; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();     // er selbst: gesperrt
    expect(s.gateGesperrt("cf:9.9.9.9")).toBeNull();         // alle anderen: offen
  });
});

describe("gateGesperrt LIEST NUR", () => {
  it("bucht nichts — hundert Abfragen schliessen das Gate nicht", async () => {
    /**
     * `RateLimiter.check()` prueft UND bucht in einem Zug. `gateSchranke.ts` merkt
     * sich jedes `false` selbst (Restzeit und feste Deadline, die das ja/nein von
     * `RateLimiter.istGesperrt` nicht liefert; Kopf von `gesperrtBis`), und diese
     * Funktion liest nur die gemerkte Zahl.
     *
     * Die Mutation, die ohne diesen Fall gruen bliebe: `gateGesperrt` ruft
     * `check()`. Dann sperrte sich die Gate-SEITE selbst aus, weil sie die
     * Schranke bei jedem Rendern fragt (§7.2.4) — und niemand faende die Ursache.
     */
    const s = await frisch({ LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "5" });
    for (let i = 0; i < 100; i++) s.gateGesperrt("cf:1.2.3.4");
    for (let i = 0; i < 5; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).toBeNull();   // die 5 sind noch nicht ueberschritten
  });

  it("braucht KEINEN Datenbankzugriff — die Signatur nimmt nur einen String", async () => {
    // Schritt 2 der Reihenfolge laeuft VOR jedem DB-Zugriff, und genau das ist
    // der Grund, warum die modulweiten Deckel den Lookup ueberhaupt schuetzen
    // koennen. Ein `db`-Parameter hier waere die Verletzung der Zusage.
    const s = await frisch();
    expect(s.gateGesperrt.length).toBe(1);
  });
});

describe("DRK-442 — eine lange Eingabe ist nie gesperrt", () => {
  const LANG = "7K3M-Q9XD-2RTP-4W8N-HV6B-C1ZF-J50E";

  it("auch nicht bei voller Absender-, Minuten- und Stundensperre", async () => {
    const s = await frisch({
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "1",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "1",
    });
    for (let i = 0; i < 6; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    for (let a = 0; a < 3; a++) s.gateFehlversuchBuchen(`cf:9.9.9.${a}`);
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
    expect(s.gateGesperrt("cf:5.5.5.5")).not.toBeNull();

    // Die rohe Eingabe, wie sie am Feld oder in der URL ankommt.
    for (const eingabe of [LANG, LANG.toLowerCase(), LANG.replaceAll("-", " "), LANG.replace("0", "O")]) {
      expect(s.gateGesperrt("cf:1.2.3.4", { eingabe }), eingabe).toBeNull();
      expect(s.gateGesperrt("cf:5.5.5.5", { eingabe, merkmal: "geraet:x" }), eingabe).toBeNull();
    }
  });

  it("die alte Form und alles andere bleiben hinter der Sperre", async () => {
    const s = await frisch();
    for (let i = 0; i < 6; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    for (const eingabe of ["482137", "482-137", "", "U".repeat(28), LANG.slice(0, -1)]) {
      expect(s.gateGesperrt("cf:1.2.3.4", { eingabe }), eingabe).not.toBeNull();
    }
    // Ohne `eingabe` (die Gate-Seite) die vorsichtige Zahl.
    expect(s.gateGesperrt("cf:1.2.3.4")).toBe(60);
  });
});

describe("die feste Sperre gilt VOR dem gleitenden Fenster", () => {
  it("ein Absender mit noch laufender fester Sperre bucht nicht im modulweiten Minutenzaehler, auch wenn sein gleitendes Fenster schon wieder Platz haette", async () => {
    /**
     * proAbsender.check() ist ein GLEITENDES Fenster; gesperrtBis (und damit
     * gateGesperrt) ist eine FESTE Deadline ab dem Sperr-Ausloeser. Weil der
     * AELTESTE der beiden Treffer, die zur Sperre fuehren, VOR dem Ausloeser
     * liegt, oeffnet das gleitende Fenster FRUEHER als die feste Deadline
     * ablaeuft. Fragt der Kurzschluss in dieser Luecke erneut nur
     * `proAbsender.check()`, bekommt er "erlaubt" zurueck — waehrend
     * `gateGesperrt` fuer denselben Absender weiterhin "gesperrt" meldet — und
     * der Fehlversuch faellt bis zum modulweiten Minutenzaehler durch. Ein
     * Absender, den `gateGesperrt` als gesperrt ausweist, darf das modulweite
     * Budget NICHT mitverbrauchen.
     *
     * Aufbau: proAbsender-Fenster 2, gestreut ueber t=0 und t=2000, sodass der
     * Sperr-Ausloeser bei t=2000 eine feste Deadline bei t=62000 setzt, das
     * gleitende Fenster aber schon bei t=60001 wieder Platz hat (der Treffer
     * von t=0 ist dann aus dem 60s-Fenster geglitten).
     */
    const s = await frisch({
      LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "2",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "3",
    });

    s.gateFehlversuchBuchen("cf:A");                  // t=0: 1. Fehlversuch (legitim)
    vi.advanceTimersByTime(1000);
    s.gateFehlversuchBuchen("cf:A");                  // t=1000: 2. Fehlversuch (legitim)
    vi.advanceTimersByTime(1000);
    s.gateFehlversuchBuchen("cf:A");                  // t=2000: 3. Fehlversuch -> Absender-Eimer voll, feste Deadline=62000
    expect(s.gateGesperrt("cf:A")).not.toBeNull();

    vi.advanceTimersByTime(58001);                     // t=60001: gleitendes Fenster von A hat wieder Platz
    expect(s.gateGesperrt("cf:A"), "die feste Sperre laeuft noch 1999ms").not.toBeNull();

    s.gateFehlversuchBuchen("cf:A");                   // der Leck-Kandidat: MUSS ohne Wirkung bleiben
    s.gateFehlversuchBuchen("cf:C");                   // legitimer Fehlversuch, 2. von 3 modulweiten Slots
    s.gateFehlversuchBuchen("cf:D");                   // legitimer Fehlversuch, 3. von 3 modulweiten Slots

    // Ohne das Leck sind erst 3 modulweite Slots durch A (2. Versuch), C und D
    // rechtmaessig belegt — ein voellig unbeteiligter vierter Absender muss
    // noch offen sein.
    expect(s.gateGesperrt("cf:E")).toBeNull();
  });

  it("waehrend die Minutenbremse noch (fest) gesperrt ist, bucht ein Fehlversuch nicht in der Stundenbremse", async () => {
    /**
     * Dieselbe Divergenz wie oben, jetzt zwischen den beiden modulweiten
     * Zaehlern: gateMinute.check() ist ein gleitendes Fenster,
     * gesperrtBis(MODULWEIT_MIN) eine feste Deadline. Faellt ein Fehlversuch in
     * dieser Luecke bis zur Stundenbremse durch, kostet ein einzelner, bereits
     * gesperrter Klopfer eine ganze STUNDE Ausgabesperre fuer alle — statt der
     * vorgesehenen Minute.
     */
    const s = await frisch({
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "2",
      LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "2",
    });

    s.gateFehlversuchBuchen("cf:P");                  // t=0: 1. Fehlversuch (legitim)
    vi.advanceTimersByTime(2000);
    s.gateFehlversuchBuchen("cf:Q");                  // t=2000: 2. Fehlversuch (legitim)
    s.gateFehlversuchBuchen("cf:R");                  // t=2000: 3. Fehlversuch -> Minutenbremse voll, feste Deadline=62000
    expect(s.gateGesperrt("cf:egal")).not.toBeNull();

    vi.advanceTimersByTime(58001);                     // t=60001: gleitendes Minutenfenster hat wieder Platz
    expect(s.gateGesperrt("cf:egal"), "die feste Minutensperre laeuft noch 1999ms").not.toBeNull();

    s.gateFehlversuchBuchen("cf:S");                   // der Leck-Kandidat: darf NICHT in die Stundenbremse durchfallen

    vi.advanceTimersByTime(2000);                       // t=62001: die Minutensperre ist jetzt regulaer abgelaufen
    // Isoliert die Stundenbremse (2/2 durch P und Q rechtmaessig belegt, aber
    // NICHT ausgeloest): ein voellig unbeteiligter Absender muss offen sein.
    expect(s.gateGesperrt("cf:V")).toBeNull();
  });
});

describe("die Env-Zahlen wirken", () => {
  it("liest die drei Grenzen aus der Umgebung, nicht aus dem Code", async () => {
    const s = await frisch({ LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "1" });
    s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).toBeNull();
    s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
  });

  it("faellt ohne Umgebung auf 5 / 30 / 60", async () => {
    const s = await frisch();
    for (let i = 0; i < 5; i++) s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).toBeNull();
    s.gateFehlversuchBuchen("cf:1.2.3.4");
    expect(s.gateGesperrt("cf:1.2.3.4")).not.toBeNull();
    // 12 Absender zu je 5 Fehlversuchen über zwei Minuten: 60 gebucht, noch offen.
    vi.advanceTimersByTime(3_600_001);
    for (let i = 0; i < 60; i++) {
      if (i === 30) vi.advanceTimersByTime(60_001);
      s.gateFehlversuchBuchen(`cf:10.0.${i}.1`);
    }
    vi.advanceTimersByTime(60_001);
    expect(s.gateGesperrt("cf:neu")).toBeNull();
    s.gateFehlversuchBuchen("cf:10.1.0.1");
    expect(s.gateGesperrt("cf:neu")).toBe(3600);
  });
});

describe("IDA-512 — die Stundensperre loest einen Alarm aus", () => {
  const ENG = {
    LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN: "3",
    LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_MIN: "3",
    LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "3",
  };
  const FRUEH = new Date("2026-08-01T00:00:00Z");
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    (await import("./gateAlarm"))._gateAlarmZuruecksetzen();
    log = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  /** Vier Fehlversuche über zwei Minutenfenster: nur die Stunde ist danach voll. */
  function stundeFuellen(s: Schranke, anfrage: { merkmal?: string } = {}) {
    for (let i = 0; i < 4; i++) {
      if (i === 2) vi.advanceTimersByTime(60_001);
      s.gateFehlversuchBuchen(`cf:10.0.0.${i}`, anfrage);
    }
  }

  it.each([["Unbekannte", {}], ["bekannte Geraete", { merkmal: "m1" }]])("fuer %s, im Log und als Push", async (_, anfrage) => {
    const s = await frisch(ENG);
    stundeFuellen(s, anfrage);
    expect(log).toHaveBeenCalledTimes(1);
    // Eine ZWEITE Instanz des Moduls (nach `resetModules`) sieht denselben Alarm: so buendelt es Next.
    vi.resetModules();
    const { offenerGateAlarm, vermerkeGateAlarm } = await import("./gateAlarm");
    const alarm = offenerGateAlarm(FRUEH);
    expect(alarm).not.toBeNull();
    expect(JSON.stringify(alarm) + JSON.stringify(log.mock.calls)).not.toMatch(/10\.0\.0|m1/);
    vermerkeGateAlarm([alarm!.id]);
    expect(offenerGateAlarm(FRUEH)).toBeNull();
  });

  it("die Minutensperre allein loest keinen aus", async () => {
    const s = await frisch({ ...ENG, LAGERBUCH_GATE_FEHLVERSUCHE_GESAMT_PRO_STUNDE: "60" });
    for (let i = 0; i < 9; i++) s.gateFehlversuchBuchen(`cf:10.0.0.${i}`);
    expect(s.gateGesperrt("cf:neu")).toBe(60);
    expect(log).not.toHaveBeenCalled();
    expect((await import("./gateAlarm")).offenerGateAlarm(FRUEH)).toBeNull();
  });

  it("schickt hoechstens einen Push je 12 Stunden, schreibt aber jede Sperre ins Log", async () => {
    const s = await frisch(ENG);
    const { offenerGateAlarm, vermerkeGateAlarm } = await import("./gateAlarm");
    stundeFuellen(s);
    vermerkeGateAlarm([offenerGateAlarm(FRUEH)!.id]);
    vi.advanceTimersByTime(2 * 3_600_000);
    stundeFuellen(s);
    expect(log).toHaveBeenCalledTimes(2);
    expect(offenerGateAlarm(FRUEH)).toBeNull();
    vi.advanceTimersByTime(12 * 3_600_000);
    stundeFuellen(s);
    expect(offenerGateAlarm(FRUEH)).not.toBeNull();
  });
});
