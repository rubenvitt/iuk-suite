// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, onTestFinished, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { readFileSync } from "node:fs";
import { act } from "react";
import {
  mount,
  unmount,
  query,
  queryAll,
  exists,
  click,
  clickElement,
  fill,
  fillElement,
} from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
const erneuere = vi.fn();
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: (...a: unknown[]) => erneuere(...a) }));

import {
  CheckFlow, type CheckPos, type CheckGeraet, type CheckFlasche, type CheckPlombe,
} from "./CheckFlow";

const QUELLE = "src/app/m/lagerbuch/_ui/CheckFlow.tsx";

/**
 * Kopie von `ohneKommentare()` aus `_lib/bauform.test.ts` (Regel 1 / N-5 der
 * Regeldatei fuer Teil 4). Die vier Bauform-Scans unten lesen sonst den Rohtext
 * INKLUSIVE Kommentaren — und `CheckFlow.tsx` traegt in seinem Kopfkommentar
 * woertlich `preselect` (das ist die BEGRUENDUNG, warum die Prop entfaellt),
 * `checkNutzlast` und `antd`. Ohne diesen Filter waeren die drei Negativ-Scans
 * auf ihrer EIGENEN Begruendung rot. `bauform.test.ts` exportiert die Funktion
 * nicht, und dies ist ein anderer Testkoerper — deshalb die lokale Kopie statt
 * eines Re-Exports, wie schon in `_lib/pwaIcons.test.ts`,
 * `_lib/schreibpfade/tokenEinloesung.test.ts` und `_ui/Entnahme.test.tsx`.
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
        if (zu === -1) {
          imBlock = true;
          return zeile.slice(0, auf);
        }
        return zeile.slice(0, auf) + " ".repeat(zu + 2 - auf) + zeile.slice(zu + 2);
      }
      return zeile.trimStart().startsWith("//") ? "" : zeile;
    })
    .join("\n");
}

const STYLESHEET = "src/app/m/lagerbuch/_ui/helfer.module.css";
const CSS = readFileSync(STYLESHEET, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * Die Deklarationen EINES Selektors aus `helfer.module.css`, als Map.
 *
 * Zeichengleiche Kopie aus `_ui/Entnahme.test.tsx:70-88` (T78, Review-Befund 1)
 * — dieselbe Lage, dieselbe Begruendung: gelesen statt behauptet, damit der
 * Riegel unten pruefen kann, dass jede Eigenschaft, mit der `.chip` einen ganzen
 * SATZ unlesbar macht, am Warnhinweis ueberschrieben ist, und zwar mit einem
 * ANDEREN Wert als dem im Stylesheet. Aendert T64 `.chip`, aendert sich die
 * Vergleichsgrundlage mit. Die Funktion wird dort nicht exportiert (N-5), also
 * eine lokale Kopie statt eines Re-Exports.
 */
function regeln(selektor: string): Map<string, string> {
  const escaped = selektor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const treffer = [...CSS.matchAll(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, "gm"))];
  if (treffer.length !== 1) {
    throw new Error(`${selektor} steht ${treffer.length}× in ${STYLESHEET} — erwartet: genau 1×`);
  }
  return new Map(
    treffer[0][1]
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const i = d.indexOf(":");
        return [d.slice(0, i).trim(), d.slice(i + 1).trim()] as [string, string];
      }),
  );
}

const FZ = {
  id: "fz-1", name: "RTW 1", kennung: "HH-DR 1234",
  einheitenart: "fahrzeug" as const,
};

/** DRK-309: dieselbe Strecke, nur fuer eine TASCHE. */
const TASCHE = {
  id: "ta-1", name: "Sanitätstasche 1", kennung: null,
  einheitenart: "tasche" as const,
};

/** DRK-309: der Zwischenstand aus Migration 0010 — Art noch nicht zugeordnet. */
const OHNE_ART = {
  id: "ohne-1", name: "Rucksack Betreuung", kennung: null,
  einheitenart: null,
};
const WARN = { rotTage: 31, gelbTage: 56 };

const POS = (over: Partial<CheckPos> = {}): CheckPos => ({
  id: "sp-1",
  fachLabel: "Fach 1",
  artikelId: "art-1",
  artikelName: "Kompresse",
  einheit: "Stk",
  handlagerFach: "A-01",
  soll: 5,
  sollMax: null,
  fahrzeugBestand: 5,
  handlagerBestand: 20,
  ...over,
});
const GERAET: CheckGeraet = { id: "g-1", typ: "medizin", name: "Absaugpumpe" };
const FLASCHE: CheckFlasche = {
  id: "o-1",
  name: "O2 klein",
  nennfuelldruckBar: 200,
  letzterDruck: 190,
  wechselAbProzent: 25,
};

const WEITER = "[data-rolle='weiter']";
const ABSCHLIESSEN = "[data-rolle='abschliessen']";
const ZURUECK = "[data-rolle='zurueck-zaehlen']";

/**
 * ⚠️ `clickElement` und NICHT `el.click()` (Befund 32, zweite Haelfte): ein
 * rohes `.click()` laeuft ohne das `act`-Flushen des Harness, die
 * Zustandsaenderung kommt nie im Baum an, und der Test misst den Ausgangswert.
 *
 * IDA-442: nur die ZAEHLER. Seit „Fach gezählt" stehen unter der Zaehlzeile die
 * Zaehler „aufgefüllt" und „in die Box" — ein `[n]` ueber alle Stepper zaehlte
 * sie mit.
 */
const NUR_ZAEHLER = ":not([aria-label^='aufgefüllt']):not([aria-label^='in die Box'])";
const minus = (n: number) =>
  clickElement(queryAll(`button[aria-label$='verringern']${NUR_ZAEHLER}`)[n]);
const plus = (n: number) => clickElement(queryAll(`button[aria-label$='erhöhen']${NUR_ZAEHLER}`)[n]);

const FACH_GEZAEHLT = "[data-rolle='fach-gezaehlt']";
const FACH_FERTIG = "[data-rolle='fach-fertig']";
/** IDA-458: der eine Knopf zur Holliste — steht nur, wenn etwas zu holen ist. */
const HOLEN = "[data-rolle='holen']";
/** Klappt ein Fach per Kopf auf, wenn es zu ist (IDA-442: Faecher sind frei waehlbar). */
const fachOeffnen = async (fach: string) => {
  const kopf = query(`[data-rolle='fach'][data-fach='${fach}'] [data-rolle='fach-kopf']`);
  if (kopf.getAttribute("aria-expanded") !== "true") await clickElement(kopf);
};

/**
 * IDA-377: Geraete starten UNBEANTWORTET und sperren den Schritt. Fuer jeden
 * Test, der nur durch den Geraeteschritt will: je offenem Geraet ein Tipp auf
 * „In Ordnung" — seit IDA-411 gibt es keinen Sammelknopf mehr, die Helferin
 * tippt genauso jedes einzeln an.
 */
const alleGeraeteOk = async () => {
  for (const z of queryAll("[data-rolle='geraet']")) {
    if (z.querySelector("[aria-pressed='true']")) continue;
    const knopf = [...z.querySelectorAll<HTMLElement>("[data-rolle='geraet-zustand']")]
      .find((b) => b.textContent === "In Ordnung");
    if (knopf) await clickElement(knopf);
  }
};

/** IDA-377: der Druck startet LEER — jede Flasche der Liste wird abgelesen. */
const druckAblesen = async (wert: number) => {
  for (const el of queryAll<HTMLInputElement>("[data-rolle='o2-liste'] input[type='text']")) {
    await fillElement(el, String(wert));
  }
};

/**
 * Bestaetigt im OFFENEN Fach jede noch nicht gezaehlte Zeile mit einem „−" (Wert
 * 0) und jedes offene BZ-Geraet mit „vorhanden" — der Riegel aus DRK-304 (eine
 * unberuehrte Position zaehlt nicht). Fuer jeden Test, dem die MENGE gleichgueltig ist.
 */
const offeneBestaetigen = async () => {
  for (const z of queryAll("[data-rolle='zaehlliste'] [data-rolle='zaehlzeile']")) {
    const chips = [...z.querySelectorAll("[data-rolle='helfer-chip']")].map((c) => c.textContent);
    if (!chips.includes("nicht gezählt")) continue;
    await clickElement(z.querySelector<HTMLElement>(`button[aria-label$='verringern']${NUR_ZAEHLER}`)!);
  }
  for (const z of queryAll("[data-rolle='zaehlliste'] [data-rolle='bz-zeile']")) {
    if (z.querySelector("[aria-pressed='true']")) continue;
    await clickElement(z.querySelector<HTMLElement>("[data-rolle='bz-vorhanden']")!);
  }
};

/**
 * IDA-442 — DER GANZE ZAEHLSCHRITT, Fach fuer Fach: offene Zeilen bestaetigen,
 * „Fach gezählt", optional auffuellen, „Fach fertig". Danach klappt das naechste
 * offene Fach von selbst auf. Ersetzt das fruehere „alles bestaetigen, Weiter".
 */
/** Das aufgeklappte Fach, oder `null`. */
const offenesFach = () =>
  document.querySelector("[data-rolle='fach-kopf'][aria-expanded='true']")
    ?.closest("[data-rolle='fach']")?.getAttribute("data-fach") ?? null;

/** Zaehlt NUR das offene Fach durch: bestaetigen, „Fach gezählt", „Fach fertig". */
const allesZaehlenImOffenen = async () => {
  await offeneBestaetigen();
  if (exists(FACH_GEZAEHLT)) await click(FACH_GEZAEHLT);
  if (exists(FACH_FERTIG)) await click(FACH_FERTIG);
};

const allesZaehlen = async ({ auffuellen: fuellen = false } = {}) => {
  for (let runde = 0; exists("[data-rolle='zaehl-stand']"); runde++) {
    if (runde > 40) throw new Error("allesZaehlen: ein Fach wird nicht fertig");
    if (!exists("[data-rolle='fach-aktionen']")) await click("[data-rolle='naechste-offene']");
    await offeneBestaetigen();
    if (exists(FACH_GEZAEHLT)) await click(FACH_GEZAEHLT);
    if (fuellen) await auffuellen();
    if (exists(FACH_FERTIG)) await click(FACH_FERTIG);
  }
};

/** IDA-377: das „aufgefüllt"-Feld ist tippbar; die Menge steht im `input`. */
const NF_FELD = "input[aria-label^='aufgefüllt']";
const geholt = () => queryAll<HTMLInputElement>(NF_FELD).map((e) => e.value);
/**
 * IDA-426: „Alles geholt" gibt es nicht — jede Zeile bekommt ihren eigenen
 * Eintrag. Traegt je sichtbarer Zeile die Luecke ein, hoechstens so viel, wie im
 * Handlager liegt (im aufgedeckten Fach wie auf der Holliste).
 */
const auffuellen = async () => {
  for (const feld of queryAll(NF_FELD)) {
    const zeile = feld.closest("[data-rolle='aufdeck'], [data-rolle='nf-zeile']");
    const text = zeile?.textContent ?? "";
    const m = /(\d+) fehl/.exec(text);
    if (!m) throw new Error("Zeile ohne Fehlmenge");
    const knapp = /Im Handlager sind nur (\d+)/.exec(text);
    const nehmen = text.includes("Im Handlager ist nichts da") ? 0 : knapp ? Number(knapp[1]) : Number(m[1]);
    await fillElement(feld as HTMLInputElement, String(nehmen));
  }
};

/**
 * Die Zahlenfelder der Zaehlliste — seit IDA-233 tippbar. `type='text'` und
 * NICHT `inputmode`: das Verfallsfeld traegt ebenfalls `inputMode="numeric"`
 * (Rueckfall fuer Browser ohne Monatsauswahl) und liegt im selben Teilbaum.
 * Ohne die Zaehler „aufgefüllt" (IDA-442).
 */
const ZAHLFELD = `[data-rolle='zaehlliste'] input[type='text']${NUR_ZAEHLER}`;
const zahlfelder = () => queryAll<HTMLInputElement>(ZAHLFELD);
/**
 * Seit 2026-12-03 gibt es im Zaehlschritt kein gesperrtes Weiter mehr: es steht
 * erst da, wenn alles erledigt ist — seit IDA-442 jedes FACH (gezaehlt UND fertig).
 */
const gesperrt = () => document.querySelector(WEITER) === null && document.querySelector(ABSCHLIESSEN) === null;

/**
 * Klappt JEDES Verfallsfeld der Zaehlliste auf. Seit IDA-233 liegt es hinter
 * dem Knopf „Verfall angeben" bzw. dem Ampelchip; Tests, die das Feld selbst
 * fuellen oder lesen, muessen es erst oeffnen wie die Helferin auch.
 */
const verfallAufklappen = async () => {
  for (const el of queryAll("[data-rolle='verfall-knopf'][aria-expanded='false']")) {
    await clickElement(el);
  }
};

/** Enter im Feld, im `act` des Harness (React spuelt sonst nicht aus). */
const enter = async (el: HTMLElement) => {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
};

/** Verlaesst ein Feld so, wie React es sieht (`onBlur` = natives `focusout`). */
const verlassen = async (el: HTMLElement) => {
  await act(async () => {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
};

const WERT_NULL = {
  checkId: "c1",
  nachgefuellt: 0,
  nachfuellBestaetigt: 0,
  inBox: 0,
  offen: 0,
  geraeteAuffaellig: 0,
  // IDA-377: wie viele davon der Check selbst als Mangel angelegt hat.
  geraeteGemeldet: 0,
  flaschenAuffaellig: 0,
  flaschenNichtBewertbar: 0,
  verfallAuffaellig: 0,
  plombenOffen: 0,
  plombenGesetzt: 0,
};

/** IDA-222: die Faelle hier sind Vollchecks ohne Plomben — wie jeder Check davor. */
const VOLL: {
  art: "voll"; stichprobe: null; plomben: CheckPlombe[];
  entnahmebox: { name: string } | null;
} = { art: "voll", stichprobe: null, plomben: [], entnahmebox: null };

beforeEach(() => {
  // IDA-358: der Check legt seinen Stand auf dem Geraet ab — jeder Fall beginnt leer.
  localStorage.clear();
  vergissFluechtig();
  abschluss.mockReset();
  erneuere.mockReset();
  abschluss.mockResolvedValue({ ok: true, wert: WERT_NULL });
});
afterEach(async () => {
  await unmount();
});

describe("CheckFlow — die adaptive Schrittfolge (1:1, §7.9.2)", () => {
  it("Artikel + Geraete + Flaschen ergeben DREI Schritte — Auffuellen ist kein eigener (IDA-442)", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[GERAET]}
        flaschen={[FLASCHE]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(queryAll("[data-rolle='schritt']").map((e) => e.textContent?.trim())).toEqual([
      "1 Zählen und Auffüllen",
      "2 Geräte",
      "3 Sauerstoff",
    ]);
  });

  it("Fahrzeug OHNE Geraete hat ZWEI Schritte", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[FLASCHE]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(queryAll("[data-rolle='schritt']").map((e) => e.textContent?.trim())).toEqual([
      "1 Zählen und Auffüllen",
      "2 Sauerstoff",
    ]);
  });

  it("Fahrzeug OHNE Artikel hat ZWEI Schritte", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[FLASCHE]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(queryAll("[data-rolle='schritt']").map((e) => e.textContent?.trim())).toEqual([
      "1 Geräte",
      "2 Sauerstoff",
    ]);
  });

  it("Fahrzeug OHNE ALLES zeigt den LeerZustand — mit benanntem Rueckweg", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ} soll={[]} geraete={[]} flaschen={[]} verfall={{}} warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(exists("[data-rolle='leer-titel']")).toBe(true);
    expect(query<HTMLAnchorElement>("[data-rolle='leer-weg']").getAttribute("href")).toBe(
      "/helfer/check",
    );
  });

  it("Fahrzeug ohne alles, keine andere Einheit: der Rueckweg fuehrt zur Entnahme", async () => {
    /*
     * DRK-302, DRK-376. `weg` ist Pflicht-Prop (§11.7) — es gibt also keinen
     * Ausgang „kein Weg". Gibt die Wahl dieselbe Einheit zurueck (gebundenes
     * Kaertchen ODER genau eine aktive Einheit), fuehrte „Andere Einheit" in
     * eine Wahl, die die Check-Seite sofort wieder auf DIESE Einheit aufloest:
     * ein Knopf, der sichtbar nichts tut — und hier die einzige Handlung des
     * Schirms. Die Entnahme ist der Ort, an dem es fuer diese Sitzung wirklich
     * weitergeht.
     *
     * ⚠️ WELCHER DER BEIDEN GRUENDE GILT, SIEHT DIESE INSEL NICHT und soll sie
     * nicht sehen: die Rechnung gehoert der Seite (`helfer/check/page.tsx`),
     * die beide Gruende kennt, ohne dem Flow mehr in den Payload zu legen, als
     * er zeigt. Geprueft wird sie in `helfer/check/page.test.tsx`.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ} soll={[]} geraete={[]} flaschen={[]} verfall={{}} warn={WARN}
        andereEinheitErreichbar={false}
        letzterCheckText={null}
      />,
    );
    expect(query<HTMLAnchorElement>("[data-rolle='leer-weg']").getAttribute("href")).toBe(
      "/helfer",
    );
  });

  it("der Commit sitzt im LETZTEN Schritt — und NUR dort", async () => {
    // Zwei Seiten, sonst traegt die Zusicherung `istLetzter` nicht: mit einem
    // fest verdrahteten `true` bliebe die erste Haelfte gruen, mit `false` die
    // zweite.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[FLASCHE]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // Geraete ist hier NICHT der letzte Schritt.
    expect(exists(ABSCHLIESSEN)).toBe(false);
    expect(exists(WEITER)).toBe(true);
    await alleGeraeteOk(); // IDA-377: unbeantwortet sperrt „Weiter"
    await click(WEITER);
    // Sauerstoff IST der letzte.
    expect(exists(ABSCHLIESSEN)).toBe(true);
    expect(exists(WEITER)).toBe(false);
  });
});

describe("CheckFlow — der Zaehlschritt", () => {
  it("jede Position startet UNGEZAEHLT — weder auf Soll noch auf dem Fahrzeugbestand (DRK-304)", async () => {
    /*
     * DIE UMKEHR VON „voll annehmen, Gezaehltes runterkorrigieren" (DRK-304).
     * Die alte Vorbelegung WAR die Aktion „Alles auf Soll": wer durchklickte,
     * bezeugte einen vollen Wagen, ohne ein Fach gesehen zu haben.
     *
     * Soll (7) und Fahrzeugbestand (5) sind hier VERSCHIEDEN und beide nicht 0
     * — sonst bliebe die Zeile auch dann gruen, wenn eine der beiden alten
     * Vorbelegungen zurueckkaeme.
     *
     * ⚠️ SEIT IDA-233 STEHT IM FELD NICHTS, NICHT „0". Das Feld ist tippbar,
     * und eine sichtbare 0 darin saehe aus wie eine Aussage. Gerechnet wird
     * weiter ab 0: das erste „+" ergibt 1, das erste „−" die gezaehlte 0.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS({ soll: 7, fahrzeugBestand: 5 })]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(zahlfelder()[0].value).toBe("");
    expect(query("[data-rolle='zaehlliste']").textContent).toContain("nicht gezählt");
    await minus(0);
    expect(zahlfelder()[0].value).toBe("0");
  });

  it("die Einheit steht direkt am Zähler, nicht noch einmal in der Metazeile (IDA-434)", async () => {
    await mount(
      <CheckFlow kontoZugang={false} {...VOLL} fahrzeug={FZ} soll={[POS({ einheit: "Pkg." })]} geraete={[]}
        flaschen={[]} verfall={{}} warn={WARN} andereEinheitErreichbar letzterCheckText={null} />,
    );
    const band = query("[data-rolle='zaehl-einheit']").parentElement!;
    expect(query("[data-rolle='zaehl-einheit']").textContent).toBe("Pkg.");
    expect(band.querySelector("input")).not.toBeNull();
    expect(query("[data-rolle='zaehlzeile']").textContent!.match(/Pkg\./g)).toHaveLength(1);
  });

  it("eine unberuehrte Position sperrt „Fach gezählt\" — und zaehlt sich im Text mit", async () => {
    /*
     * DER RIEGEL, OHNE DEN DRK-304 EIN DATENVERLUSTPFAD WAERE. Mit 0 als
     * Startwert ist „durchklicken" nicht mehr harmlos: `check.ts` rechnet aus
     * der Summe der gezaehlten Ist je Artikel eine Korrekturbuchung auf den
     * Fahrzeugbestand — in ein Journal ohne UPDATE und ohne DELETE. Das Ticket
     * verbietet genau das („keine automatische Deutung von 0 als bestaetigter
     * Leerbestand").
     *
     * Seit IDA-442 sitzt der Riegel am FACH: „Fach gezählt" (und damit das
     * Aufdecken) erscheint erst, wenn jede Zeile des Fachs gezaehlt ist, und
     * „Weiter" erst, wenn jedes Fach fertig ist. Zwei Zeilen im Fach, damit die
     * Zahl im Text etwas aussagt.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ id: "sp-1" }), POS({ id: "sp-2", artikelId: "art-2" })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(gesperrt()).toBe(true);
    expect(exists(FACH_GEZAEHLT)).toBe(false);
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 2 in diesem Fach");

    // Die ERSTE Position hochgezaehlt — der Riegel haelt weiter, die Zahl faellt.
    await plus(0);
    expect(exists(FACH_GEZAEHLT)).toBe(false);
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 1 in diesem Fach");

    /*
     * Die ZWEITE mit „−" bestaetigt. Das ist der Weg fuer ein WIRKLICH leeres
     * Fach: der Stepper ruft `setWert` auch dann, wenn er bei `min` schon
     * steht (`Stepper.tsx`) — die 0 wird dadurch eine Aussage statt einer
     * Vorbelegung. Ohne diesen Weg gaebe es fuer ein leeres Fach keinen
     * Ausgang aus dem Riegel.
     */
    await minus(1);
    expect(zahlfelder().map((f) => f.value)).toEqual(["1", "0"]);
    expect(exists("[data-rolle='fach-rest']")).toBe(false);
    expect(exists(FACH_GEZAEHLT)).toBe(true);
    // Gezaehlt ist noch nicht fertig: „Weiter" kommt erst nach „Fach fertig".
    expect(gesperrt()).toBe(true);
    await click(FACH_GEZAEHLT);
    expect(gesperrt()).toBe(true);
    await click(FACH_FERTIG);
    expect(gesperrt()).toBe(false);
  });

  it("solange ein Fach offen ist, steht EINE Leiste da — „Weiterzählen\" statt eines grauen Weiter (2026-12-03)", async () => {
    /*
     * Im Praxistest (Dienstabend 2026-12-02) standen am Listenende zwei Leisten
     * uebereinander: „0 von 1 gezählt" mit „Nächste offene" und „Noch 1 von 1 zu
     * zählen" mit grauem Weiter. Niemand verstand, was zu tun ist. Jetzt gibt es
     * je Zustand genau eine Leiste mit genau einer Handlung.
     */
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ id: "sp-1" }), POS({ id: "sp-2", fachLabel: "Fach 2", artikelId: "art-2" })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await plus(0);
    expect(exists("[data-rolle='abschlussleiste']")).toBe(false);
    expect(queryAll("[data-rolle='zaehl-summe']")).toHaveLength(1);
    expect(query("[data-rolle='zaehl-stand']").textContent).toContain("Noch 2 von 2 Fächern offen");
    expect(query("[data-rolle='naechste-offene']").textContent).toBe("Weiterzählen");
    // Im offenen Fach ist alles gezaehlt: „Weiterzählen" fuehrt an seinen Knopf.
    await click("[data-rolle='naechste-offene']");
    expect(document.activeElement).toBe(query(FACH_GEZAEHLT));

    // Alles erledigt: der Stand geht, die Weiter-Leiste kommt — nie beide.
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    expect(query("[data-rolle='zaehl-stand']").textContent).toContain("Noch 1 von 2 Fächern offen");
    await minus(0);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    expect(exists("[data-rolle='zaehl-stand']")).toBe(false);
    expect(queryAll("[data-rolle='zaehl-summe']")).toHaveLength(1);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Alles gezählt");
  });

  it("der Riegel steht in `fachAufdecken` und `abschliessen` SELBST, nicht nur am Knopf (DRK-304)", () => {
    /*
     * Das Fehlen des Knopfs sichert genau EINEN Pfad. Ein zweiter — eine
     * Enter-Taste, ein Kuerzel, ein spaeter angehaengter „ueberspringen"-Weg —
     * umginge ihn, ohne dass ein Tor etwas meldet: `fachAufdecken` merkt sich
     * `istWert(p)` und saehe jede unberuehrte Position als volle Luecke. Das
     * Aufdecken muss deshalb an der FUNKTION scheitern, nicht am Knopf; ebenso
     * der Abschluss an einem offenen Fach.
     *
     * ⚠️ WARUM EIN QUELLTEXT-SCAN UND KEIN DOM-TEST. Der naheliegende Weg waere,
     * das Attribut im Test zu entfernen und dann zu klicken. DAS MISST NICHTS,
     * und zwar gemessen, nicht vermutet: React filtert Maus-Ereignisse anhand
     * seiner EIGENEN Props, nicht anhand des DOM
     * (`react-dom-client.development.js:3292`, `props.disabled` in der
     * `onClick`-Verzweigung). Nach `el.disabled = false` steht das Attribut auf
     * `null`, der Klick wird zugestellt — und der Handler laeuft trotzdem nicht.
     *
     * Der Scan prueft die ERSTE Anweisung der Funktion — ein Waechter weiter
     * unten liesse die Rechnung schon laufen.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(quelle).toMatch(/const fachAufdecken = \(fach: string\) => \{\s*if \(fachRest\(fach\) > 0\) return;/);
    expect(quelle).toMatch(/if \(faecherOffen\.length > 0\) \{ setPhase\("zaehlen"\); return; \}/);
  });

  it("eine noch nicht gezaehlte Zeile sagt das — und auch gezaehlt nennt sie keine Luecke", async () => {
    /*
     * Die Luecke einer unberuehrten Position ist UNBEKANNT, nicht „voll".
     * Seit IDA-219 nennt die Zaehlzeile sie auch NACH dem Zaehlen nicht:
     * gezaehlt wird blind, die Luecke steht erst nach „Fach gezählt" (IDA-442).
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS({ soll: 5 })]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(query("[data-rolle='zaehlliste']").textContent).toContain("nicht gezählt");
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("fehl");

    await minus(0);
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("nicht gezählt");
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("fehl");
  });

  it("der gesperrte Weiter-Knopf SIEHT gesperrt aus (DRK-304)", async () => {
    /*
     * Ein Riegel, den man nicht sieht, ist keiner: `.knopf[disabled]` erreicht
     * `.abschlussGo` nicht (andere Klasse), und der Button-Reset gibt ihr
     * `cursor: pointer`. Ohne eigene Regel trug der gesperrte Knopf das volle
     * Rot der Primaeraktion, nahm den Tipp entgegen und tat nichts — bei JEDEM
     * frisch geoeffneten Check.
     *
     * ⚠️ DIE REGEL WIRD GELESEN, NICHT DAS AUSSEHEN (jsdom rechnet kein CSS),
     * und BEIDE Haelften muessen stehen: das gerenderte `disabled` am richtigen
     * Knopf UND die Deklaration, die daran haengt. Je allein waere gruen,
     * waehrend die andere fehlt.
     */
    const gesperrtRegel = regeln(".abschlussGo[disabled]");
    expect(gesperrtRegel.get("opacity")).toBe(".45");
    expect(gesperrtRegel.get("cursor")).toBe("default");
    // Dieselbe Sprache wie beim etablierten Knopf — nicht zufaellig dieselbe Zahl.
    expect(gesperrtRegel).toEqual(regeln(".knopf[disabled]"));
    // Seit 2026-12-03 steht im Zaehlschritt kein gesperrtes Weiter mehr; `disabled` traegt der
    // Knopf nur noch waehrend der Buchung (`laeuft`).

    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(gesperrt()).toBe(true);

    // Gezaehlt und fertig: der Knopf ist da, traegt `.abschlussGo` und ist frei.
    await allesZaehlen();
    expect(query(WEITER).className).toMatch(/abschlussGo/);
    expect(query<HTMLButtonElement>(WEITER).disabled).toBe(false);
    expect(query(WEITER).hasAttribute("aria-disabled")).toBe(false);
  });

  it("der Weiter-Knopf des Zaehlschritts SCHWEBT NICHT mehr (DRK-304)", async () => {
    /*
     * ⚠️ DIE REGEL WIRD GELESEN, NICHT DAS AUSSEHEN — jsdom rechnet keine
     * Layoutboxen (Fallen 13/14/16), ein `position: sticky` ist dort von
     * `static` nicht zu unterscheiden. Derselbe Griff wie beim Knappheitssatz
     * weiter unten: das gerenderte Klassenpaar UND die Deklaration aus dem
     * Stylesheet.
     *
     * `.abschluss.abschlussRuhend` und nicht zwei einzelne Klassen: bei
     * Gleichstand entschiede die Reihenfolge im Stylesheet, und die ist keine
     * Zusage (Falle 5).
     */
    expect(regeln(".abschluss").get("position")).toBe("sticky");
    expect(regeln(".abschluss.abschlussRuhend").get("position")).toBe("static");

    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // Der Zaehlschritt: die Leiste steht am Listenende (sie erscheint, sobald jedes Fach fertig ist).
    await allesZaehlen();
    expect(query(WEITER).closest("[data-rolle='abschlussleiste']")!.className).toMatch(
      /abschlussRuhend/,
    );

    // Die uebrigen Schritte behalten ihre schwebende Leiste — das Ticket
    // nennt nur den Zaehlschritt (Rueckfrage im Board gestellt).
    await click(WEITER); // → Geraete
    await alleGeraeteOk();
    expect(query(ABSCHLIESSEN).closest("[data-rolle='abschlussleiste']")!.className).not.toMatch(
      /abschlussRuhend/,
    );
  });

  it("was mitfaehrt, ist der Zaehlstand — OHNE „Weiter\" (IDA-233)", async () => {
    /*
     * Die Grenze zu DRK-304: der Stand klebt unten, die Fachkoepfe oben, aber
     * nichts davon fuehrt aus dem Schritt hinaus. Ein mitfahrendes Weiter waere
     * erreichbar, BEVOR die Liste gelesen wurde. Gelesen wird die REGEL (jsdom
     * rechnet keine Layoutboxen) und das gerenderte Markup.
     */
    expect(regeln(".zaehlStand").get("position")).toBe("sticky");
    expect(regeln(".fachKopf").get("position")).toBe("sticky");
    // Ohne eigene Flaeche liefen die Zeilen sichtbar unter dem Text durch.
    expect(regeln(".fachKopf").get("background")).toBe("var(--lb-papier)");

    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[
          POS({ id: "sp-1" }),
          POS({ id: "sp-2", artikelId: "art-2" }),
          POS({ id: "sp-3", fachLabel: "Fach 2", artikelId: "art-3" }),
        ]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const stand = () => query("[data-rolle='zaehl-stand']");
    expect(stand().querySelector(WEITER)).toBeNull();
    expect(stand().textContent).toContain("Noch 2 von 2 Fächern offen");
    const koepfe = () => queryAll("[data-rolle='fach-kopf']").map((k) => k.textContent);
    expect(koepfe()).toEqual(["Fach 10 von 2", "Fach 20 von 1"]);

    await plus(0);
    expect(koepfe()).toEqual(["Fach 11 von 2", "Fach 20 von 1"]);
    await plus(1);
    await click(FACH_GEZAEHLT);
    // Aufgedeckt: der Kopf sagt, was jetzt dran ist.
    expect(koepfe()).toEqual(["Fach 1auffüllen", "Fach 20 von 1"]);
    await click(FACH_FERTIG);
    // IDA-458: fertig, aber nichts aufgefuellt — der Kopf sagt, was noch fehlt.
    expect(koepfe()).toEqual(["Fach 18 fehlen noch", "Fach 20 von 1"]);
    expect(stand().textContent).toContain("Noch 1 von 2 Fächern offen");
  });

  it("„Weiterzählen\" springt in Anzeigereihenfolge und setzt den Fokus ins Feld (IDA-233)", async () => {
    /*
     * `soll` steht hier ABSICHTLICH nicht in Anzeigereihenfolge: die Liste ist
     * Fach fuer Fach gruppiert (`zaehlFolge`), und „die erste offene" ist die,
     * die OBEN steht — nicht die erste im Prop. Mit sortiertem Prop bliebe der
     * Test gruen, wenn der Sprung der falschen Reihenfolge folgte.
     */
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[
          POS({ id: "sp-a", fachLabel: "Fach A", artikelName: "Erste" }),
          POS({ id: "sp-b", fachLabel: "Fach B", artikelId: "art-b", artikelName: "Dritte" }),
          POS({ id: "sp-c", fachLabel: "Fach A", artikelId: "art-c", artikelName: "Zweite" }),
        ]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const feld = (name: string) => query<HTMLInputElement>(`${ZAHLFELD}[aria-label='${name}']`);
    await plus(0); // „Erste" gezaehlt
    await click("[data-rolle='naechste-offene']");
    expect(document.activeElement).toBe(feld("Zweite"));

    await fill(`${ZAHLFELD}[aria-label='Zweite']`, "4");
    // Fach A ist gezaehlt: „Weiterzählen" fuehrt an seinen Knopf, nicht ins naechste Fach.
    await click("[data-rolle='naechste-offene']");
    expect(document.activeElement).toBe(query(FACH_GEZAEHLT));

    // IDA-442: nach „Fach fertig" klappt das naechste offene Fach auf, der Fokus steht darin.
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    expect(document.activeElement).toBe(feld("Dritte"));

    // Alles erledigt: der Stand geht ganz, an seiner Stelle steht die Weiter-Leiste.
    await fill(`${ZAHLFELD}[aria-label='Dritte']`, "0");
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    expect(exists("[data-rolle='naechste-offene']")).toBe(false);
    expect(exists("[data-rolle='zaehl-stand']")).toBe(false);
    expect(exists(ABSCHLIESSEN)).toBe(true);
  });

  it("Enter im Zahlenfeld geht in die naechste Zeile, nach der letzten zur ersten offenen, dann an „Fach gezählt\"", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[
          POS({ id: "sp-1" }),
          POS({ id: "sp-2", artikelId: "art-2" }),
          POS({ id: "sp-3", fachLabel: "Fach 2", artikelId: "art-3" }),
        ]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(zahlfelder()[0].getAttribute("enterkeyhint")).toBe("next");
    await enter(zahlfelder()[0]);
    expect(document.activeElement).toBe(zahlfelder()[1]);
    await enter(zahlfelder()[1]);
    // Enter ZAEHLT nicht: beide Zeilen sind weiter offen, also zurueck zur ersten offenen.
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 2 in diesem Fach");
    expect(document.activeElement).toBe(zahlfelder()[0]);
    // Alles gezaehlt: Enter in der letzten Zeile geht an den Knopf am Fachende.
    await plus(0);
    await plus(1);
    await enter(zahlfelder()[1]);
    expect(document.activeElement).toBe(query(FACH_GEZAEHLT));
  });

  it("ein Schrittwechsel beginnt OBEN — der Scrollkasten springt zurueck (IDA-233)", async () => {
    /*
     * Gescrollt wird im Helferweg nicht das Fenster, sondern `.inhalt` des
     * Rahmens. Vorher behielt dieser Kasten beim Wechsel seine Position: wer
     * am Ende einer langen Zaehlliste „Weiter" tippte, stand mitten im
     * naechsten Schritt. jsdom rechnet kein Layout — der Kasten bekommt hier
     * sein `overflow-y` inline und eine Inhaltshoehe von Hand.
     */
    await mount(
      <div style={{ overflowY: "auto" }} data-rolle="scroller">
        <CheckFlow
          kontoZugang={false} {...VOLL}
          fahrzeug={FZ}
          soll={[POS()]}
          geraete={[GERAET]}
          flaschen={[]}
          verfall={{}}
          warn={WARN}
          andereEinheitErreichbar
          letzterCheckText={null}
        />
      </div>,
    );
    const kasten = query("[data-rolle='scroller']");
    Object.defineProperty(kasten, "scrollHeight", { configurable: true, value: 5000 });
    kasten.scrollTop = 1200;
    await minus(0); // innerhalb des Schritts: KEIN Sprung, sonst verloere man die Zeile
    expect(kasten.scrollTop).toBe(1200);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    await click(WEITER); // → Geraete
    expect(kasten.scrollTop).toBe(0);
    kasten.scrollTop = 800;
    await click(ZURUECK); // → Zaehlen
    expect(kasten.scrollTop).toBe(0);
  });

  it("die Menge ist TIPPBAR — und ein Tipp INS Feld zaehlt nicht (IDA-233)", async () => {
    /*
     * BIS IDA-233 STAND HIER `noText` („damit unterwegs am Handy nicht
     * versehentlich ins Zahlenfeld getippt wird", `Stepper.tsx`). Der Preis
     * war gemessen: 24 gefundene Teile = 24 Taps, an jeder Zeile von 0 an.
     *
     * Der Fehlgriff, gegen den `noText` schuetzte, ist jetzt am Feld selbst
     * entschaerft, und genau das sichert dieser Test: Fokus und Verlassen
     * OHNE Ziffer lassen die Zeile ungezaehlt (DRK-304) — sonst waere jeder
     * versehentliche Tipp eine stille Leerbuchung. Erst eine Ziffer, auch die
     * 0, ist eine Zaehlung.
     *
     * ⚠️ Geprueft wird ueber `type='text'`, nicht ueber `input[aria-label]`
     * (Befund 33): das Verfallsfeld traegt auch eins.
     */
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS({ soll: 30 })]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(zahlfelder()).toHaveLength(1);
    const feld = zahlfelder()[0];
    expect(feld.getAttribute("inputmode")).toBe("numeric");

    await act(async () => feld.focus());
    await verlassen(feld);
    expect(exists(FACH_GEZAEHLT), "ein Tipp ins Feld ist keine Zaehlung").toBe(false);
    expect(query("[data-rolle='zaehlliste']").textContent).toContain("nicht gezählt");
    expect(feld.value).toBe("");

    // Loeschen-und-neu-tippen zaehlt ebenso wenig (Stepper: leeres Feld committet nicht).
    await fill(ZAHLFELD, "");
    expect(exists(FACH_GEZAEHLT)).toBe(false);

    await fill(ZAHLFELD, "24");
    expect(exists(FACH_GEZAEHLT)).toBe(true);
    expect(zahlfelder()[0].value).toBe("24");
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("nicht gezählt");

    // Und `+/−` rechnen auf dem getippten Wert weiter.
    await plus(0);
    expect(zahlfelder()[0].value).toBe("25");
  });

  it("eine getippte 0 ist eine Zaehlung — der zweite Weg fuer ein leeres Fach", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await fill(ZAHLFELD, "0");
    expect(exists(FACH_GEZAEHLT)).toBe(true);
    expect(zahlfelder()[0].value).toBe("0");
    // … und sie kommt als 0 an, nicht als „unangetastet": das Aufdecken
    // zeigt die volle Luecke (Soll 5).
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='aufdeck']").textContent).toContain("5 fehlen");
  });

  it("der Verfallsknopf steht in JEDER Zeile, der Wert ist einer je FACH (IDA-305, IDA-412)", async () => {
    // Nur in der ersten Zeile stand er bei 215 Positionen Faecher weiter oben,
    // und in der Modultasche, in der man die Packung hielt, fehlte er.
    // Uhr fest vor 2027-03: danach zeigte der Chip „abgelaufen" statt „03/27".
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ id: "sp-1", fachLabel: "Fach 1" }), POS({ id: "sp-2", fachLabel: "Fach 2" })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // IDA-442: zu sehen ist das offene Fach — seine Zeile traegt den Knopf, und er nennt das Fach mit.
    const knoepfe = () => queryAll("[data-rolle='verfall-knopf']").map((k) => k.getAttribute("aria-label"));
    expect(queryAll("[data-rolle='zaehlzeile']").length).toBe(1);
    expect(knoepfe()).toEqual(["Kompresse (Fach 1): Verfall angeben"]);
    // Das andere Fach aufgeklappt: dort steht SEIN Knopf.
    await fachOeffnen("Fach 2");
    expect(knoepfe()).toEqual(["Kompresse (Fach 2): Verfall angeben"]);
    await clickElement(query("[data-rolle='verfall-knopf']"));
    expect(queryAll("[data-rolle='zaehlliste'] input[type='month']").length).toBe(1);
    expect(query("[data-rolle='verfall-hinweis']").textContent).toContain("nur dieses Fach");
    const hinweis = query("[data-rolle='verfall-hinweis']");
    expect(query("[data-rolle='zaehlliste'] input[type='month']").getAttribute("aria-describedby")).toBe(hinweis.id);
    // IDA-412: der Wert ist EINER je FACH — in Fach 2 getippt, bleibt Fach 1 ohne Angabe.
    await fill("[data-rolle='zaehlliste'] input[type='month']", "2027-03");
    expect(knoepfe()[0]).toMatch(/^Kompresse \(Fach 2\): Verfall .*03\/27/);
    await fachOeffnen("Fach 1");
    expect(knoepfe()).toEqual(["Kompresse (Fach 1): Verfall angeben"]);
  });

  it("das Verfallsfeld ist ZUGEKLAPPT — eine vorhandene Angabe bleibt sichtbar (IDA-233)", async () => {
    /*
     * Das Feld ist freiwillig und wird selten geaendert; offen belegte es in
     * jeder ersten Artikelzeile eine eigene 56er-Zeile. Zugeklappt darf aber
     * keine ANGABE verschwinden: der Knopf traegt dann den Ampelchip, und das
     * Aufklappen zeigt denselben Wert im Feld. Uhr fest, aus demselben Grund
     * wie im Wiederholzeilen-Test unten.
     */
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        soll={[POS(), POS({ id: "sp-2", artikelId: "art-2", artikelName: "Mullbinde" })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(exists("[data-rolle='zaehlliste'] input[type='month']")).toBe(false);
    const [mitAngabe, ohneAngabe] = queryAll("[data-rolle='verfall-knopf']");
    expect(mitAngabe.textContent).toContain("09/26");
    expect(mitAngabe.getAttribute("aria-label")).toMatch(/^Kompresse: Verfall .*09\/26/);
    expect(ohneAngabe.textContent).toBe("Verfall angeben");
    expect(ohneAngabe.getAttribute("aria-label")).toBe("Mullbinde: Verfall angeben");

    await clickElement(mitAngabe);
    expect(mitAngabe.getAttribute("aria-expanded")).toBe("true");
    const feld = query<HTMLInputElement>("[data-rolle='zaehlliste'] input[type='month']");
    expect(feld.value).toBe("2026-09");
    // Der Fokus folgt dem Aufklappen — ein zweiter Tipp ins Feld entfaellt.
    expect(document.activeElement).toBe(feld);

    // Zuklappen verwirft NICHTS: der geaenderte Wert steht danach im Chip.
    await fill("[data-rolle='zaehlliste'] input[type='month']", "2027-03");
    await clickElement(mitAngabe);
    expect(exists("[data-rolle='zaehlliste'] input[type='month']")).toBe(false);
    expect(query("[data-rolle='verfall-knopf']").textContent).toContain("03/27");
  });

  it("die Hinweiszeile bei Wiederholzeilen ist WEG — der Chip steht in JEDER Zeile", async () => {
    // Heute eine ganze Zeile fuer einen Hinweis (:290). Der Statuschip traegt
    // die Angabe bereits und ist in JEDER Zeile desselben Artikels sichtbar —
    // das ist die Bedingung, unter der der Wegfall vertretbar ist, und genau
    // sie wird hier zugesichert.
    //
    // Die Uhr steht fest vor dem Verfallsmonat 2026-09: ab Oktober 2026 zeigte
    // der Chip „abgelaufen" statt „09/26", und der Test fiel am Kalender, nicht
    // am Code. Nur `Date` wird gefälscht, antds Timer laufen weiter.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        soll={[POS({ id: "sp-1" }), POS({ id: "sp-2", fachLabel: "Fach 2" })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    /*
     * ZWEI Chips je Zeile seit DRK-304: der Zaehlstand und der Verfall. Die
     * Zusicherung dieses Tests ist unveraendert — der Verfallschip steht in
     * JEDER Zeile desselben Artikels, und nur deshalb darf die Hinweiszeile
     * bei Wiederholzeilen fehlen. Seit IDA-442 ist je ein Fach offen: beide
     * Faecher werden nacheinander angesehen.
     *
     * ⚠️ GEZAEHLT WIRD NACH INHALT, NICHT NACH INDEX. Ein `chips[1]` haengt an
     * der Reihenfolge der JSX-Zweige: wer den Zaehlstand hinter den Verfall
     * schoebe, liesse den Test gruen auf dem falschen Chip laufen — und damit
     * genau die Aussage ungeprueft, um die es hier geht.
     */
    for (const fach of ["Fach 1", "Fach 2"]) {
      await fachOeffnen(fach);
      expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("Verfall bei");
      const chips = queryAll("[data-rolle='zaehlliste'] [data-rolle='helfer-chip']").map(
        (e) => e.textContent ?? "",
      );
      expect(chips).toHaveLength(2);
      expect(chips.filter((c) => c.includes("09/26"))).toHaveLength(1);
      expect(chips.filter((c) => c.includes("nicht gezählt"))).toHaveLength(1);
    }
  });

  it("die Live-Vorschau zaehlt ablaufende Artikel mit", async () => {
    // §12.1 Punkt 1: das Feld und die Vorschau sind die EINZIGE Absicherung
    // ihrer Fachlichkeit. Die Zaehlung selbst liegt in `zaehleAblaufende`
    // (Teil 3, T43); hier wird geprueft, dass sie ANKOMMT.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2020-01" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(query("[data-rolle='zaehl-summe']").textContent).toContain("1 laufen bald ab");
  });

  it("das Zaehlen verraet das Soll nicht — die Luecke steht erst nach „Fach gezählt\" (IDA-219, IDA-442)", async () => {
    /*
     * Wer beim Zaehlen das Soll sieht (als Zahl, als „fehlt N", als
     * „zu viel", als Rot/Gruen am Kreis oder als „unter Soll" in der
     * Leiste), zaehlt aufs Soll hin statt zu zaehlen. Jede dieser
     * Hintertueren ist hier einzeln abgeriegelt.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS({ soll: 5 })]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    for (let i = 0; i < 3; i++) await plus(0); // 0 → 3, Luecke 2
    const liste = query("[data-rolle='zaehlliste']");
    expect(liste.textContent).not.toMatch(/Soll|fehl|zu viel|stimmt/);
    expect(liste.querySelector("[class*='pruefKreisFehl']")).toBeNull();
    expect(liste.querySelector("[class*='pruefKreisOk']")).not.toBeNull();
    expect(query("[data-rolle='zaehl-summe']").textContent).not.toMatch(/Soll/);

    for (let i = 0; i < 4; i++) await plus(0); // 3 → 7, ueber Soll
    expect(liste.textContent).not.toMatch(/Soll|zu viel/);

    // Erst „Fach gezählt" nennt, was fehlt — und das Soll dazu.
    for (let i = 0; i < 4; i++) await minus(0); // 7 → 3
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='aufdeck']").textContent).toContain("2 fehlen");
    expect(query("[data-rolle='aufdeck-soll']").textContent).toBe("Soll 5");
  });
});

/**
 * DRK-309 — DIE STRECKE SPRICHT VON DEM, WAS DIE HELFERIN IN DER HAND HAELT.
 *
 * ⚠️ WARUM DAS EINE ZUSICHERUNG WERT IST UND NICHT NUR EINE FORMULIERUNG. Diese
 * Strecke ist die einzige Flaeche des Moduls, die eine Person OHNE Konto auf
 * einem privaten Telefon bedient — sie kann nichts nachschlagen und nichts
 * umschalten. „Aus dem Handlager aufs Fahrzeug legen" ueber einer Sanitaets-
 * tasche ist dort nicht ungenau, sondern eine Anweisung, die auf den falschen
 * Gegenstand zeigt.
 *
 * ⚠️ UND DIE PRAEPOSITION IST DER GRUND FUER DREI BAUSTEINE STATT EINEM: „aufs
 * Fahrzeug" und „in die Tasche" unterscheiden sich nicht nur im Nomen. Ein
 * Zusammenkleben aus dem Label ergaebe „auf die Tasche".
 */
describe("CheckFlow — die Art der Einheit (DRK-309)", () => {
  async function zaehlschritt(fahrzeug: typeof FZ | typeof TASCHE | typeof OHNE_ART) {
    await mount(
      <CheckFlow
        fahrzeug={fahrzeug}
        kontoZugang={false} {...VOLL}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 5, handlagerBestand: 20 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
  }

  it("sagt einer Tasche „in die Tasche“ und einem Fahrzeug „aufs Fahrzeug“", async () => {
    await zaehlschritt(FZ);
    expect(document.body.textContent).toContain("aus dem Handlager und legst es aufs Fahrzeug");
    await unmount();

    await zaehlschritt(TASCHE);
    const tasche = document.body.textContent ?? "";
    expect(tasche).toContain("aus dem Handlager und legst es in die Tasche");
    expect(tasche).not.toContain("aufs Fahrzeug");
  });

  it("faellt beim Zwischenstand auf das neutrale Wort zurueck, nie auf Fahrzeug", async () => {
    // Migration 0010 backfillt bewusst nicht. Auf „Fahrzeug" zu raten, weil das
    // der haeufigere Fall ist, machte aus einer offenen Frage still eine
    // Antwort — und zwar auf der Flaeche, auf der sie niemand pruefen kann.
    await zaehlschritt(OHNE_ART);
    const offen = document.body.textContent ?? "";
    expect(offen).toContain("aus dem Handlager und legst es in die Einheit");
    expect(offen).not.toContain("Fahrzeug");
  });

  it("bietet den Ausweg NEUTRAL an — die Liste dahinter fuehrt beide Arten", async () => {
    // Der Ausweg steht im LEERZUSTAND (nichts zu pruefen) und auf dem
    // Abschlussschirm; hier der erste, weil er ohne Zaehlarbeit erreichbar ist.
    await mount(
      <CheckFlow
        fahrzeug={TASCHE}
        kontoZugang={false} {...VOLL}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain("Andere Einheit");
    expect(text).not.toContain("Anderes Fahrzeug");
    // Und der Leerzustand nennt die Art der Einheit, die er meint.
    expect(text).toContain("Für diese Tasche ist weder ein Soll");
  });
});

describe("CheckFlow — Auffuellen im Fach (IDA-442)", () => {
  /** Ein Artikel in zwei Faechern, je Luecke 5, das Handlager hat 2: Fach 1 nimmt beide. */
  async function zweiFaecherKnapp() {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[
          POS({ id: "sp-1", soll: 5, handlagerBestand: 2 }),
          POS({ id: "sp-2", fachLabel: "Fach 2", soll: 5, handlagerBestand: 2 }),
        ]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await minus(0);
    await click(FACH_GEZAEHLT);
    await fill(NF_FELD, "2");
    await click(FACH_FERTIG); // → Fach 2 klappt auf
    await minus(0);
    await click(FACH_GEZAEHLT);
  }

  it("startet bei 0 und hat keinen Sammelknopf (IDA-377, IDA-426)", async () => {
    // IDA-377: bis hier stand der Vorschlag als Vorbelegung da, und die
    // Nachfuellung war bestaetigt, bevor jemand im Handlager war. IDA-426: auch
    // „Alles geholt" ist weg — jede Zeile bekommt ihren eigenen Eintrag.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 5, handlagerBestand: 2 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // Schon das ERSTE „−" macht die 0 zu einer Aussage (DRK-304) und loest
    // den Riegel; die weiteren klemmen bei `min` und aendern nichts.
    for (let i = 0; i < 5; i++) await minus(0); // Ist = 0
    await click(FACH_GEZAEHLT);
    expect(geholt()).toEqual(["0"]);
    expect(exists("[data-rolle='nf-alles']")).toBe(false);
    expect(document.body.textContent).not.toContain("Alles geholt");
  });

  it("das „aufgefüllt“-Feld ist TIPPBAR (IDA-377)", async () => {
    // Der Vorschlag ist keine Vorbelegung mehr; wer 12 geholt hat, tippt 12
    // statt zwoelfmal „+".
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 20, handlagerBestand: 20 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await minus(0); // Ist = 0, Luecke 20
    await click(FACH_GEZAEHLT);
    expect(query<HTMLInputElement>("input[aria-label='aufgefüllt Kompresse']").value).toBe("0");
    await fill("input[aria-label='aufgefüllt Kompresse']", "12");
    expect(geholt()).toEqual(["12"]);
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toEqual([
      { sollPositionId: "sp-1", ist: 0, nachfuellMenge: 12, boxMenge: 0 },
    ]);
  });

  it("ein eingetragenes „aufgefüllt“ uebersteht Zurueck und Weiter (IDA-377, IDA-442, IDA-444)", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 5, handlagerBestand: 20 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await minus(0); // Ist = 0, Luecke 5
    await click(FACH_GEZAEHLT);
    await fill(NF_FELD, "4");
    await click(FACH_FERTIG);
    await click(WEITER);
    await click(ZURUECK);
    // Kein Rueckfall auf 0 und kein Sprung auf den Vorschlag.
    await fachOeffnen("Fach 1");
    expect(geholt()).toEqual(["4"]);
    // IDA-442: die Zaehlung bleibt nach dem Aufdecken aenderbar. IDA-444: „aufgefüllt" bleibt stehen,
    // auch wenn die Luecke kleiner wird — was drueber geht, sagt der Chip.
    for (let i = 0; i < 3; i++) await plus(0); // Ist = 3, Luecke 2
    expect(geholt()).toEqual(["4"]);
    expect(query("[data-rolle='nf-drueber']").textContent).toBe("damit 2 zu viel");
    // Ohne Luecke steht kein Zaehler mehr da, und es geht nichts mit.
    for (let i = 0; i < 2; i++) await plus(0); // Ist = 5
    expect(geholt()).toEqual([]);
    await click(FACH_FERTIG);
    await click(WEITER);
    await alleGeraeteOk();
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen[0].nachfuellMenge).toBe(0);
  });

  it("IDA-444: der Helfer darf MEHR eintragen, als die Luecke gross ist — und das Geraet merkt es sich", async () => {
    // Entscheidung 05.12.2026: wer eine ganze Packung hineinlegt, traegt ein, was drin ist.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 5, handlagerBestand: 20 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    for (let i = 0; i < 3; i++) await plus(0); // Ist = 3, Luecke = 2
    await click(FACH_GEZAEHLT);
    const hoch = () => clickElement(query("button[aria-label='aufgefüllt Kompresse erhöhen']"));
    for (let i = 0; i < 3; i++) await hoch();
    expect(geholt()).toEqual(["3"]);
    expect(query("[data-rolle='nf-drueber']").textContent).toBe("damit 1 zu viel");
    await fill(NF_FELD, "9");
    expect(geholt()).toEqual(["9"]);
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toEqual([
      { sollPositionId: "sp-1", ist: 3, nachfuellMenge: 9, boxMenge: 0 },
    ]);
    // 3 + 9 bei Soll 5: 7 zu viel, gemerkt auf diesem Geraet und auf dem Fertig-Schirm genannt.
    const gemerkt = JSON.parse(localStorage.getItem("lagerbuch:ueberbestand:v1") ?? "[]");
    expect(gemerkt).toMatchObject([{ fahrzeugId: "fz-1", sollPositionId: "sp-1", menge: 7, fachLabel: "Fach 1" }]);
    expect(query("[data-rolle='ueberbestand-fertig']").textContent).toContain("7 × Kompresse (Fach 1)");
  });

  it("IDA-444: zeigt am aufgedeckten Fach, was der letzte Check dort zu viel fand — nicht vorher", async () => {
    // Uhr fest am Mittag: zwischen Mitternacht und 5 Uhr (Suite-Zone) waere „vor 5 Stunden" schon „Gestern".
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    onTestFinished(() => { vi.useRealTimers(); });
    localStorage.setItem("lagerbuch:ueberbestand:v1", JSON.stringify([{
      fahrzeugId: "fz-1", fahrzeugName: "RTW 1", einheitenart: "fahrzeug", sollPositionId: "sp-1",
      fachLabel: "Fach 1", artikelName: "Kompresse", menge: 3, seit: Date.now() - 5 * 3_600_000 - 60_000,
    }]));
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        soll={[POS({ soll: 5, handlagerBestand: 20 })]}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // Blind gezaehlt (IDA-219): vor „Fach gezählt" steht nichts davon da.
    expect(exists("[data-rolle='ueberbestand-fach']")).toBe(false);
    for (let i = 0; i < 5; i++) await plus(0);
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='ueberbestand-fach']").textContent).toBe("Vor 5 Stunden lagen hier 3 zu viel.");
    // Der Abschluss mit stimmender Zaehlung vergisst die Zeile.
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);
    expect(localStorage.getItem("lagerbuch:ueberbestand:v1")).toBeNull();
    expect(exists("[data-rolle='ueberbestand-fertig']")).toBe(false);
  });

  it("warnt erst, wenn MEHR verlangt wird, als der Handlager hergibt", async () => {
    // Befund 32: die Warnung kommt erst, wenn ueber alle Zeilen eines Artikels
    // mehr verlangt wird, als der Handlager hergibt. Beide Seiten stehen hier.
    await zweiFaecherKnapp();
    // sp-1 = 2, sp-2 = 0 — zusammen genau die verfuegbaren 2.
    expect(geholt()).toEqual(["0"]);
    expect(exists("[data-rolle='nf-knappheit']")).toBe(false);

    // Von Hand auf 3 hochgestellt → verlangt 5, verfuegbar 2.
    const plus = query("button[aria-label='aufgefüllt Kompresse erhöhen']");
    for (let i = 0; i < 3; i++) await clickElement(plus);
    expect(geholt()).toEqual(["3"]);
    expect(exists("[data-rolle='nf-knappheit']")).toBe(true);
  });

  /**
   * ⚠️ WARUM ES DIESEN TEST GIBT (Review-Befund 1). `.chip` ist ein KURZstatus:
   * `white-space: nowrap`, `border-radius: 99px`, `padding: 2.5px 9px`,
   * `font-size: 12px` (`helfer.module.css:227-230`), und die umgebende `.karte`
   * traegt `overflow: hidden` (`:186`). In diesen Chip laeuft hier ein Satz von
   * 83 Zeichen: bei 390px Geraetebreite bleiben 334px Karteninnenraum, der Satz
   * braucht bei 12px/600 rund 500px. Ohne Umbruchmoeglichkeit schneidet
   * `overflow: hidden` den Ueberhang OHNE Ellipse ab — die Helferin liest
   * „Handlager reicht nicht fuer alle Positio…" und bekommt die eigentliche
   * Ansage („es wird nur gebucht, was verfuegbar ist") nie zu sehen. Es ist der
   * EINZIGE Hinweis VOR dem Abschluss, dass die Buchung serverseitig gekappt
   * wird.
   *
   * ⚠️ WARUM ER DIE REGEL LIEST UND NICHT DAS AUSSEHEN. jsdom berechnet kein
   * CSS. Der Test belegt deshalb das gerenderte Klassenpaar UND liest
   * `.chip.warnhinweis`: zwei Klassen sind spezifischer als `.chip` und lassen
   * die Umbruchregeln nicht von der Stylesheet-Reihenfolge abhängen.
   */
  it("der Knappheitssatz nutzt die umbruchfaehige Warnhinweis-Klasse", async () => {
    const chip = regeln(".chip");
    const hinweis = regeln(".chip.warnhinweis");
    // Die Voraussetzung des Befunds, aus dem Stylesheet GELESEN statt behauptet:
    // faellt `nowrap` in T64 je weg, geht diese Zeile rot und der naechste Leser
    // weiss, dass die Ueberschreibung neu zu bewerten ist.
    expect(chip.get("white-space")).toBe("nowrap");

    await zweiFaecherKnapp();
    const plus = query("button[aria-label='aufgefüllt Kompresse erhöhen']");
    for (let i = 0; i < 3; i++) await clickElement(plus);

    const w = query("[data-rolle='nf-knappheit'] [data-rolle='helfer-chip']");
    expect(w.textContent).toContain("Gebucht wird nur, was da ist.");

    expect(w.className).toMatch(/warnhinweis/);

    // Und die Geometrie MUSS mit: `border-radius: 99px` mit `padding: 2.5px 9px`
    // ueber zwei Zeilen ist ein zerlaufendes Oval — man tauschte Abschneiden
    // gegen Unlesbarkeit. Die Liste ist genau die Schnittmenge aus „steht in
    // `.chip`" und „macht einen SATZ unlesbar".
    for (const eig of ["display", "white-space", "border-radius", "padding", "font-size"]) {
      expect(chip.has(eig)).toBe(true);
      expect(hinweis.get(eig)).toBeTruthy();
      expect(hinweis.get(eig)).not.toBe(chip.get(eig));
    }

    // Der Ton bleibt, wo er war: die Ueberschreibung tauscht die FORM, nicht die
    // Farbe. `gelb` ist die Warnstufe (§6.6.2) — ohne die Klassen waere es ein
    // Absatz ohne Ampelwert.
    expect(w.className).toMatch(/chip/);
    expect(w.className).toMatch(/gelb/);
  });
});

/**
 * IDA-442 — ZAEHLEN UND AUFFUELLEN IN EINEM GANG. „Fach gezählt" deckt nur DIESES
 * Fach auf; danach „Fach fertig". IDA-458: was dann noch fehlt, steht von selbst
 * auf der Holliste (nach Handlager-Fach sortiert), und „Holen" oeffnet sie
 * jederzeit. IDA-226 bleibt: jede Zeile der Holliste nennt, wohin es gehoert.
 */
describe("CheckFlow — Fach fuer Fach aufdecken (IDA-442)", () => {
  const DREI = [
    POS({ id: "sp-1", fachLabel: "Fach 1", soll: 3, handlagerFach: "B-02" }),
    POS({ id: "sp-2", fachLabel: "Fach 2", soll: 2, handlagerFach: "B-02" }),
    POS({ id: "sp-3", fachLabel: "Fach 2", artikelId: "art-2", artikelName: "Mullbinde", soll: 2, handlagerFach: "A-01" }),
  ];
  const zaehle = (soll = DREI, geraete: CheckGeraet[] = []) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      fahrzeug={FZ}
      geraete={geraete}
      flaschen={[]}
      verfall={{}}
      warn={WARN}
      soll={soll}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );

  it("deckt nur das gezaehlte Fach auf — das andere bleibt blind", async () => {
    await zaehle();
    await minus(0);
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='fach'][data-fach='Fach 1']").getAttribute("data-stand")).toBe("aufgedeckt");
    expect(query("[data-rolle='aufdeck']").textContent).toContain("3 fehlen");
    expect(query("[data-rolle='nf-handlagerfach']").textContent).toBe("Handlager-Fach B-02");

    // Frei waehlbar: Fach 2 aufgeklappt, bevor Fach 1 fertig ist — dort steht nichts vom Soll.
    await fachOeffnen("Fach 2");
    expect(exists("[data-rolle='aufdeck']")).toBe(false);
    expect(query("[data-rolle='zaehlliste']").textContent).not.toMatch(/Soll|fehl/);
    // Fach 1 merkt sich, wo es stand.
    await fachOeffnen("Fach 1");
    expect(exists("[data-rolle='aufdeck']")).toBe(true);
  });

  it("nennt den Stammplatz und, wenn er nicht reicht, den Nachfüllplatz (IDA-476)", async () => {
    await zaehle([POS({
      soll: 5,
      plaetze: {
        stammplatz: "Handlager 1, Ebene 2, Fach B-02", stammRang: [0, 2, "B-02"],
        nachfuellplatz: "Handlager 3, Ebene 1", nachfuellRang: [1, 1, ""], stammBestand: 2,
      },
    })]);
    await minus(0);
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='nf-handlagerfach']").textContent).toBe("Handlager 1, Ebene 2, Fach B-02");
    expect(query("[data-rolle='nf-nachfuell']").textContent).toBe("Den Rest holen ausHandlager 3, Ebene 1");
    await click(HOLEN);
    const gruppen = queryAll("[data-rolle='hol-fach']").map((g) => g.textContent ?? "");
    expect(gruppen[0]).toMatch(/^Handlager 1, Ebene 2, Fach B-02Kompresse5 fehlen.*Den Rest holen ausHandlager 3, Ebene 1/);
  });

  it("was stimmt, sagt „stimmt\" — und ohne Fehlmenge gibt es kein „Holen\"", async () => {
    await zaehle([POS({ soll: 2 })]);
    await plus(0);
    await plus(0);
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='aufdeck']").textContent).toContain("stimmt");
    expect(exists(HOLEN)).toBe(false);
    expect(exists("[data-rolle='fach-holhinweis']")).toBe(false);
    expect(exists(FACH_FERTIG)).toBe(true);
  });

  it("nach „Fach fertig\" klappt das naechste OFFENE Fach auf — reihum, Erledigtes uebersprungen", async () => {
    const soll = [
      POS({ id: "sp-1", fachLabel: "Fach 1" }),
      POS({ id: "sp-2", fachLabel: "Fach 2" }),
      POS({ id: "sp-3", fachLabel: "Fach 3" }),
    ];
    await zaehle(soll);
    // Mit Fach 2 begonnen: danach kommt Fach 3, dann von vorn Fach 1.
    await fachOeffnen("Fach 2");
    await allesZaehlenImOffenen();
    expect(offenesFach()).toBe("Fach 3");
    await allesZaehlenImOffenen();
    expect(offenesFach()).toBe("Fach 1");
    await allesZaehlenImOffenen();
    expect(offenesFach()).toBe(null);
    expect(exists(ABSCHLIESSEN)).toBe(true);
  });

  /*
   * IDA-458 — DIE HOLLISTE JEDERZEIT. Niemand entscheidet je Fach, ob er gleich oder spaeter holt:
   * „Fach fertig" ist der eine Knopf, und was offen bleibt, steht von selbst auf der Liste.
   */
  it("„Holen\" zeigt, was STAND JETZT fehlt — schon bevor alle Faecher gezaehlt sind", async () => {
    await zaehle();
    expect(exists(HOLEN)).toBe(false);          // noch nichts gezaehlt, also nichts bekannt
    await minus(0);
    await click(FACH_GEZAEHLT);
    // Aufgedeckt reicht: die Fehlmenge ist bekannt, auch ohne „Fach fertig".
    expect(query(HOLEN).textContent).toBe("Holen · 3 Teile");
    expect(query("[data-rolle='fach-holhinweis']").textContent).toBe("3 Teile fehlen noch – steht auf der Holliste");
    await click(FACH_FERTIG); // → Fach 2, noch blind
    expect(query("[data-rolle='fach'][data-fach='Fach 1']").getAttribute("data-stand")).toBe("fehlt");
    expect(query("[data-rolle='fach'][data-fach='Fach 1'] [data-rolle='fach-stand']").textContent).toBe("3 fehlen noch");

    await click(HOLEN);
    expect(exists("[data-rolle='zaehlliste']")).toBe(false);
    expect(query("[data-rolle='check-einheit']").textContent).toContain("Holliste");
    expect(query("[data-rolle='holliste-stand']").textContent).toContain("Stand jetzt: 3 Teile für 1 Fach.");
    // Fach 2 ist noch blind: die Liste verraet nichts daraus, sagt aber, dass es fehlt.
    expect(query("[data-rolle='holliste-ungezaehlt']").textContent).toContain("1 Fach ist noch nicht gezählt");
    const gruppen = queryAll("[data-rolle='hol-fach']").map((g) => g.textContent ?? "");
    expect(gruppen).toHaveLength(1);
    expect(gruppen[0]).toMatch(/^Handlager-Fach B-02Kompresse3 fehlenEinräumen inFach 1/);
    expect(query("[data-rolle='holliste-rest']").textContent).toContain("Noch 3 Teile offen");

    // Aufgefuellt: die Zeile bleibt stehen (Momentaufnahme), der Rest geht auf null.
    await auffuellen();
    expect(queryAll("[data-rolle='nf-zeile']")).toHaveLength(1);
    expect(query("[data-rolle='holliste-rest']").textContent).toBe("Alles aufgefüllt");
    await click("[data-rolle='holliste-fertig']");
    expect(exists("[data-rolle='zaehlliste']")).toBe(true);
    expect(exists(HOLEN)).toBe(false);
    expect(query("[data-rolle='fach'][data-fach='Fach 1'] [data-rolle='fach-stand']").textContent).toBe("fertig");
    // Dasselbe Feld wie im Fach: dort steht die 3 ebenfalls.
    await fachOeffnen("Fach 1");
    expect(geholt()).toEqual(["3"]);
  });

  it("sammelt alle Faecher auf einer Liste — nach Handlager-Fach sortiert, mit Ziel-Fach", async () => {
    await zaehle();
    await minus(0);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG); // → Fach 2
    await minus(0);
    await minus(1);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);

    // Alles gezaehlt: „Holen" steht neben „Abschließen".
    expect(exists(ABSCHLIESSEN)).toBe(true);
    expect(query(HOLEN).textContent).toBe("Holen · 7 Teile");
    await click(HOLEN);
    expect(query("[data-rolle='holliste-stand']").textContent).toContain("Stand jetzt: 7 Teile für 2 Fächer.");
    expect(exists("[data-rolle='holliste-ungezaehlt']")).toBe(false);
    const gruppen = queryAll("[data-rolle='hol-fach']").map((g) => g.textContent ?? "");
    expect(gruppen).toHaveLength(2);
    expect(gruppen[0]).toMatch(/^Handlager-Fach A-01Mullbinde2 fehlenEinräumen inFach 2/);
    expect(gruppen[1]).toMatch(/^Handlager-Fach B-02Kompresse3 fehlenEinräumen inFach 1.*Kompresse2 fehlenEinräumen inFach 2/);

    // Aufgefuellt wird auf der Holliste — und kommt so an.
    await auffuellen();
    await click("[data-rolle='holliste-zurueck']");
    expect(exists(HOLEN)).toBe(false);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toStrictEqual([
      { sollPositionId: "sp-1", ist: 0, nachfuellMenge: 3, boxMenge: 0 },
      { sollPositionId: "sp-2", ist: 0, nachfuellMenge: 2, boxMenge: 0 },
      { sollPositionId: "sp-3", ist: 0, nachfuellMenge: 2, boxMenge: 0 },
    ]);
  });

  it("wer im Fach gleich auffuellt, hat nichts auf der Liste — und wer nichts holt, schliesst trotzdem ab", async () => {
    await zaehle([POS({ soll: 3 }), POS({ id: "sp-2", fachLabel: "Fach 2", soll: 2 })]);
    await minus(0);
    await click(FACH_GEZAEHLT);
    await auffuellen();
    expect(exists(HOLEN)).toBe(false);
    await click(FACH_FERTIG);
    await minus(0);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    expect(query(HOLEN).textContent).toBe("Holen · 2 Teile");
    // Holen ist ein Angebot, kein Riegel.
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toStrictEqual([
      { sollPositionId: "sp-1", ist: 0, nachfuellMenge: 3, boxMenge: 0 },
      { sollPositionId: "sp-2", ist: 0, nachfuellMenge: 0, boxMenge: 0 },
    ]);
  });

  it("„Holen\" steht auch in den Schritten danach und fuehrt dorthin zurueck", async () => {
    await zaehle([POS({ soll: 1 })], [GERAET]);
    await minus(0);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    await click("[data-rolle='weiter']");
    expect(query("[data-rolle='check-einheit']").textContent).toContain("Geräte");
    expect(query(HOLEN).textContent).toBe("Holen · 1 Teil");
    await click(HOLEN);
    expect(query("[data-rolle='nf-zeile']").textContent).toContain("1 fehlt");
    await auffuellen();
    await click("[data-rolle='holliste-fertig']");
    expect(query("[data-rolle='check-einheit']").textContent).toContain("Geräte");
    expect(exists(HOLEN)).toBe(false);
  });

  it("ein Entwurf von vorher mit „Später holen\" ist ein fertiges Fach, dessen Fehlmenge auf der Liste steht", async () => {
    await zaehle([POS({ soll: 2 })]);
    await minus(0);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    await unmount();
    for (const k of Object.keys(localStorage).filter((x) => x.startsWith("iuk-entwurf:"))) {
      const roh = JSON.parse(localStorage.getItem(k)!);
      expect(roh.stand.fach).toEqual({ "Fach 1": "fertig" });
      roh.stand.fach = { "Fach 1": "spaeter" };
      localStorage.setItem(k, JSON.stringify(roh));
    }
    await zaehle([POS({ soll: 2 })]);
    expect(query("[data-rolle='fach'][data-fach='Fach 1'] [data-rolle='fach-stand']").textContent).toBe("2 fehlen noch");
    expect(exists(ABSCHLIESSEN)).toBe(true);
    expect(query(HOLEN).textContent).toBe("Holen · 2 Teile");
  });

  it("eine nach dem Aufdecken geaenderte Zaehlung bleibt erlaubt — und geht als Vermerk mit", async () => {
    await zaehle([POS({ soll: 5 })]);
    for (let i = 0; i < 3; i++) await plus(0);
    await click(FACH_GEZAEHLT);
    expect(exists("[data-rolle='aufdeck-vermerk']")).toBe(false);
    await plus(0); // 3 → 4
    expect(query("[data-rolle='aufdeck-vermerk']").textContent).toBe("geändert, vorher 3");
    expect(query("[data-rolle='aufdeck']").textContent).toContain("1 fehlt");
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toStrictEqual([
      { sollPositionId: "sp-1", ist: 4, nachfuellMenge: 0, boxMenge: 0, istAufgedeckt: 3 },
    ]);
  });

  it("zurueck auf den Stand beim Aufdecken: kein Vermerk", async () => {
    await zaehle([POS({ soll: 5 })]);
    for (let i = 0; i < 3; i++) await plus(0);
    await click(FACH_GEZAEHLT);
    await plus(0);
    await minus(0);
    expect(exists("[data-rolle='aufdeck-vermerk']")).toBe(false);
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].positionen).toStrictEqual([
      { sollPositionId: "sp-1", ist: 3, nachfuellMenge: 0, boxMenge: 0 },
    ]);
  });

  it("der Fertig-Schirm fuehrt keine Einraeumliste mehr — eingeraeumt ist schon (IDA-442)", async () => {
    await zaehle();
    await allesZaehlen({ auffuellen: true });
    await click(ABSCHLIESSEN);
    expect(exists("[data-rolle='einraeum-liste']")).toBe(false);
    expect(exists("[data-rolle='check-ergebnis']")).toBe(true);
  });
});

describe("CheckFlow — die Nutzlast (§12.1 Punkt 1)", () => {
  it("sendet genau das Gezaehlte — Ist, Nachfuellmenge, Geraet und Druck", async () => {
    // ⚠️ Ohne diese Zusicherung ist KEINE der acht 1:1-Zeilen der Brief-Tabelle
    // gedeckt: `?? p.soll`, das greedy Ergebnis, die Geraeteantwort und der
    // Druck erreichen die Leitung nur ueber `zaehlung()`, und die Rueckmeldung
    // ist gemockt. IDA-377: Geraet und Druck haben keine Vorbelegung mehr, und
    // der Vorschlag kommt erst mit „Alles geholt".
    //
    // `toStrictEqual` und nicht `toEqual` (N-4, empirisch belegt): `bemerkung`
    // wird in `checkNutzlast` BEDINGT gespreizt — `toEqual` behandelte einen
    // Schluessel mit Wert `undefined` wie einen fehlenden.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS({ soll: 5 })]}
        geraete={[GERAET]}
        flaschen={[FLASCHE]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    for (let i = 0; i < 3; i++) await plus(0); // Ist = 3
    // Angetippt und wieder auf den Ausgangswert gestellt: NUR Geaendertes wird
    // gesendet (:152-155) — hier also NICHTS.
    await verfallAufklappen();
    await fill("[data-rolle='zaehlliste'] input[type='month']", "2027-03");
    await fill("[data-rolle='zaehlliste'] input[type='month']", "2026-09");
    await click(FACH_GEZAEHLT);
    await auffuellen(); // Luecke 2, Handlager 20 → 2
    await click(FACH_FERTIG);
    await click(WEITER);
    await click("[data-rolle='geraet-fehlt']");
    await click(WEITER);
    await druckAblesen(199);
    await click(ABSCHLIESSEN);

    expect(abschluss).toHaveBeenCalledTimes(1);
    expect(abschluss.mock.calls[0][0]).toStrictEqual({
      fahrzeugId: "fz-1",
      // IDA-358: die Sendungs-ID des Geraets — der Server erkennt daran eine Wiederholung.
      sendungId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      positionen: [{ sollPositionId: "sp-1", ist: 3, nachfuellMenge: 2, boxMenge: 0 }],
      // IDA-377: ein fehlendes Geraet traegt KEINEN Zustand mehr.
      geraete: [{ geraetId: "g-1", vorhanden: false }],
      flaschen: [{ flascheId: "o-1", druckBar: 199 }],
      // IDA-433: ohne BZ-Geräte eine leere Liste
      bzGeraete: [],
      verfaelle: [],
      // IDA-222: ein Vollcheck ohne Plomben sendet keine
      art: "voll",
      plomben: [],
    });
  });

  describe("IDA-412: Verfall je Fach", () => {
    const ZWEI = [
      POS({ id: "sp-schublade", fachLabel: "Schublade 1" }),
      POS({ id: "sp-rucksack", fachLabel: "Rucksack" }),
    ];
    const zweiFaecher = (verfallFach: Record<string, string>) => mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={ZWEI}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2027-03" }}
        verfallFach={verfallFach}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    /** IDA-442: je Fach ist eins aufgeklappt — der Knopf DIESES Fachs. */
    const knopf = async (fach: string) => {
      await fachOeffnen(fach);
      return query("[data-rolle='verfall-knopf']");
    };

    it("zeigt je Fach sein Datum — ohne eigenes das der Einheit", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
      onTestFinished(() => { vi.useRealTimers(); });
      await zweiFaecher({ "sp-rucksack": "2027-06" });
      expect((await knopf("Schublade 1")).getAttribute("aria-label")).toMatch(/^Kompresse \(Schublade 1\): Verfall .*03\/27/);
      expect((await knopf("Rucksack")).getAttribute("aria-label")).toMatch(/^Kompresse \(Rucksack\): Verfall .*06\/27/);
    });

    it("ändert sich EIN Fach, gehen ALLE Fächer des Artikels mit ihrem angezeigten Wert", async () => {
      await zweiFaecher({ "sp-rucksack": "2027-06" });
      await clickElement(await knopf("Schublade 1"));
      await fill("[data-rolle='zaehlliste'] input[type='month']", "2028-01");
      await allesZaehlen();
      await click(ABSCHLIESSEN);
      expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([
        { sollPositionId: "sp-schublade", verfall: "2028-01" },
        { sollPositionId: "sp-rucksack", verfall: "2027-06" },
      ]);
    });

    it("nichts geändert → nichts gesendet", async () => {
      await zweiFaecher({ "sp-rucksack": "2027-06" });
      await allesZaehlen();
      await click(ABSCHLIESSEN);
      expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([]);
    });
  });

  it("ein GEAENDERTER Verfall wird gesendet", async () => {
    // Die Gegenprobe zum Filter oben: ohne sie bliebe „nur Geaendertes" auch
    // dann gruen, wenn gar nichts mehr gesendet wuerde.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    await fill("[data-rolle='zaehlliste'] input[type='month']", "2027-03");
    await allesZaehlen();
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([
      { sollPositionId: "sp-1", verfall: "2027-03" },   // IDA-412: je Fach
    ]);
  });

  it("ein GELEERTES Feld loescht die Angabe — es ist nicht „unangetastet\"", async () => {
    // Der Leerknopf am Feld (DRK-306) schreibt genau das: „keine Angabe".
    // `checkNutzlast` unterscheidet drei Faelle — fehlender Eintrag =
    // unangetastet, `""`/`null` = LOESCHEN. Ohne diesen Test deckten die beiden
    // Tests oben nur zwei davon ab, und ein Filter, der die geleerte Angabe
    // mit wegwirft, bliebe gruen.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    await fill("[data-rolle='zaehlliste'] input[type='month']", "");
    await allesZaehlen();
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([
      { sollPositionId: "sp-1", verfall: null },   // IDA-412: je Fach
    ]);
  });
});

describe("CheckFlow — der Geraeteschritt (Befund 35)", () => {
  /** Nur ein Geraet: der Geraeteschritt ist der einzige und schliesst ab. */
  const geraeteSchritt = (g: CheckGeraet) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      fahrzeug={FZ}
      soll={[]}
      geraete={[g]}
      flaschen={[]}
      verfall={{}}
      warn={WARN}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );
  const fehltGedrueckt = () => query("[data-rolle='geraet-fehlt']").getAttribute("aria-pressed");
  const zustandsChips = () =>
    queryAll("[data-rolle='geraet-zustand']").map((e) => e.getAttribute("aria-pressed"));
  const geraeteKreis = () => query("[data-rolle='geraet'] [class*='pruefKreis']");

  it("die Auswahl steht NICHT allein auf der Farbe — Haken UND `aria-pressed` tragen sie", async () => {
    // §2 Punkt 21 und T70: „Bedeutung nie allein ueber Farbe", „jeder Status
    // traegt zusaetzlich Text". Der Chiptext ist im gewaehlten wie im
    // ungewaehlten Fall derselbe; ohne `aria-pressed` waere die Auswahl fuer
    // eine Bildschirmleserin gar nicht vorhanden.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const gedrueckt = (rolle: string) =>
      query(`[data-rolle='${rolle}']`).getAttribute("aria-pressed");
    const haken = (rolle: string) => queryAll(`[data-rolle='${rolle}'] svg`).length;
    const zustaende = () =>
      queryAll("[data-rolle='geraet-zustand']").map((e) => e.getAttribute("aria-pressed"));
    const kreis = () => query("[data-rolle='geraet'] [class*='pruefKreis']");

    // IDA-377: KEINE VORBELEGUNG — nichts gedrueckt, kein Haken. Offen ist ein
    // Geraet daran, dass keiner seiner Chips gedrueckt ist, und an der Leiste
    // („Noch n von m offen", Test unten).
    // IDA-434: kein Knopf „vorhanden" mehr; der Kreis ist neutral, solange nichts beantwortet ist.
    expect(queryAll("[data-rolle='geraet-vorhanden']")).toHaveLength(0);
    expect(gedrueckt("geraet-fehlt")).toBe("false");
    expect(zustaende()).toEqual(["false", "false", "false"]);
    expect(queryAll("[data-rolle='geraet'] svg").length).toBe(0);
    expect(kreis().className).not.toMatch(/pruefKreis(Ok|Fehl)/);

    // Ein Zustand sagt zugleich „vorhanden" — ein Tipp statt zwei (IDA-377).
    await clickElement(queryAll("[data-rolle='geraet-zustand']")[0]);
    expect(gedrueckt("geraet-fehlt")).toBe("false");
    expect(kreis().className).toMatch(/pruefKreisOk/);

    // ⚠️ DIE SEHENDE HAELFTE der Befund-35-Reparatur (Review-Befund 4). Ohne
    // den Haken unterscheidet sich der gewaehlte Chip vom ungewaehlten NUR
    // durch die Farbe — der Chiptext ist in beiden Faellen derselbe, und ein
    // `<svg>` traegt keinen Text, faellt also durch jede `textContent`-Zusicherung
    // hindurch. `aria-pressed` allein deckt nur die Bildschirmleserin ab.
    expect(haken("geraet-fehlt")).toBe(0);

    expect(zustaende()).toEqual(["true", "false", "false"]);
    // Genau EINER der drei traegt den Haken — der gewaehlte.
    expect(haken("geraet-zustand")).toBe(1);

    await click("[data-rolle='geraet-fehlt']");
    expect(gedrueckt("geraet-fehlt")).toBe("true");
    // Der Haken wandert mit dem Zustand mit.
    expect(haken("geraet-fehlt")).toBe(1);
    expect(kreis().className).toMatch(/pruefKreisFehl/);
    // Ein fehlendes Geraet hat keinen Zustand — die Chips bleiben aber stehen (IDA-459).
    expect(zustaende()).toEqual(["false", "false", "false"]);
  });

  /*
   * IDA-459 — EIN FEHLTIPP AUF „FEHLT" IST VERZEIHBAR. Vorher verschwanden die Zustands-Chips, und
   * ein zweiter Tipp setzte wieder „fehlt": aus dem Zustand kam niemand heraus.
   */
  it("„fehlt\" laesst sich zuruecknehmen: ein zweiter Tipp macht das Geraet wieder offen", async () => {
    await geraeteSchritt(GERAET);
    await click("[data-rolle='geraet-fehlt']");
    expect(fehltGedrueckt()).toBe("true");
    await click("[data-rolle='geraet-fehlt']");
    expect(fehltGedrueckt()).toBe("false");
    expect(geraeteKreis().className).not.toMatch(/pruefKreis(Ok|Fehl)/);
    // Wieder unbeantwortet: der Schritt ist gesperrt wie am Anfang.
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
  });

  it("nach „fehlt\" korrigiert ein Tipp auf einen Zustand — das Geraet ist dann da", async () => {
    await geraeteSchritt(GERAET);
    await click("[data-rolle='geraet-fehlt']");
    await clickElement(queryAll("[data-rolle='geraet-zustand']")[0]);
    expect(fehltGedrueckt()).toBe("false");
    expect(zustandsChips()).toEqual(["true", "false", "false"]);
    expect(geraeteKreis().className).toMatch(/pruefKreisOk/);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].geraete).toEqual([
      expect.objectContaining({ geraetId: "g-1", vorhanden: true, zustand: "In Ordnung" }),
    ]);
  });

  /**
   * ⚠️ WARUM ES DIESEN TEST GIBT (Review-Befund 2). Die vier Auswahlknoepfe
   * tragen die CSS-Modulklasse `.chipKnopf`, welche das UA-Chrome entfernt und
   * das 56x56px-Tippziel setzt (DRK-399). Ohne diese Klasse bliebe um die
   * rund 21px hohe Chip-Pille das Browser-Chrome stehen. „Tap-Mass 56px" ist
   * eine Querschnittsregel dieses Plans, und
   * `core/theme/tokens.ts:33` begruendet sie woertlich („Bedienung mit
   * Handschuhen … eine Einsatzanforderung, keine Stilfrage", zitiert in
   * `_ui/Stepper.tsx:10-11`). Diese vier Knoepfe SIND der Geraeteschritt, und
   * ein Fehlgriff schreibt „fehlt" oder „Defekt" ins Journal.
   *
   * ⚠️ GEPRUEFT WIRD `>= 56`, NICHT `>= 44` (DRK-399): bis dahin prueften
   * diese Zeilen die `FullShell`-Dichte, und die 44 standen gruen neben einer
   * Einsatzanforderung von 56. Und `>=`, nicht `=== "56px"`: die Regel ist das
   * Tippmass, nicht der Literalwert. Ob die Zeile dabei umbricht, sieht nur ein
   * echter Browser (`e2e/lagerbuch-helfer.spec.ts`, DRK-399).
   *
   * ⚠️ jsdom berechnet kein CSS (`HelferChip.tsx:22-28`); deshalb prüft der
   * Test die gerenderte Klasse und ihre deklarierte Regel gemeinsam.
   */
  it("die vier Auswahlknoepfe sind mit Handschuhen treffbar (Tippmass)", async () => {
    await mount(
      <CheckFlow kontoZugang={false} {...VOLL} fahrzeug={FZ} soll={[]} geraete={[GERAET]} flaschen={[]} verfall={{}} warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const knoepfe = queryAll(
      "[data-rolle='geraet-fehlt'], [data-rolle='geraet-zustand']",
    );
    // Ohne diese Zahl liefe die Schleife bei leerem Trefferarray durch, ohne
    // eine einzige Zusicherung auszufuehren (Regel 2). Seit IDA-434 vier: „vorhanden" ist weg.
    expect(knoepfe.length).toBe(4);
    const chipKnopf = regeln(".chipKnopf");
    for (const k of knoepfe) {
      expect(k.className).toMatch(/chipKnopf/);
      expect(Number.parseInt(chipKnopf.get("min-height") ?? "", 10)).toBeGreaterThanOrEqual(56);
      // Auch die BREITE: „fehlt" war als Tippziel 42,5px schmal (DRK-399).
      expect(Number.parseInt(chipKnopf.get("min-width") ?? "", 10)).toBeGreaterThanOrEqual(56);
      // Das UA-Chrome um jede Pille muss mit weg, sonst sitzt der vergroesserte
      // Knopf als grauer Kasten um den Chip.
      expect(chipKnopf.get("border")).toBe("0");
      expect(chipKnopf.get("background")).toBe("none");
      // `inline-flex` + `center`: die Hoehe entsteht sonst nur unter dem Chip
      // statt um ihn herum, und das Tippziel liegt neben dem, was man sieht.
      expect(chipKnopf.get("display")).toBe("inline-flex");
      expect(chipKnopf.get("align-items")).toBe("center");
    }
  });

  /*
   * IDA-377 — GERAETE STARTEN UNBEANTWORTET. Bis hier stand jedes Geraet auf
   * „vorhanden, In Ordnung", und ein durchgetippter Check bezeugte Geraete, die
   * niemand angesehen hatte. Jetzt sperrt ein offenes Geraet den Schritt — in
   * beiden Lagen, als Zwischen- und als letzter Schritt.
   */
  const ZWEI_GERAETE: CheckGeraet[] = [GERAET, { id: "g-2", typ: "medizin", name: "AED" }];
  const geraeteFlow = (flaschen: CheckFlasche[] = []) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      fahrzeug={FZ}
      soll={[]}
      geraete={ZWEI_GERAETE}
      flaschen={flaschen}
      verfall={{}}
      warn={WARN}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );
  const zeile = (i: number) => queryAll("[data-rolle='geraet']")[i]!;
  const tippe = (i: number, text: string) => clickElement(
    [...zeile(i).querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text)!,
  );
  const zustandVon = (i: number) =>
    [...zeile(i).querySelectorAll("[data-rolle='geraet-zustand'][aria-pressed='true']")]
      .map((b) => b.textContent);

  it("ein unbeantwortetes Geraet sperrt „Abschließen“ — und sendet nichts (IDA-377)", async () => {
    await geraeteFlow();
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 2 von 2 offen");
    await click(ABSCHLIESSEN);
    expect(abschluss).not.toHaveBeenCalled();

    await tippe(0, "In Ordnung");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 von 2 offen");
    await tippe(1, "fehlt");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("2 Geräte geprüft");
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].geraete).toStrictEqual([
      { geraetId: "g-1", vorhanden: true, zustand: "In Ordnung" },
      { geraetId: "g-2", vorhanden: false },
    ]);
  });

  it("ein unbeantwortetes Geraet sperrt auch „Weiter“ (IDA-377)", async () => {
    await geraeteFlow([FLASCHE]);
    expect(query<HTMLButtonElement>(WEITER).disabled).toBe(true);
    await click(WEITER);
    expect(exists("[data-rolle='o2-liste']")).toBe(false);
    await alleGeraeteOk();
    expect(query<HTMLButtonElement>(WEITER).disabled).toBe(false);
    await click(WEITER);
    expect(exists("[data-rolle='o2-liste']")).toBe(true);
  });

  it("es gibt keinen Sammelknopf „Alle in Ordnung“ mehr — jedes Geraet einzeln (IDA-411)", async () => {
    await geraeteFlow();
    expect(exists("[data-rolle='geraete-alle-ok']")).toBe(false);
    expect(document.body.textContent).not.toContain("Alle in Ordnung");
    expect(document.body.textContent).not.toContain("Übrige in Ordnung");
    await tippe(0, "Defekt");
    expect(document.body.textContent).not.toContain("Übrige in Ordnung");
    expect(zustandVon(1)).toEqual([]);
  });

  describe("Selbsttest (IDA-411)", () => {
    const C3: CheckGeraet = { ...GERAET, id: "g-c3", name: "corpuls C3", selbsttest: true };
    const mitC3 = async () => {
      await mount(
        <CheckFlow
          kontoZugang={false} {...VOLL}
          fahrzeug={FZ}
          soll={[]}
          geraete={[C3]}
          flaschen={[]}
          verfall={{}}
          warn={WARN}
          andereEinheitErreichbar
          letzterCheckText={null}
        />,
      );
    };

    it("ein Geraet ohne Frage zeigt keinen Selbsttest", async () => {
      await geraeteFlow();
      expect(exists("[data-rolle='geraet-selbsttest']")).toBe(false);
    });

    it("mit Frage sperrt ein offener Selbsttest den Abschluss, auch bei „In Ordnung“", async () => {
      await mitC3();
      await tippe(0, "In Ordnung");
      expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
      expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 von 1 offen");
      await click("[data-rolle='geraet-selbsttest-ok']");
      expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
      await click(ABSCHLIESSEN);
      expect(abschluss.mock.calls[0][0].geraete).toStrictEqual([
        { geraetId: "g-c3", vorhanden: true, zustand: "In Ordnung", selbsttest: true },
      ]);
    });

    it("nicht bestanden wird gesendet", async () => {
      await mitC3();
      await tippe(0, "In Ordnung");
      await click("[data-rolle='geraet-selbsttest-nicht-ok']");
      await click(ABSCHLIESSEN);
      expect(abschluss.mock.calls[0][0].geraete).toStrictEqual([
        { geraetId: "g-c3", vorhanden: true, zustand: "In Ordnung", selbsttest: false },
      ]);
    });

    it("ein fehlendes Geraet braucht keinen Selbsttest und sendet keinen", async () => {
      await mitC3();
      await click("[data-rolle='geraet-selbsttest-ok']");
      await tippe(0, "fehlt");
      expect(exists("[data-rolle='geraet-selbsttest']")).toBe(false);
      expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
      await click(ABSCHLIESSEN);
      expect(abschluss.mock.calls[0][0].geraete).toStrictEqual([
        { geraetId: "g-c3", vorhanden: false },
      ]);
    });
  });

  it("der Riegel steht in `abschliessen` SELBST, nicht nur am Knopf (IDA-377)", async () => {
    /*
     * Wie `zurNachfuellung` (DRK-304): ein wiederhergestellter Entwurf kann auf
     * einem spaeteren Schritt stehen als dem, der noch offen ist. Nachgestellt
     * ueber das Neuladen (IDA-358) mit einem inzwischen ZWEITEN Geraet — der
     * Entwurf steht auf „Sauerstoff", das neue Geraet ist unbeantwortet, und
     * dort sperrt nur der Druck den Knopf.
     */
    const mitGeraeten = (geraete: CheckGeraet[]) => (
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={geraete}
        flaschen={[FLASCHE]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />
    );
    await mount(mitGeraeten([GERAET]));
    await alleGeraeteOk();
    await click(WEITER);
    await druckAblesen(180);
    await unmount();

    await mount(mitGeraeten(ZWEI_GERAETE));
    expect(exists("[data-rolle='o2-liste']")).toBe(true);
    await click(ABSCHLIESSEN);
    expect(abschluss).not.toHaveBeenCalled();
    // Der Tipp fuehrt dorthin, wo noch etwas offen ist.
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 von 2 offen");
  });
});

describe("CheckFlow — der Sauerstoffschritt (§5.12, Uebergabe Teil 3 Punkt 4)", () => {
  const O2 = (over: Partial<CheckFlasche>): CheckFlasche => ({ ...FLASCHE, ...over });
  /**
   * Der Ampelkreis der ersten Flaschenzeile. Er traegt keine `data-rolle` — der
   * Klassen-Teilstring ist der stabile Zugriff, weil ein CSS-Modul unter Vitest
   * ein Proxy ist, der `_pruefKreis_ef45c4`-artige Namen liefert
   * (`HelferChip.tsx:22-28`). `pruefKreisOk` ist KEIN Teilstring von
   * `pruefKreis` oder `pruefKreisFehl`, die Abgleiche unten sind also trennscharf.
   */
  const kreis = () => queryAll("[data-rolle='o2-liste'] [class*='pruefKreis']")[0]!;

  it("OHNE Nennfuelldruck ist der Fuellstand NICHT BEWERTBAR, nicht „niedrig\"", async () => {
    // ⚠️ Befund 30: ohne diesen Test bliebe ein nacktes `o2Status(...)` gruen —
    // 0 bar Nennfuelldruck ergaeben 0 %, Ampel rot, und die Helferin liefe los,
    // um eine VOLLE Flasche zu tauschen.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[O2({ nennfuelldruckBar: 0 })]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    // IDA-377: erst abgelesen gibt es etwas zu bewerten. Und ohne Nennfuelldruck
    // gibt es keine Obergrenze — auch ein hoher Wert sperrt nicht.
    await druckAblesen(250);
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
    const t = query("[data-rolle='o2-liste']").textContent ?? "";
    expect(t).toContain("Nennfülldruck nicht hinterlegt");
    expect(t).toContain("nicht bewertbar");
    expect(t).not.toContain("niedrig");
    expect(t).not.toContain("%");

    // ⚠️ UND DER PRUEFKREIS DARF DABEI NICHT GRUEN SEIN (Review-Befund 3).
    // `.pruefKreisOk` ist eine GEFUELLTE GRUENE Flaeche
    // (`helfer.module.css:275`, `background: var(--lb-ampel-ok-text)`). Ein
    // zweiwertiges `st?.niedrig ? Fehl : Ok` faellt im Null-Fall darauf zurueck,
    // und die Zeile saegte gleichzeitig „geprueft und in Ordnung" (Farbe) und
    // „nicht bewertbar" (Text). `HelferChip.tsx:29-31`: „⚠️ `grau` IST KEIN
    // AMPELWERT … und darf NIE als gruen dargestellt werden." Der Kreis ist der
    // einzige Marker, der beim Scrollen OHNE Lesen wirkt — die Zusicherungen
    // oben pruefen nur `textContent` und sehen die Klasse nicht.
    expect(kreis().className).not.toMatch(/pruefKreisOk/);
    expect(kreis().className).not.toMatch(/pruefKreisFehl/);
    // Der nackte `.pruefKreis` bleibt — er ist die neutrale dritte Stufe
    // (`background: var(--lb-karte)`, grauer Rand), nicht das Weglassen.
    expect(kreis().className).toMatch(/pruefKreis/);
  });

  it("MIT Nennfuelldruck steht der Prozentwert da", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[O2({ nennfuelldruckBar: 200 })]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await druckAblesen(200); // IDA-377: abgelesen, nicht vorbelegt
    const t = query("[data-rolle='o2-liste']").textContent ?? "";
    expect(t).toContain("100%");
    expect(t).not.toContain("nicht bewertbar");

    // Die GEGENSEITE zu Befund 3, und ohne sie traegt der Fix nicht: ein
    // ersatzlos gestrichenes `s.pruefKreisOk` liesse die Nicht-bewertbar-Zusage
    // oben gruen. Erst beide Seiten nageln die Dreiwertigkeit fest — eine
    // beurteilte, volle Flasche IST gruen.
    expect(kreis().className).toMatch(/pruefKreisOk/);
  });

  it("`letzterDruck` wird angezeigt — und der Null-Fall als „noch nicht gemessen\"", async () => {
    // Uebergabe Teil 3, Punkt 4: `druckBar` ist seit Teil 3 nullbar, weil eine
    // FEHLENDE Messung vorher als „0 bar" gelesen wurde → Ampel rot →
    // Fehlalarm. „Nennfuelldruck nicht hinterlegt" ist eine ANDERE Aussage
    // (kein Sollwert vs. keine Messung) und ersetzt sie nicht.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[
          O2({ id: "o-1", name: "O2 klein", nennfuelldruckBar: 200, letzterDruck: 190 }),
          O2({ id: "o-2", name: "O2 groß", nennfuelldruckBar: 300, letzterDruck: null }),
        ]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const t = query("[data-rolle='o2-liste']").textContent ?? "";
    expect(t).toContain("zuletzt gemessen: 190 bar");
    expect(t).toContain("noch nicht gemessen");
  });

  it("der Druck startet LEER — der letzte Messwert ist nur ein Hinweis (IDA-377)", async () => {
    // Bis IDA-377 stand hier der Nennfuelldruck („voll annehmen, Abgelesenes
    // runterstellen", lagerbuch/src/app/helfer/check/CheckFlow.tsx:136-137) — gruen, 100 %, direkt neben „zuletzt gemessen:
    // 40 bar", und ein Tipp auf „Abschliessen" buchte eine volle Flasche, die
    // niemand abgelesen hatte. Der letzte Messwert (190) wird weiterhin nur
    // ANGEZEIGT: sonst schriebe ein Check den vorigen Wert fort.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[O2({ nennfuelldruckBar: 200, letzterDruck: 190 })]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const feld = query<HTMLInputElement>("input[aria-label='Druck O2 klein']");
    expect(feld.value).toBe("");
    expect(feld.placeholder).toBe("–");
    const t = query("[data-rolle='o2-liste']").textContent ?? "";
    expect(t).toContain("nicht abgelesen");
    expect(t).toContain("zuletzt gemessen: 190 bar");
    expect(t).not.toContain("%");
    // Unabgelesen ist weder gruen noch rot.
    expect(kreis().className).not.toMatch(/pruefKreisOk/);
    expect(kreis().className).not.toMatch(/pruefKreisFehl/);
  });

  it("ein fehlender Druck sperrt „Abschließen“ (IDA-377)", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[
          O2({ id: "o-1", name: "O2 klein" }),
          O2({ id: "o-2", name: "O2 groß" }),
        ]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 2 von 2 abzulesen");
    await fill("input[aria-label='Druck O2 klein']", "150");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 von 2 abzulesen");
    await click(ABSCHLIESSEN);
    expect(abschluss).not.toHaveBeenCalled();
    await fill("input[aria-label='Druck O2 groß']", "180");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].flaschen).toStrictEqual([
      { flascheId: "o-1", druckBar: 150 },
      { flascheId: "o-2", druckBar: 180 },
    ]);
    // Ein „Weiter" hat der Sauerstoffschritt seit IDA-442 nicht mehr: er ist immer
    // der letzte — die Plomben des Vollchecks werden im Fach gesetzt.
  });

  it("ein Druck ueber 110 % des Nennfuelldrucks sperrt und sagt es (IDA-377)", async () => {
    // 950 statt 195 — ein Tippfehler, der sonst als „voll" gebucht wuerde.
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[]}
        flaschen={[O2({ nennfuelldruckBar: 200 })]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await druckAblesen(950);
    const t = query("[data-rolle='o2-liste']").textContent ?? "";
    expect(t).toContain("über 220 bar – bitte prüfen");
    expect(t).not.toContain("%");
    expect(kreis().className).toMatch(/pruefKreisFehl/);
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("1 Druck zu hoch");
    await click(ABSCHLIESSEN);
    expect(abschluss).not.toHaveBeenCalled();

    // Die Grenze selbst ist erlaubt: 220 bar = 110 %.
    await druckAblesen(220);
    expect(query("[data-rolle='o2-liste']").textContent).not.toContain("bitte prüfen");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
  });
});

describe("CheckFlow — der Abschluss und seine Rueckmeldung (§7.9.4)", () => {
  it("sendet die Nutzlast und zeigt die Kennzahlen", async () => {
    // ⚠️ Befund 28: der Plan montiert hier mit `soll={[]}` und erwartet den
    // Chip „3 aus Handlager geholt" — den derselbe Task hinter `hatArtikel`
    // unterdrueckt. Die Fixture bekommt deshalb eine Position; der Commit liegt
    // damit im Geraeteschritt und wird ueber zwei „Weiter" erreicht.
    abschluss.mockResolvedValue({
      ok: true,
      wert: {
        checkId: "c1",
        nachgefuellt: 3,
        nachfuellBestaetigt: 3,
        offen: 2,
        geraeteAuffaellig: 1,
        geraeteGemeldet: 0,
        flaschenAuffaellig: 1,
        flaschenNichtBewertbar: 0,
        verfallAuffaellig: 2,
      },
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await allesZaehlen();
    await click(WEITER);
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    const t = query("[data-rolle='check-ergebnis']").textContent ?? "";
    expect(t).toContain("3 aufgefüllt");
    expect(t).toContain("2 fehlen noch");
    expect(t).toContain("1 Gerät auffällig");
    expect(t).toContain("1 Flasche wechseln");
    expect(t).toContain("2 laufen bald ab");
    // Gegenprobe zum Satz unten: gebucht === bestaetigt sagt NICHTS.
    expect(t).not.toContain("konnten nur");
  });

  /**
   * DRK-194 (c) — DIE FUSSNOTE HATTE EINEN ORT UND KEINEN TEST.
   *
   * ⛔ GETESTET WAR NUR DER CHIP DANEBEN („2 fehlt weiterhin"), und der ist die
   * ZAHL. Die Fussnote ist die HANDLUNGSANWEISUNG — sie sagt, woran es lag (das
   * Handlager hatte nicht genug) und was jetzt zu tun ist (der Verwaltung
   * melden). Faellt sie weg, bleibt eine Zahl ohne Adressat stehen: die Person
   * am Fahrzeug sieht, dass etwas fehlt, und erfaehrt nicht, dass sie es
   * weitergeben muss.
   *
   * ⚠️ NICHT MIT DER NACHBARFUSSNOTE ZU VERWECHSELN („konnten nur … gebucht
   * werden. Das Handlager war zwischenzeitlich leer"): die haengt an
   * `nachfuellBestaetigt > nachgefuellt` und meint einen anderen Vorgang —
   * bestaetigt, aber nicht buchbar. Diese hier haengt an `offen > 0` und meint
   * „fehlt weiterhin". Der Fall unten haelt beide auseinander.
   */
  it("nennt bei offenen Teilen den Grund UND den Adressaten, nicht nur die Zahl", async () => {
    abschluss.mockResolvedValue({
      ok: true,
      wert: {
        checkId: "c1",
        // ⛔ `nachgefuellt === nachfuellBestaetigt`: so bleibt die NACHBARfussnote
        // stumm und der Fall misst die hiesige allein.
        nachgefuellt: 1,
        nachfuellBestaetigt: 1,
        offen: 2,
        geraeteAuffaellig: 0,
        geraeteGemeldet: 0,
        flaschenAuffaellig: 0,
        flaschenNichtBewertbar: 0,
        verfallAuffaellig: 0,
      },
    });
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        // IDA-377: das Handlager ist LEER — nur dann ist es der Grund.
        soll={[POS({ handlagerBestand: 0 })]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await allesZaehlen();
    await click(WEITER);
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);

    const t = query("[data-rolle='check-ergebnis']").textContent ?? "";
    expect(t).toContain("Das Handlager hatte nicht genug.");
    expect(t).toContain("Sag der Verwaltung Bescheid.");
    expect(query("[data-rolle='offen-grund']").textContent).toBe(
      "Im Fahrzeug fehlen noch 2 Teile. Das Handlager hatte nicht genug. Sag der Verwaltung Bescheid.",
    );
    // Die Nachbarfussnote gehoert einem anderen Vorgang und darf hier nicht stehen.
    expect(t).not.toContain("inzwischen leer");
  });

  /*
   * IDA-377 — DER GRUND STIMMT. Bis hier hiess es immer „Das Handlager hatte
   * nicht genug", auch wenn bewusst nichts geholt wurde und das Handlager voll
   * war — eine Meldung, der die Verwaltung vergeblich nachgeht.
   */
  const offenGrund = async (pos: CheckPos, holen: "nichts" | "alles", offen: number) => {
    abschluss.mockResolvedValue({ ok: true, wert: { ...WERT_NULL, offen } });
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[pos]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await allesZaehlen({ auffuellen: holen === "alles" });
    await click(ABSCHLIESSEN);
    return query("[data-rolle='offen-grund']").textContent ?? "";
  };

  it("nichts geholt bei vollem Handlager heisst „nicht nachgefüllt“, nicht „Handlager“ (IDA-377)", async () => {
    const t = await offenGrund(POS({ soll: 5, handlagerBestand: 20 }), "nichts", 5);
    expect(t).toBe("Im Fahrzeug fehlen noch 5 Teile. Es wurde nicht aufgefüllt.");
    expect(t).not.toContain("Handlager");
  });

  it("nennt beide Gruende getrennt, wenn beide zutreffen (IDA-377)", async () => {
    // Luecke 5, Handlager 2, nichts geholt: 2 haetten gehen koennen, 3 nicht.
    const t = await offenGrund(POS({ soll: 5, handlagerBestand: 2 }), "nichts", 5);
    expect(t).toBe(
      "Im Fahrzeug fehlen noch 5 Teile: 2 nicht aufgefüllt, 3 nicht im Handlager.",
    );
  });

  it("alles geholt, was das Handlager hatte: nur der Handlager-Grund (IDA-377)", async () => {
    const t = await offenGrund(POS({ soll: 5, handlagerBestand: 2 }), "alles", 3);
    expect(t).toBe(
      "Im Fahrzeug fehlen noch 3 Teile. Das Handlager hatte nicht genug. Sag der Verwaltung Bescheid.",
    );
  });

  /*
   * IDA-377 — DER CHECK MELDET SELBST. Ein fehlendes oder defektes Geraet legt
   * serverseitig einen Mangel an; die Fussnote sagt dann, WAS gemeldet wurde,
   * statt die Helferin zur Verwaltung zu schicken.
   */
  const geraeteMelden = async (geraeteGemeldet: number) => {
    abschluss.mockResolvedValue({
      ok: true, wert: { ...WERT_NULL, geraeteAuffaellig: 2, geraeteGemeldet },
    });
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[
          GERAET,
          { id: "g-2", typ: "medizin", name: "AED" },
          { id: "g-3", typ: "medizin", name: "Trage" },
        ]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const zeilen = queryAll("[data-rolle='geraet']");
    const tippe = (i: number, text: string) => clickElement(
      [...zeilen[i]!.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text)!,
    );
    await tippe(0, "Defekt");
    await tippe(1, "fehlt");
    // Gebrauchsspuren sind kein Mangel und stehen nicht in der Meldung.
    await tippe(2, "Gebrauchsspuren");
    await click(ABSCHLIESSEN);
    return query("[data-rolle='geraete-gemeldet']").textContent ?? "";
  };

  it("nennt, was an die Verwaltung GEMELDET wurde — Geraet und Befund (IDA-377)", async () => {
    expect(await geraeteMelden(2)).toBe("An die Verwaltung gemeldet: Absaugpumpe (defekt), AED (fehlt).");
  });

  it("hat der Server nicht alles gemeldet, bleibt es beim Auftrag an die Helferin (IDA-377)", async () => {
    // Gegenprobe: ein Server, der nichts anlegt (vor IDA-377: 0), darf keine
    // Meldung behaupten, die es nicht gibt.
    expect(await geraeteMelden(0)).toBe("Fehlende oder defekte Geräte: Sag der Verwaltung Bescheid.");
  });

  it("und schweigt, wenn nichts offen bleibt", async () => {
    /*
     * ⚠️ DIE GEGENPROBE, ohne die der Fall darueber auch ueber einer Karte gruen
     * waere, die den Satz IMMER zeigt. „Das Handlager hatte nicht genug" unter
     * einem vollstaendigen Check waere eine Meldung, der jemand nachgeht — und
     * zwar vergeblich.
     */
    abschluss.mockResolvedValue({
      ok: true,
      wert: {
        checkId: "c1",
        nachgefuellt: 1,
        nachfuellBestaetigt: 1,
        offen: 0,
        geraeteAuffaellig: 0,
        geraeteGemeldet: 0,
        flaschenAuffaellig: 0,
        flaschenNichtBewertbar: 0,
        verfallAuffaellig: 0,
      },
    });
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await allesZaehlen();
    await click(WEITER);
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);

    const t = query("[data-rolle='check-ergebnis']").textContent ?? "";
    expect(t).not.toContain("Das Handlager hatte nicht genug.");
    expect(t).not.toContain("fehlen noch");
  });

  it("ohne Artikel nennt die Karte KEINE Handlager-Zahl", async () => {
    // Die Gegenseite von `hatArtikel`: ein Chip „0 aus Handlager geholt" waere
    // eine Aussage ueber Arbeit, die nie stattgefunden hat.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    const t = query("[data-rolle='check-ergebnis']").textContent ?? "";
    expect(t).not.toContain("aufgefüllt");
    expect(t).toContain("Alles in Ordnung");
  });

  it("sagt AUSDRUECKLICH, wenn weniger gebucht wurde als bestaetigt (NEU)", async () => {
    // `umlagerung` kappt still an der Verfuegbarkeit, und der Helfer hat die
    // Teile IN DER HAND. Ohne den Satz legt er sie ins Fahrzeug und das Journal
    // weiss es nicht.
    abschluss.mockResolvedValue({
      ok: true,
      wert: {
        checkId: "c1",
        nachgefuellt: 2,
        nachfuellBestaetigt: 5,
        offen: 3,
        geraeteAuffaellig: 0,
        geraeteGemeldet: 0,
        flaschenAuffaellig: 0,
        flaschenNichtBewertbar: 0,
        verfallAuffaellig: 0,
      },
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    expect(query("[data-rolle='check-ergebnis']").textContent).toContain(
      "Nur 2 von 5 Teilen gebucht, das Handlager war inzwischen leer.",
    );
  });

  it("nennt nicht bewertbare Flaschen (NEU, §5.12)", async () => {
    abschluss.mockResolvedValue({
      ok: true,
      wert: { ...WERT_NULL, flaschenNichtBewertbar: 2 },
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    const t = query("[data-rolle='check-ergebnis']").textContent ?? "";
    expect(t).toContain("2 Flaschen nicht bewertbar");
    // „nicht bewertbar" ist NICHT „alles in Ordnung".
    expect(t).not.toContain("Alles in Ordnung");
  });

  it("bietet ZWEI Links statt eines Zustandsresets (§7.9.1)", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    expect(query<HTMLAnchorElement>("[data-rolle='nochmal']").getAttribute("href")).toBe(
      "/helfer/check?fz=fz-1",
    );
    expect(query<HTMLAnchorElement>("[data-rolle='anderes']").getAttribute("href")).toBe(
      "/helfer/check",
    );
  });

  it("ohne andere Einheit bleibt nur EIN Link — „Nochmal diese Einheit\"", async () => {
    /*
     * DRK-302, die zweite Haelfte der Begrenzung; seit DRK-376 traegt sie
     * BEIDE Gruende. Ohne sie zeigte die Seite zwar nur eine Einheit, staende
     * am Abschluss aber ein Knopf in die volle Liste — der Einstieg waere genau
     * eine Bedienung von seiner Begrenzung entfernt, und zwar an der Stelle, an
     * der die Helferin ohnehin hinsieht.
     *
     * ⚠️ HIER WIRD VERSTECKT UND NICHT GETAUSCHT, anders als im Leerzustand:
     * „Nochmal diese Einheit" BLEIBT und ist der Ausgang, den dieser Schirm in
     * jeder Lage behaelt — es ist der Weg, mit dem sie nach einer Buchung
     * frische Bestaende sieht, und ein Zustandsreset ueber sieben Setter ist es
     * ausdruecklich nicht (§7.9.1).
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar={false}
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    expect(query<HTMLAnchorElement>("[data-rolle='nochmal']").getAttribute("href")).toBe(
      "/helfer/check?fz=fz-1",
    );
    expect(exists("[data-rolle='anderes']")).toBe(false);
  });

  it("kodiert die Fahrzeug-ID im „Nochmal\"-Link (Befund 31)", async () => {
    // T80 baut dieselbe URL mit `encodeURIComponent` und begruendet das damit,
    // dass ein importierter Alt-Bestand andere IDs tragen kann; ein rohes
    // `?fz=a b` erzeugt eine kaputte URL. Beide Tasks laufen in derselben
    // Welle und erzeugen dieselbe URL-Form.
    await mount(
      <CheckFlow
      kontoZugang={false} {...VOLL}
          fahrzeug={{ id: "fz 1/a", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" }}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    // Literal ausgeschrieben, NICHT aus `encodeURIComponent` gebaut: eine
    // Zusicherung gegen die eigene Rechnung kann konstruktiv nie fehlschlagen.
    expect(query<HTMLAnchorElement>("[data-rolle='nochmal']").getAttribute("href")).toBe(
      "/helfer/check?fz=fz%201%2Fa",
    );
  });
});

/**
 * Der volle Drei-Schritte-Durchlauf (IDA-442), der ALLE SECHS Client-Zustaende von ihrer
 * Vorbelegung wegbewegt (Befund 34). Beide Fehlerwege benutzen ihn — der
 * `sitzung`-Weg prueft den FRUEHEN RETURN aus `!r.ok`, der Netz-Weg den
 * `catch`. Ohne beide traege nur einer der zwei Zweige die Zusage.
 */
const VOLLES_FAHRZEUG = (
  <CheckFlow
    kontoZugang={false} {...VOLL}
    fahrzeug={FZ}
    soll={[POS({ soll: 5 })]}
    geraete={[GERAET]}
    flaschen={[FLASCHE]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />
);

/**
 * Dasselbe Fahrzeug, aber ANGEMELDET statt mit Kärtchen (DRK-305).
 * Einziger Unterschied ist `kontoZugang` — alles andere bleibt gleich, damit
 * die Gegenprobe unten wirklich nur die Herkunft misst.
 */
const VOLLES_FAHRZEUG_KONTO = (
  <CheckFlow
    kontoZugang {...VOLL}
    fahrzeug={FZ}
    soll={[POS({ soll: 5 })]}
    geraete={[GERAET]}
    flaschen={[FLASCHE]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />
);

async function alleSechsSetzen(flaeche = VOLLES_FAHRZEUG): Promise<void> {
  await mount(flaeche);
  for (let i = 0; i < 3; i++) await plus(0); // 1 `ist` = 3
  await verfallAufklappen();
  await fill("[data-rolle='zaehlliste'] input[type='month']", "2027-03"); // 2 `verfallState`
  await click(FACH_GEZAEHLT);
  await auffuellen(); // 3 `nachfuell` = 2 (IDA-377: per Eintrag)
  await click(FACH_FERTIG); // IDA-442: `fachStand` und `aufgedeckt` reisen mit
  await click(WEITER);
  await click("[data-rolle='geraet-fehlt']"); // 4 `geraeteState`
  await click(WEITER);
  await druckAblesen(199); // 5 `druck` = 199 (IDA-377: abgelesen statt vom Nennfuelldruck herunter)
  // 6 `phase` steht auf „sauerstoff".
}

async function pruefeAlleSechs(neuGeladen = false): Promise<void> {
  // 6 — die Phase: der Sauerstoffschritt steht noch, es wurde nicht auf
  // „zaehlen" zurueckgesprungen.
  expect(exists("[data-rolle='o2-liste']")).toBe(true);
  // 5 — der abgelesene Druck.
  expect(query<HTMLInputElement>("input[aria-label='Druck O2 klein']").value).toBe("199");
  await click(ZURUECK);
  // 4 — das als fehlend markierte Geraet.
  expect(query("[data-rolle='geraet-fehlt']").getAttribute("aria-pressed")).toBe("true");
  await click(ZURUECK);
  // IDA-442: das Fach ist fertig geblieben — aufgeklappt wird es von Hand.
  expect(query("[data-rolle='fach'][data-fach='Fach 1']").getAttribute("data-stand")).toBe("fertig");
  await fachOeffnen("Fach 1");
  // 3 — die aufgefuellte Menge.
  expect(geholt()).toEqual(["2"]);
  // 1 — die gezaehlte Menge.
  expect(zahlfelder()[0].value).toBe("3");
  // 2 — der gemeldete Verfall, im Feld UND im Chip. Das Feld steht noch offen:
  // das Aufklappen ist Anzeige im selben Baum und ueberlebt den Schrittwechsel.
  // Ein Neuladen (IDA-358) ueberlebt es nicht — Anzeige liegt nicht im Entwurf.
  if (neuGeladen) await verfallAufklappen();
  expect(
    query<HTMLInputElement>("[data-rolle='zaehlliste'] input[type='month']").value,
  ).toBe("2027-03");
  // Seit IDA-219 traegt die gezaehlte Zeile nur noch den Verfallschip.
  const chips = queryAll("[data-rolle='zaehlliste'] [data-rolle='helfer-chip']").map(
    (e) => e.textContent ?? "",
  );
  expect(chips.some((t) => t.includes("03/27"))).toBe(true);
}

describe("CheckFlow — die Inline-Erneuerung (§7.4.4)", () => {
  it("`grund:\"sitzung\"` zeigt das Feld UND haelt ALLE SECHS Zustaende", async () => {
    abschluss.mockResolvedValue({
      ok: false,
      grund: "sitzung",
      text: "Dein Zugang ist abgelaufen. Scanne das Kärtchen erneut — deine Eingaben bleiben stehen.",
    });
    await alleSechsSetzen();
    await click(ABSCHLIESSEN);
    expect(exists("[data-rolle='erneuern']")).toBe(true);
    await pruefeAlleSechs();
  });

  it("DRK-305 — ANGEMELDET zeigt das Code-Feld NICHT, sondern den Weg zur Anmeldung", async () => {
    /*
     * ⚠️ DER TEUERSTE SACKGASSEN-FALL DES MODULS, und der Server sieht ihn
     * nicht: fällt der Konto-Zugang mitten im Check aus, gibt er den
     * Kärtchen-Grund `sitzung` zurück — er kann die Herkunft nicht
     * unterscheiden. Das Code-Feld verlangte dann ein Kärtchen, das diese
     * Person nie hatte, und der einzige Ausweg wäre, die Seite zu verlassen:
     * der GESAMTE Zählstand liegt in sechs `useState`. Gefunden von der
     * Codex-Review zu PR #164.
     *
     * Deshalb steht hier `pruefeAlleSechs()` wie im Kärtchen-Fall darueber —
     * die Zusage ist dieselbe: nichts geht verloren.
     */
    abschluss.mockResolvedValue({
      ok: false,
      grund: "sitzung",
      text: "Dein Zugang ist abgelaufen. Scanne das Kärtchen erneut — deine Eingaben bleiben stehen.",
    });
    await alleSechsSetzen(VOLLES_FAHRZEUG_KONTO);
    await click(ABSCHLIESSEN);

    expect(exists("[data-rolle='erneuern']")).toBe(false);
    const weg = query<HTMLAnchorElement>("[data-rolle='check-anmelden']");
    expect(weg.getAttribute("href")).toBe("/verwaltung");
    // NEUER TAB — daran hängt, dass der Zählstand überlebt.
    expect(weg.getAttribute("target")).toBe("_blank");
    expect(weg.getAttribute("rel")).toBe("noreferrer");
    // Und der Satz nennt kein Kärtchen mehr.
    expect(query("[data-rolle='check-fehler']").textContent).not.toContain("Kärtchen");
    await pruefeAlleSechs();
  });

  it("DRK-305 — mit Kärtchen gibt es den Anmelde-Weg NICHT", async () => {
    // Gegenprobe zur Zeile darueber: ohne sie wäre der Test auch dann grün,
    // wenn der Link in BEIDEN Herkünften erschiene.
    abschluss.mockResolvedValue({
      ok: false,
      grund: "sitzung",
      text: "Dein Zugang ist abgelaufen. Scanne das Kärtchen erneut — deine Eingaben bleiben stehen.",
    });
    await alleSechsSetzen();
    await click(ABSCHLIESSEN);
    expect(exists("[data-rolle='check-anmelden']")).toBe(false);
    expect(exists("[data-rolle='erneuern']")).toBe(true);
  });

  it("`grund:\"gesperrt\"` zeigt das Feld NICHT", async () => {
    // Ein erneutes Einloesen desselben Codes scheitert genauso, und ein Feld
    // anzubieten, das nicht helfen kann, ist schlimmer als keins.
    abschluss.mockResolvedValue({
      ok: false,
      grund: "gesperrt",
      text: "Dieses Kärtchen wurde gesperrt. Die Buchung wurde nicht gespeichert.",
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    expect(exists("[data-rolle='erneuern']")).toBe(false);
    expect(query("[data-rolle='check-fehler']").textContent).toContain("gesperrt");
  });

  it("`grund:\"eingabe\"` zeigt den Text, aber KEIN Erneuerungsfeld (B4)", async () => {
    // Betreiberentscheidung B4 vom 06.08.2026: der fuenfte Grund. Eine
    // unvollstaendige Nutzlast wird nicht dadurch vollstaendig, dass jemand die
    // Sitzung erneuert — `darfErneuern("eingabe")` ist false. Dieser Test ist
    // der einzige, der ein naives `grund !== "gesperrt" && grund !== "netz"`
    // von `darfErneuern` unterscheidet.
    abschluss.mockResolvedValue({
      ok: false,
      grund: "eingabe",
      text: "Die Angaben waren unvollständig. Bitte die Seite neu laden und erneut zählen.",
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    expect(query("[data-rolle='check-fehler']").textContent).toContain("unvollständig");
    expect(exists("[data-rolle='erneuern']")).toBe(false);
  });

  it("nach erfolgreicher Erneuerung verschwindet das Feld und der Knopf steht wieder", async () => {
    abschluss.mockResolvedValue({ ok: false, grund: "sitzung", text: "abgelaufen" });
    erneuere.mockResolvedValue({ ok: true, wert: null });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    await fill("[data-rolle='erneuern-code']", "482-137");
    await click("[data-rolle='erneuern-weiter']");
    expect(erneuere).toHaveBeenCalledWith("482-137");
    expect(exists("[data-rolle='erneuern']")).toBe(false);
    expect(exists(ABSCHLIESSEN)).toBe(true);
  });

  it("eine gescheiterte Erneuerung zeigt ihren Text und LAESST das Feld stehen", async () => {
    abschluss.mockResolvedValue({ ok: false, grund: "sitzung", text: "abgelaufen" });
    erneuere.mockResolvedValue({
      ok: false,
      grund: "gesperrt",
      text: "Dieser Code ist unbekannt oder wurde gesperrt. Wende dich an die Leitung.",
    });
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    await fill("[data-rolle='erneuern-code']", "000-000");
    await click("[data-rolle='erneuern-weiter']");
    expect(exists("[data-rolle='erneuern']")).toBe(true);
    expect(query("[data-rolle='erneuern-fehler']").textContent).toContain("unbekannt");
  });

  it("eine geworfene Erneuerung zeigt den Netztext, NICHT `e.message`", async () => {
    abschluss.mockResolvedValue({ ok: false, grund: "sitzung", text: "abgelaufen" });
    erneuere.mockRejectedValue(new Error("fetch failed"));
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    await fill("[data-rolle='erneuern-code']", "482-137");
    await click("[data-rolle='erneuern-weiter']");
    const t = query("[data-rolle='erneuern-fehler']").textContent ?? "";
    expect(t).toContain("Keine Verbindung");
    expect(t).not.toContain("fetch failed");
  });
});

describe("CheckFlow — Netz (Falle 62, Falle 66)", () => {
  it("ein geworfener Fehler zeigt den deutschen Netztext, NICHT `e.message`", async () => {
    // `CheckFlow.tsx:158-159` faengt zwar, zeigt aber `e.message` — in
    // Produktion der englische Server-Components-Satz mit `digest`.
    abschluss.mockRejectedValue(new Error("fetch failed"));
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await alleGeraeteOk(); // IDA-377
    await click(ABSCHLIESSEN);
    const t = query("[data-rolle='check-fehler']").textContent ?? "";
    // IDA-358: die Statuszeile aus `core/entwurf` — die Sendung liegt auf dem
    // Geraet und wird von selbst erneut versucht.
    expect(t).toMatch(/^Nicht gesendet\. Neuer Versuch in \d+ s\.$/);
    expect(t).not.toContain("fetch failed");
    // `"netz"` erlaubt keine Erneuerung — die Sitzung ist ja in Ordnung.
    expect(exists("[data-rolle='erneuern']")).toBe(false);
  });

  it("ALLE SECHS Client-Zustaende bleiben stehen", async () => {
    // Die tragende Zusage von §7.4.4 und §7.10.3: eine abgebrochene Verbindung
    // darf eine halbe Stunde Zaehlarbeit nicht loeschen. ⚠️ Befund 34: der Plan
    // sichert hier genau EINEN der sechs zu.
    abschluss.mockRejectedValue(new Error("offline"));
    await alleSechsSetzen();
    await click(ABSCHLIESSEN);
    expect(query("[data-rolle='check-fehler']").textContent).toContain("Nicht gesendet");
    await pruefeAlleSechs();
  });

  /*
   * IDA-358 — DER VORFALL VOM 04.11.2026: Abschluss waehrend eines Rollouts
   * gescheitert, Seite neu geladen, Check weg. „Neu geladen" ist hier Abbau und
   * Neuaufbau; der Speicher (`localStorage`) ist derselbe wie im Browser.
   */
  it("IDA-358: alle sechs Zustaende ueberstehen ein Neuladen, die Sendung geht von selbst raus", async () => {
    abschluss.mockRejectedValue(new Error("offline"));
    await alleSechsSetzen();
    await click(ABSCHLIESSEN);
    const ersteId = (abschluss.mock.calls[0][0] as { sendungId: string }).sendungId;
    await unmount();

    abschluss.mockReset();
    abschluss.mockResolvedValue({ ok: true, wert: WERT_NULL });
    await mount(VOLLES_FAHRZEUG);
    expect(abschluss).toHaveBeenCalledTimes(1);
    expect((abschluss.mock.calls[0][0] as { sendungId: string }).sendungId).toBe(ersteId);
    expect(exists("[data-rolle='check-ergebnis']")).toBe(true);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("iuk-entwurf:"))).toEqual([]);
  });

  it("IDA-358: ein Neuladen mitten im Zaehlen stellt den Stand wieder her", async () => {
    await alleSechsSetzen();
    await unmount();
    await mount(VOLLES_FAHRZEUG);
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toBe("Eingaben wiederhergestellt.");
    await pruefeAlleSechs(true);
    expect(abschluss).not.toHaveBeenCalled();
  });

  it("IDA-358: eine Ablehnung des Servers behaelt den Entwurf, ohne ihn zu wiederholen", async () => {
    abschluss.mockResolvedValue({ ok: false, grund: "eingabe", text: "Abgelehnt." });
    await alleSechsSetzen();
    await click(ABSCHLIESSEN);
    expect(query("[data-rolle='check-fehler']").textContent).toBe("Abgelehnt.");
    await unmount();
    await mount(VOLLES_FAHRZEUG);
    expect(abschluss).toHaveBeenCalledTimes(1);
    await pruefeAlleSechs(true);
  });
});

describe("CheckFlow — Bauform", () => {
  it("kennt genau EIN Fahrzeug — keine Woerterbuecher, keine `preselect`-Prop", () => {
    // §7.9.1: heute wandert die Soll-Bestueckung der GESAMTEN Organisation in
    // den RSC-Payload — auf ein privates Telefon, in einer Sitzung ohne Konto.
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).not.toMatch(/preselect|Record<string, Pos\[\]>|fahrzeuge:/);
    // ⚠️ MEHRZEILIG SEIT DRK-309 (`einheitenart` kam dazu) — die Zusage ist
    // unveraendert: EIN Fahrzeug, kein Woerterbuch. Der Ausdruck prueft
    // deshalb den Anfang der Prop, nicht ihre Zeilenumbrueche.
    expect(q).toMatch(/fahrzeug: \{\s+id: string/);
  });

  it("baut die Nutzlast NICHT selbst, sondern ueber `checkNutzlast` (Teil 3, T43)", () => {
    // Die FACHLICHKEIT haelt der Nutzlast-Test oben; dieser Scan haelt nur,
    // dass die Berechnung nicht ein zweites Mal hier entsteht.
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).toMatch(/from "\.\.\/_lib\/checkNutzlast"/);
    expect(q).toMatch(/checkNutzlast\(/);
  });

  it("benutzt KEIN `router.push` und KEIN `usePathname`", () => {
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).not.toMatch(/router\.(push|replace)|usePathname|useSearchParams/);
  });

  it("ist eine Client-Insel ohne antd und ohne `--ant-*`", () => {
    const roh = readFileSync(QUELLE, "utf8");
    const q = ohneKommentare(roh);
    expect(q).toMatch(/^"use client";/m);
    expect(q).not.toMatch(/from "antd|@ant-design\/icons|lucide-react/);
    // Eine nicht aufloesbare CSS-Variable ist gueltiges CSS und faellt still auf
    // `transparent` zurueck — deshalb auch im ROHtext keine Ausnahme.
    expect(roh).not.toContain("--ant-");
  });
});

describe("CheckFlow — die Ueberschrift ist greifbar (DRK-373)", () => {
  /*
   * WOZU DER GREIFER DA IST. Seit DRK-373 steht der Name der gebundenen
   * Einheit auf der Check-Strecke ZWEIMAL: in dieser Ueberschrift und im
   * Hinweis „dein Scan gilt hier nicht" (`_ui/ScanHinweis.tsx`), den die Seite
   * darueber rendert. Ein e2e-Greifer ueber den blossen Text traf damit zwei
   * Elemente; die naheliegende „Reparatur" `.first()` haette den HINWEIS
   * gelesen und gruen behauptet, der Check laufe auf dieser Einheit — genau
   * die Verwechslung, gegen die DRK-373 geschrieben ist, nur im Test.
   *
   * ⚠️ DIESER BLOCK IST DIE EINZIGE STELLE, DIE DEN GREIFER UEBER ALLE PHASEN
   * HAELT. In `e2e/` steht er in drei Faellen, und die laufen je gegen EINE
   * Phase; faellt er in einer anderen weg, ist das dort nicht zu sehen. Welche
   * Phase die erste ist, haengt an der Bestueckung (`schrittFolge`) — dieselbe
   * Begruendung, aus der `letzterCheckZeile` an JEDEM Schritt steht.
   */
  const KOPF = "[data-rolle='check-einheit']";

  const lagen = [
    { was: "Zaehlschritt", soll: [POS()], geraete: [], flaschen: [] },
    { was: "Geraeteschritt als erster", soll: [], geraete: [GERAET], flaschen: [] },
    { was: "Sauerstoff als erster", soll: [], geraete: [], flaschen: [FLASCHE] },
    { was: "nichts zu pruefen", soll: [], geraete: [], flaschen: [] },
  ] as const;

  it("traegt den Greifer in JEDER Eingangslage", async () => {
    let geprueft = 0;
    for (const lage of lagen) {
      await mount(
        <CheckFlow
          kontoZugang={false} {...VOLL}
          fahrzeug={FZ}
          soll={[...lage.soll]}
          geraete={[...lage.geraete]}
          flaschen={[...lage.flaschen]}
          verfall={{}}
          warn={WARN}
          andereEinheitErreichbar={false}
          letzterCheckText={null}
        />,
      );
      expect(query(KOPF).textContent, lage.was).toContain(FZ.name);
      geprueft += 1;
      await unmount();
    }
    // Eine Schleife ohne Durchlauf fuehrt null Zusicherungen aus.
    expect(geprueft).toBe(lagen.length);
  });

  it("sitzt an ALLEN Ueberschriften der Datei, nicht nur an der ersten", () => {
    /*
     * Die Lagen oben erreichen die Eingangsschirme; die Ueberschriften der
     * SPAETEREN Phasen (Geraete, Sauerstoff, Fertig) haengen an einem
     * Zaehlstand, den dieser Block nicht durchklickt. Deshalb hier ein
     * Quelltext-Scan: JEDE `{kopfEinheit}`-Ueberschrift traegt den Greifer.
     * Ohne ihn waere „an allen fuenf" eine Behauptung im Kommentar (seit
     * IDA-442 ohne Nachfuell- und Plombenschritt).
     */
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    const alle = [...q.matchAll(/<div className=\{s\.schirmKopf\}[^>]*>\{kopfEinheit\}/g)];
    // IDA-452: die vier Schritte teilen sich EINE Ueberschrift in `schrittKopf`, dazu Leer-, Hol- und Fertig-Schirm.
    expect(alle.length, "keine `kopfEinheit`-Ueberschrift gefunden").toBeGreaterThanOrEqual(4);
    expect(alle.filter((m) => !m[0].includes('data-rolle="check-einheit"'))).toEqual([]);
  });
});

describe("CheckFlow — der letzte Check (DRK-306, AK1)", () => {
  const ZEILE = "[data-rolle='letzter-check']";

  it("nennt den Zeitpunkt des letzten Checks im Zaehlschritt", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText="14.09.2026, 08:12"
      />,
    );
    expect(query(ZEILE).textContent).toContain("14.09.2026, 08:12");
  });

  it("zeigt die Zaehlanleitung nur beim ersten Check der Einheit (IDA-452)", async () => {
    const mit = (letzterCheckText: string | null) => (
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={letzterCheckText}
      />
    );
    await mount(mit(null));
    expect(query("[data-rolle='zaehl-anleitung']").textContent).toContain("Zähl Fach für Fach");
    await unmount();
    await mount(mit("14.09.2026, 08:12"));
    expect(document.querySelector("[data-rolle='zaehl-anleitung']")).toBeNull();
  });

  it("unterscheidet „noch nie geprueft\" von einem alten Zeitpunkt", async () => {
    // `null` ist eine eigene Aussage und darf nicht als leere Zeile enden: eine
    // Zeile ohne Text saehe aus wie ein Ladefehler, und ein Fahrzeug ohne
    // Historie ist der haeufigste Ersteinsatz.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const text = query(ZEILE).textContent ?? "";
    expect(text).toContain("Noch kein Check");
    expect(text).not.toContain("Letzter Check:");
  });

  it("steht AUCH auf einem Fahrzeug OHNE Soll-Artikel, das bei „Geraete\" anfaengt", async () => {
    // Welcher Schritt der erste ist, haengt an `schrittFolge`. Eine Zeile, die
    // nur im Zaehlschritt steht, waere hier ersatzlos weg — „sichtbar" waere
    // dann eine Aussage ueber die Bestueckung, nicht ueber die Oberflaeche.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[]}
        geraete={[GERAET]}
        flaschen={[FLASCHE]}
        warn={WARN}
        verfall={{}}
        andereEinheitErreichbar
        letzterCheckText="14.09.2026, 08:12"
      />,
    );
    expect(query(ZEILE).textContent).toContain("14.09.2026, 08:12");
  });

  it("verschwindet auf dem FERTIG-Schirm — dort waere er der VORLETZTE Check", async () => {
    // Nach dem Abschluss ist der letzte Check DIESER hier. Die vorgeladene Zahl
    // stimmt dann zwar noch, behauptet aber das Falsche: „zuletzt geprueft am
    // 14.09." direkt unter „Check abgeschlossen".
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText="14.09.2026, 08:12"
      />,
    );
    // ⚠️ `allesZaehlen` zuerst: seit DRK-304 sperrt eine unberuehrte Position
    // „Weiter". Ohne diesen Schritt bliebe der Test auf dem Zaehlschirm stehen
    // und pruefte die Abwesenheit der Zeile dort, wo sie stehen SOLL.
    await allesZaehlen();
    await click(ABSCHLIESSEN);
    expect(exists("[data-rolle='check-ergebnis']")).toBe(true);
    expect(exists(ZEILE)).toBe(false);
  });
});

describe("CheckFlow — das Verfallsfeld leeren (DRK-306, AK4)", () => {
  const LEEREN = "[data-rolle='verfall-leeren']";
  const FELD = "[data-rolle='zaehlliste'] input[type='month']";

  it("bietet den Knopf NUR an, wenn eine Angabe dasteht", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    expect(exists(LEEREN)).toBe(false);
    await fill(FELD, "2027-03");
    expect(exists(LEEREN)).toBe(true);
  });

  it("raeumt das Feld — und der VORBELEGTE Wert kommt NICHT zurueck", async () => {
    /*
     * ⚠️ DER TEUERSTE FEHLER DIESER AENDERUNG, und er ist still: `verfallWert`
     * loest ueber `verfallState[a] ?? verfall[a] ?? ""` auf. Ein `delete` oder
     * ein `undefined` im Zustand faellt durch die ??-Kette auf die VORBELEGUNG
     * zurueck — der alte Monat stuende sofort wieder im Feld, und weder
     * `typecheck` noch `build` saehen etwas. Ohne eine Vorbelegung im Prop
     * waere dieser Test gruen, egal welche der beiden Fassungen dasteht.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    expect(query<HTMLInputElement>(FELD).value).toBe("2026-09");
    await click(LEEREN);
    expect(query<HTMLInputElement>(FELD).value).toBe("");
    expect(exists(LEEREN)).toBe(false);
  });

  it("sendet daraufhin `null` — die Angabe wird geloescht, nicht „unangetastet\" gelassen", async () => {
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    await click(LEEREN);
    await allesZaehlen();   // DRK-304: unberuehrte Position sperrt „Weiter"
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([
      { sollPositionId: "sp-1", verfall: null },   // IDA-412: je Fach
    ]);
  });

  it("sendet NICHTS, wenn gar keine Angabe dastand", async () => {
    // Ohne Vorbelegung ist „geleert" derselbe Zustand wie „nie angefasst" — der
    // Filter in `zaehlung()` vergleicht gegen den Vorwert. Ein gesendeter
    // Eintrag loeste hier ein `loescheVerfallEintrag` auf einer Zeile aus, die
    // es nie gab.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    await fill(FELD, "2027-03");
    await click(LEEREN);
    await allesZaehlen();   // DRK-304: unberuehrte Position sperrt „Weiter"
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].verfaelle).toStrictEqual([]);
  });

  it("nimmt die Live-Vorschau „{n} laufen ab\" mit zurueck", async () => {
    // Die Zahl im Fuss rechnet aus DEMSELBEN Zustand. Bliebe sie nach dem
    // Leeren stehen, zaehlte die Oberflaeche eine Angabe, die sie gerade
    // zurueckgenommen hat.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2020-01" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    expect(query("[data-rolle='zaehl-summe']").textContent).toContain("1 laufen bald ab");
    await click(LEEREN);
    expect(query("[data-rolle='zaehl-summe']").textContent).not.toContain("laufen ab");
  });

  it("teilt den aria-Praefix des FELDES nicht — sonst greift jeder Selektor zwei Elemente", async () => {
    /*
     * Gemessen in `e2e/lagerbuch-helfer.spec.ts`: das Feld heisst
     * `Verfall <Artikel>`, und ein Knopf mit demselben Anfang liess ein
     * bestehendes `getByLabel(/^Verfall …/)` mit „strict mode violation"
     * brechen. Der Fund ist heimtueckisch, weil er nur mit VORBELEGUNG
     * auftritt — ohne sie erscheint der Knopf gar nicht, und der fremde Test
     * bleibt gruen.
     */
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS()]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    const feldLabel = query(FELD).getAttribute("aria-label") ?? "";
    const knopfLabel = query(LEEREN).getAttribute("aria-label") ?? "";
    expect(feldLabel).toBe("Verfall Kompresse");
    expect(knopfLabel.startsWith(feldLabel)).toBe(false);
    // Dasselbe gilt fuer den Aufklappknopf aus IDA-233 — er steht IMMER da,
    // nicht erst mit Vorbelegung, und braeche den Greifer damit in jedem Lauf.
    const aufLabel = query("[data-rolle='verfall-knopf']").getAttribute("aria-label") ?? "";
    expect(aufLabel.startsWith("Verfall")).toBe(false);
  });

  it("traegt ein eigenes aria-label je Artikel — der Knopf steht je Zeile", async () => {
    // Zwei Artikel, zwei Knoepfe: „entfernen" allein waere fuer eine
    // Bildschirmleserin zweimal derselbe Text an zwei verschiedenen Angaben.
    await mount(
      <CheckFlow
    kontoZugang={false} {...VOLL}
        fahrzeug={FZ}
        soll={[POS(), POS({ id: "sp-2", artikelId: "art-2", artikelName: "Mullbinde" })]}
        geraete={[]}
        flaschen={[]}
        verfall={{ "art-1": "2026-09", "art-2": "2026-10" }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await verfallAufklappen();
    const labels = queryAll(LEEREN).map((b) => b.getAttribute("aria-label"));
    expect(labels).toStrictEqual([
      "Kompresse: Verfall entfernen",
      "Mullbinde: Verfall entfernen",
    ]);
  });
});

describe("IDA-247 — zu viel an Bord", () => {
  const BOX = { name: "Entnahmebox" };
  const zaehle = async (n: number) => { for (let i = 0; i < n; i++) await plus(0); };
  const flow = (soll: CheckPos[], entnahmebox: { name: string } | null) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      entnahmebox={entnahmebox}
      fahrzeug={FZ}
      soll={soll}
      geraete={[]}
      flaschen={[]}
      verfall={{}}
      warn={WARN}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );

  it("nennt den Überschuss über „OK bis“, die Box beginnt bei 0 und sendet, was wirklich hineinkam", async () => {
    await flow([POS({ soll: 2, sollMax: 4 })], BOX);
    await zaehle(7);
    // Blind gezaehlt (IDA-219): vor „Fach gezählt" steht kein Ueberschuss da.
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("zu viel");
    await click(FACH_GEZAEHLT);

    const zeile = query("[data-rolle='aufdeck']");
    expect(query("[data-rolle='box-zuviel']").textContent).toBe("3 zu viel");
    expect(zeile.textContent).toContain("3 in die Entnahmebox legen");
    expect(query("[data-rolle='aufdeck-soll']").textContent).toBe("Soll 2, erlaubt bis 4");
    // IDA-434: Ueberbestand darf bleiben — nichts ist vorbelegt.
    await click(FACH_FERTIG);
    expect(query("[data-rolle='abschlussleiste']").textContent).not.toContain("in die Box gelegt");
    // Nur zwei der drei landen wirklich in der Kiste.
    await fachOeffnen("Fach 1");
    const mehr = query("button[aria-label='in die Box Kompresse erhöhen']");
    await clickElement(mehr);
    await clickElement(mehr);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("2 in die Box gelegt");
    await click(ABSCHLIESSEN);

    expect(abschluss.mock.calls[0]![0].positionen).toEqual([
      { sollPositionId: "sp-1", ist: 7, nachfuellMenge: 0, boxMenge: 2 },
    ]);
  });

  it("zeigt nichts, solange der Bestand innerhalb von „OK bis“ liegt", async () => {
    await flow([POS({ soll: 2, sollMax: 4 })], BOX);
    await zaehle(4);
    await click(FACH_GEZAEHLT);

    expect(exists("[data-rolle='box-zuviel']")).toBe(false);
    expect(query("[data-rolle='aufdeck']").textContent).toContain("stimmt");
  });

  it("nennt den Überschuss ohne aufnehmende Box, ohne etwas zu buchen", async () => {
    await flow([POS({ soll: 2 })], null);
    await zaehle(5);
    await click(FACH_GEZAEHLT);

    expect(query("[data-rolle='box-zuviel']").textContent).toBe("3 zu viel");
    expect(exists("button[aria-label^='in die Box']")).toBe(false);
    expect(query("[data-rolle='box-hinweis']").textContent).toContain("der Verwaltung melden");
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);

    expect(abschluss.mock.calls[0]![0].positionen).toEqual([
      { sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0, boxMenge: 0 },
    ]);
  });

  it("IDA-450: am Bund-KTW bleibt der Überschuss an Bord — keine Box, kein Hinweis an die Verwaltung", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false} {...VOLL}
        entnahmebox={null}
        lager={{ name: "Bund-Lager", ueberschussBleibtAnBord: true }}
        fahrzeug={FZ}
        soll={[POS({ soll: 2 })]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    await zaehle(5);
    await click(FACH_GEZAEHLT);

    expect(query("[data-rolle='box-zuviel']").textContent).toContain("3 zu viel");
    expect(query("[data-rolle='bleibt-an-bord']").textContent).toBe("Bleibt an Bord");
    expect(exists("button[aria-label^='in die Box']")).toBe(false);
    expect(exists("[data-rolle='box-hinweis']")).toBe(false);
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);

    expect(abschluss.mock.calls[0]![0].positionen).toEqual([
      { sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0, boxMenge: 0 },
    ]);
  });

  it("behält, was schon in der Box ist, wenn die Zählung sich ändert — gekappt am Überschuss", async () => {
    await flow([POS({ soll: 2 })], BOX);
    await zaehle(5);
    await click(FACH_GEZAEHLT);
    const mehr = () => query("button[aria-label='in die Box Kompresse erhöhen']");
    for (let i = 0; i < 3; i++) await clickElement(mehr());
    await minus(0); // 5 → 4: nur noch 2 zu viel
    expect(query("[data-rolle='box-zuviel']").textContent).toBe("2 zu viel");
    await click(FACH_FERTIG);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("2 in die Box gelegt");
  });

  it("meldet auf dem Fertig-Schirm, was in die Box gelegt wurde", async () => {
    abschluss.mockResolvedValue({ ok: true, wert: { ...WERT_NULL, inBox: 3 } });
    await flow([POS({ soll: 2 })], BOX);
    await zaehle(5);
    await click(FACH_GEZAEHLT);
    await click(FACH_FERTIG);
    await click(ABSCHLIESSEN);

    expect(query("[data-rolle='check-ergebnis']").textContent).toContain("3 in die Entnahmebox gelegt");
  });
});

/**
 * IDA-443 — RUECKFRAGE BEI AUFFAELLIG HOHER ZAHL. Wer „50" statt „5" tippt, hoert es
 * sofort am Feld, nicht erst nach „Fach gezählt". Gefragt wird nur bei grob falschen
 * Zahlen (mehr als das Doppelte der Obergrenze und mindestens 3 drueber), und der Satz
 * verraet das Soll nicht — gezaehlt wird weiter blind (IDA-219).
 */
describe("CheckFlow — Rückfrage bei auffällig hoher Zahl (IDA-443)", () => {
  const RUECKFRAGE = "[data-rolle='zaehl-rueckfrage']";
  const STIMMT_SO = "[data-rolle='zaehl-stimmt-so']";
  const zaehle = (soll: CheckPos[]) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      fahrzeug={FZ}
      geraete={[]}
      flaschen={[]}
      verfall={{}}
      warn={WARN}
      soll={soll}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );

  it("fragt sofort beim Eintippen nach, ohne das Soll zu nennen", async () => {
    await zaehle([POS({ soll: 5, einheit: "Dosen" })]);
    await fillElement(zahlfelder()[0], "50");
    const frage = query(RUECKFRAGE);
    expect(frage.textContent).toContain("50 Dosen? Das ist viel mehr als erwartet.");
    expect(frage.getAttribute("role")).toBe("status");
    expect(frage.textContent).not.toMatch(/Soll|5\b(?!0)|zu viel/);
    // Korrigiert: die Frage ist weg.
    await fillElement(zahlfelder()[0], "5");
    expect(exists(RUECKFRAGE)).toBe(false);
  });

  it("schweigt bei gewoehnlichem Ueberbestand — nur grob falsche Zahlen fallen auf", async () => {
    await zaehle([POS({ soll: 5 }), POS({ id: "sp-2", artikelId: "art-2", soll: 1 }), POS({ id: "sp-3", artikelId: "art-3", soll: 2, sollMax: 4 })]);
    await fillElement(zahlfelder()[0], "10"); // doppelt, nicht mehr
    await fillElement(zahlfelder()[1], "3"); // mehr als doppelt, aber nur 2 drueber
    await fillElement(zahlfelder()[2], "8"); // gemessen an „OK bis" 4
    expect(exists(RUECKFRAGE)).toBe(false);
    await fillElement(zahlfelder()[2], "9");
    expect(queryAll(RUECKFRAGE)).toHaveLength(1);
  });

  it("„Stimmt so\" nimmt die Frage fuer diese Zahl zurueck — eine neue Zahl fragt neu", async () => {
    await zaehle([POS({ soll: 2 })]);
    await fillElement(zahlfelder()[0], "20");
    await click(STIMMT_SO);
    expect(exists(RUECKFRAGE)).toBe(false);
    expect(zahlfelder()[0].value).toBe("20");
    await fillElement(zahlfelder()[0], "30");
    expect(exists(RUECKFRAGE)).toBe(true);
  });

  it("haelt „Fach gezählt\" nicht auf; danach spricht die Bilanz", async () => {
    await zaehle([POS({ soll: 2 })]);
    await fillElement(zahlfelder()[0], "20");
    await click(FACH_GEZAEHLT);
    expect(exists(RUECKFRAGE)).toBe(false);
    expect(query("[data-rolle='box-zuviel']").textContent).toContain("18 zu viel");
  });

  it("„Stimmt so\" uebersteht ein Neuladen (IDA-358)", async () => {
    const soll = [POS({ soll: 2 })];
    await zaehle(soll);
    await fillElement(zahlfelder()[0], "20");
    await click(STIMMT_SO);
    await unmount();
    await zaehle(soll);
    expect(zahlfelder()[0].value).toBe("20");
    expect(exists(RUECKFRAGE)).toBe(false);
  });
});

describe("CheckFlow — Packung und Stück (IDA-445)", () => {
  const PLUS_DOSE = "[data-rolle='packung-plus']";
  const fluss = (soll: CheckPos[]) => (
    <CheckFlow kontoZugang={false} {...VOLL} fahrzeug={FZ} soll={soll} geraete={[]}
      flaschen={[]} verfall={{}} warn={WARN} andereEinheitErreichbar letzterCheckText={null} />
  );
  const STREIFEN = POS({
    id: "sp-bz", artikelId: "art-bz", artikelName: "BZ-Teststreifen", einheit: "Stk.", soll: 100,
    packung: { einheit: "Dose", menge: 50 },
  });

  it("zeigt „+1 Dose“ und die Angabe nur an einem Artikel mit Packung", async () => {
    await mount(fluss([STREIFEN, POS({ id: "sp-2", artikelId: "art-2", fachLabel: "Fach 1" })]));
    expect(queryAll(PLUS_DOSE)).toHaveLength(1);
    expect(query(PLUS_DOSE).textContent).toBe("+1 Dose");
    expect(query(PLUS_DOSE).getAttribute("aria-label")).toBe("BZ-Teststreifen: eine Dose dazu, 50 Stk.");
    expect(query("[data-rolle='packung-angabe']").textContent).toBe("1 Dose = 50 Stk.");
  });

  it("„+1 Dose“ legt eine Packung in Stück auf den Zähler und macht die Zeile zur Zählung", async () => {
    await mount(fluss([STREIFEN]));
    expect(zahlfelder()[0].value).toBe("");
    await click(PLUS_DOSE);
    expect(zahlfelder()[0].value).toBe("50");
    expect(query("[data-rolle='zaehlliste']").textContent).not.toContain("nicht gezählt");
    await click(PLUS_DOSE);
    await plus(0);
    await plus(0);
    expect(zahlfelder()[0].value).toBe("102");
    await click(FACH_GEZAEHLT);
    expect(query("[data-rolle='box-zuviel']").textContent).toContain("2");
  });

  it("rechnet auf eine getippte Zahl weiter", async () => {
    await mount(fluss([STREIFEN]));
    await fillElement(zahlfelder()[0], "7");
    await click(PLUS_DOSE);
    expect(zahlfelder()[0].value).toBe("57");
  });

  it("verwirft eine Zählung aus dem Entwurf, deren Einheit sich inzwischen geändert hat", async () => {
    const vorher = POS({ id: "sp-bz", artikelId: "art-bz", artikelName: "BZ-Teststreifen", einheit: "Dose", soll: 2 });
    const andere = POS({ id: "sp-2", artikelId: "art-2", artikelName: "Mullbinde", fachLabel: "Fach 1" });
    await mount(fluss([vorher, andere]));
    await fillElement(zahlfelder()[0], "2");
    await fillElement(zahlfelder()[1], "4");
    await unmount();

    // Die Verwaltung hat umgestellt: 1 Dose = 50 Stk., das Soll ist jetzt 100.
    await mount(fluss([{ ...STREIFEN, soll: 100 }, andere]));
    expect(zahlfelder()[0].value).toBe("");
    expect(zahlfelder()[1].value).toBe("4");
  });

  it("ein Entwurf ohne Einheiten (von vorher) bleibt, wie er ist", async () => {
    const p = POS();
    await mount(fluss([p]));
    await fillElement(zahlfelder()[0], "3");
    await unmount();
    for (const k of Object.keys(localStorage).filter((x) => x.startsWith("iuk-entwurf:"))) {
      const roh = JSON.parse(localStorage.getItem(k)!);
      expect(roh.stand.einheiten).toEqual({ "sp-1": "Stk" });
      delete roh.stand.einheiten;
      localStorage.setItem(k, JSON.stringify(roh));
    }
    await mount(fluss([p]));
    expect(zahlfelder()[0].value).toBe("3");
  });
});

describe("CheckFlow — Verfall und Tausch der O2-Flasche (IDA-448)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T10:00:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  /** Nur Flaschen: der Sauerstoff-Schritt ist der einzige und schließt ab. */
  const nurFlasche = (f: Partial<CheckFlasche> = {}) => mount(
    <CheckFlow
      kontoZugang={false} {...VOLL}
      fahrzeug={FZ}
      soll={[]}
      geraete={[]}
      flaschen={[{ ...FLASCHE, ...f }]}
      verfall={{}}
      warn={WARN}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );
  const verfallChip = () => query("[data-rolle='o2-verfall'] [data-rolle='helfer-chip']");
  const etikett = () => query("[data-rolle='o2-etikett']");
  const monat = () => document.querySelector<HTMLInputElement>("[data-rolle='o2-etikett'] input[type='month']");
  const leiste = () => query("[data-rolle='abschlussleiste'] b").textContent;

  it("abgelaufen: roter Chip, Hinweis aufs Handlager — und ohne Tausch geht der Check trotzdem zu", async () => {
    await nurFlasche({ verfall: "2026-10" });
    expect(verfallChip().textContent).toBe("abgelaufen 10/26");
    expect(verfallChip().className).toMatch(/rot/);
    expect(etikett().className).toMatch(/o2EtikettAbgelaufen/);
    expect(etikett().textContent).toMatch(/Reserveflasche aus dem Handlager/);
    // Ein erfasstes Datum wird ohne Tausch nicht noch einmal abgefragt.
    expect(monat()).toBeNull();
    await druckAblesen(190);
    expect(leiste()).toBe("1 abgelaufen");
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].flaschen).toStrictEqual([{ flascheId: "o-1", druckBar: 190 }]);
  });

  it("bald fällig: gelber Chip, kein Hinweis", async () => {
    await nurFlasche({ verfall: "2027-01" });
    expect(verfallChip().textContent).toBe("läuft 01/27 ab");
    expect(verfallChip().className).toMatch(/gelb/);
    expect(etikett().className).not.toMatch(/o2EtikettAbgelaufen/);
  });

  it("ohne erfasstes Datum: freiwilliges Monatsfeld, das Datum geht mit", async () => {
    await nurFlasche({ verfall: null });
    expect(verfallChip().textContent).toBe("Verfall nicht erfasst");
    expect(monat()!.getAttribute("aria-label")).toBe("Verfall vom Etikett O2 klein");
    await druckAblesen(190);
    // Leer gelassen sperrt es nichts.
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(false);
    await fill("[data-rolle='o2-etikett'] input[type='month']", "2028-03");
    expect(verfallChip().textContent).toBe("Verfall 03/28");
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].flaschen).toStrictEqual([
      { flascheId: "o-1", druckBar: 190, verfall: "2028-03" },
    ]);
  });

  it("„Flasche getauscht“: Druck neu ablesen, Verfall der neuen Flasche ist Pflicht", async () => {
    await nurFlasche({ verfall: "2026-10" });
    await druckAblesen(30);
    await click("[data-rolle='o2-tausch']");
    expect(query("[data-rolle='o2-tausch']").getAttribute("aria-pressed")).toBe("true");
    expect(etikett().className).toMatch(/o2EtikettGetauscht/);
    // Abgelesen war die alte Flasche.
    expect(queryAll<HTMLInputElement>("[data-rolle='o2-liste'] input[type='text']")[0].value).toBe("");
    expect(query("[data-rolle='o2-liste'] input[type='text']").getAttribute("aria-label"))
      .toBe("Druck der neuen Flasche O2 klein");
    await druckAblesen(200);
    expect(monat()!.getAttribute("aria-invalid")).toBe("true");
    expect(query<HTMLButtonElement>(ABSCHLIESSEN).disabled).toBe(true);
    expect(leiste()).toBe("Verfall der neuen Flasche fehlt");
    await fill("[data-rolle='o2-etikett'] input[type='month']", "2031-04");
    expect(verfallChip().textContent).toBe("Verfall 04/31");
    await click(ABSCHLIESSEN);
    expect(abschluss.mock.calls[0][0].flaschen).toStrictEqual([
      { flascheId: "o-1", druckBar: 200, getauscht: true, verfall: "2031-04" },
    ]);
  });

  it("„Tausch zurücknehmen“ stellt die Flasche am Platz wieder her", async () => {
    await nurFlasche({ verfall: "2026-10" });
    await click("[data-rolle='o2-tausch']");
    await click("[data-rolle='o2-tausch']");
    expect(query("[data-rolle='o2-tausch']").textContent).toBe("Flasche getauscht");
    expect(verfallChip().textContent).toBe("abgelaufen 10/26");
    expect(monat()).toBeNull();
  });

  it("der Fertig-Schirm sagt, was gemeldet und was getauscht wurde", async () => {
    abschluss.mockResolvedValue({
      ok: true, wert: { ...WERT_NULL, flaschenAbgelaufen: 1, flaschenGetauscht: 2 },
    });
    await nurFlasche({ verfall: "2026-10" });
    await druckAblesen(190);
    await click(ABSCHLIESSEN);
    const chips = queryAll("[data-rolle='check-ergebnis'] [data-rolle='helfer-chip']").map((c) => c.textContent);
    expect(chips).toContain("1 Flasche abgelaufen");
    expect(chips).toContain("2 Flaschen getauscht");
    expect(chips).not.toContain("Alles in Ordnung");
    expect(query("[data-rolle='o2-abgelaufen-gemeldet']").textContent).toMatch(/an die Verwaltung gemeldet/);
  });
});
