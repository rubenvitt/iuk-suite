// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, exists, fill, mount, query, queryAll, rerender, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";
import { feldWertImDom, listenOptionen, oeffneListe, waehleAusListe, waehleDatum } from "./testFelder";
import { FORM_START, type FormState } from "../_lib/formState";
import { ladeEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { TITEL_MAX_LAENGE } from "@/core/titel";

/*
 * `useActionState` SELBST GEMOCKT (Vorbild `RoutineFormular.test.tsx`) — so laesst sich jeder
 * Zustand, inklusive eines Feldfehlers mit zurueckgetragenen Schaltern, als frischer Mount
 * herstellen. `aufgabeEinstellenAction` ist nur ein SENTINEL: dieser Test ruft sie nie auf, ihre
 * eigentliche Logik ist in `actions.test.ts` bewacht.
 */
const { useActionStateMock, EINSTELLEN_MARKER, BEARBEITEN_MARKER } = vi.hoisted(() => ({
  useActionStateMock: vi.fn(),
  EINSTELLEN_MARKER: Symbol("aufgabeEinstellenAction"),
  BEARBEITEN_MARKER: Symbol("aufgabeBearbeitenAction"),
}));

vi.mock("react", async (echt) => {
  const react = await echt<typeof import("react")>();
  return { ...react, useActionState: useActionStateMock };
});

vi.mock("../actions", () => ({
  aufgabeEinstellenAction: EINSTELLEN_MARKER,
  aufgabeBearbeitenAction: BEARBEITEN_MARKER,
}));

import { AufgabeFormular } from "./AufgabeFormular";

let absendenMock: ReturnType<typeof vi.fn>;
function stelleZustandEin(zustand: FormState, laeuft = false): void {
  absendenMock = vi.fn();
  useActionStateMock.mockReturnValue([zustand, absendenMock, laeuft]);
}

beforeEach(() => {
  // IDA-358: das Formular legt seine Eingaben auf dem Geraet ab.
  localStorage.clear();
  vergissFluechtig();
  useActionStateMock.mockReset();
  stelleZustandEin(FORM_START);
});
afterEach(async () => {
  await unmount();
});

describe("AufgabeFormular — Zeile 1 und die Action", () => {
  it("„use client“ steht als allererste Zeile der Datei, vor jedem Kommentar", () => {
    const quelle = readFileSync("src/app/m/aufgaben/_ui/AufgabeFormular.tsx", "utf8");
    expect(quelle.split("\n")[0]).toBe('"use client";');
  });

  it("ruft useActionState mit aufgabeEinstellenAction auf", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    expect(useActionStateMock).toHaveBeenCalledWith(EINSTELLEN_MARKER, FORM_START);
  });

  it("das Titelfeld laesst keinen Titel ueber der Grenze entstehen (DRK-402)", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    expect(query<HTMLInputElement>("#af-titel").maxLength).toBe(TITEL_MAX_LAENGE);
  });
});

describe("AufgabeFormular — „fuer mich selbst einstellen“ erscheint nur, wo die Wahl besteht", () => {
  it("darfFuerAndere=false: KEIN Kontrollkaestchen, aber ein verstecktes Feld mit „true“", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    expect(queryAll("#af-fuerSichSelbst")).toHaveLength(0);
    const versteckt = query<HTMLInputElement>("input[type='hidden'][name='fuerSichSelbst']");
    expect(versteckt.value).toBe("true");
  });

  it("darfFuerAndere=true: das Kontrollkaestchen erscheint, standardmaessig NICHT angehakt", async () => {
    await mount(<AufgabeFormular darfFuerAndere />);
    const checkbox = query<HTMLInputElement>("#af-fuerSichSelbst");
    expect(checkbox.checked).toBe(false);
    expect(queryAll("input[type='hidden'][name='fuerSichSelbst']")).toHaveLength(0);
  });
});

describe("AufgabeFormular — Nachweispflicht schaltet die Formwahl sichtbar frei", () => {
  it("ohne Haken: keine Formwahl im DOM, aber ein verstecktes Feld mit dem Vorgabewert „text“", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    expect(queryAll("#af-nachweisart")).toHaveLength(0);
    const versteckt = query<HTMLInputElement>("input[type='hidden'][name='nachweisArt']");
    expect(versteckt.value).toBe("text");
  });

  /*
   * DIE FORMWAHL IST SEIT DER FUENFTEN OBERFLAECHEN-RUNDE (2026-08-16) antds `Select`, kein
   * `<select>` — die Zusage („nach dem Anhaken stehen genau Text und Bild zur Wahl") ist woertlich
   * dieselbe geblieben, nur liegen die Optionen jetzt im Portal statt als `<option>` im Feld.
   */
  it("nach dem Anhaken erscheint die Formwahl mit „Text“ und „Bild“", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    await click("#af-nachweispflicht");
    await oeffneListe("#af-nachweisart");
    expect(listenOptionen().map((o) => o.textContent)).toEqual(["Text", "Bild"]);
  });
});

describe("AufgabeFormular — sendet alle Felder, auch Schalter und Formwahl (Lektion 7)", () => {
  it("Titel, Erklaerung, Prioritaet, Frist, Dauer UND die Schalter kommen in der FormData an", async () => {
    await mount(<AufgabeFormular darfFuerAndere />);
    await fill("#af-titel", "Verbandskästen prüfen");
    await fill("#af-beschreibung", "Bestand kontrollieren.");
    await waehleDatum("#af-faelligAm", "2026-09-01");
    await waehleAusListe("#af-dauerMinuten", "45 Min.");
    await click("#af-fuerSichSelbst");
    await click("#af-nachweispflicht");
    await submitForm();

    expect(absendenMock).toHaveBeenCalledTimes(1);
    const formData = absendenMock.mock.calls[0]![0] as FormData;
    expect(formData.get("titel")).toBe("Verbandskästen prüfen");
    expect(formData.get("beschreibung")).toBe("Bestand kontrollieren.");
    expect(formData.get("prioritaet")).toBe("mittel");
    expect(formData.get("faelligAm")).toBe("2026-09-01");
    expect(formData.get("dauerMinuten")).toBe("45");
    expect(formData.get("fuerSichSelbst")).toBe("true");
    expect(formData.get("nachweisPflicht")).toBe("true");
    expect(formData.get("nachweisArt")).toBe("text");
  });

  /*
   * DER FREMD-PFAD, UNVERAENDERT (Advisor-Fund): der Brief nennt ausdruecklich, dass die
   * Oberflaeche die richtige Wahl uebergeben muss — "fremd ergibt eingegangen mit dem Ersteller
   * als Pruefer". Ohne diesen Test wuerde ein Kontrollkaestchen, das versehentlich IMMER "true"
   * sendet (z. B. `value="true"` ohne `name`-Kopplung an `checked`), nicht auffallen.
   */
  it("darfFuerAndere: OHNE den Haken sendet das Formular gar kein `fuerSichSelbst` (der Fremd-Pfad)", async () => {
    await mount(<AufgabeFormular darfFuerAndere />);
    await fill("#af-titel", "T");
    await fill("#af-beschreibung", "B");
    await waehleDatum("#af-faelligAm", "2026-09-01");
    await waehleAusListe("#af-dauerMinuten", "30 Min.");
    await submitForm();

    const formData = absendenMock.mock.calls[0]![0] as FormData;
    // Ein NICHT angehaktes `<input type="checkbox">` sendet gar kein Feld — `get()` liefert
    // `null`, keinen leeren String. `aufgabeEinstellenAction`s `istGesetzt` behandelt ein
    // fehlendes Feld ohnehin wie "nicht gesetzt" (Brief).
    expect(formData.get("fuerSichSelbst")).toBeNull();
  });

  /*
   * DER SELBST-PFAD FUER EINE ROLLE OHNE WAHL (Advisor-Fund): `darfFuerAndere={false}` traegt ein
   * VERSTECKTES Feld statt eines Kontrollkaestchens (Kopfkommentar) — dieser Test bindet, dass
   * dieses Feld tatsaechlich in der FormData ankommt, nicht nur, dass sein DOM-`value` "true" ist.
   */
  it("darfFuerAndere=false: das versteckte Feld sendet `fuerSichSelbst=true` mit", async () => {
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    await fill("#af-titel", "T");
    await fill("#af-beschreibung", "B");
    await waehleDatum("#af-faelligAm", "2026-09-01");
    await waehleAusListe("#af-dauerMinuten", "30 Min.");
    await submitForm();

    const formData = absendenMock.mock.calls[0]![0] as FormData;
    expect(formData.get("fuerSichSelbst")).toBe("true");
  });
});

describe("AufgabeFormular — Feldfehler tragen die Eingaben mit, einschliesslich Schalter und Formwahl", () => {
  it("zeigt eine Titel-Fehlermeldung am Feld, mit aria-invalid", async () => {
    stelleZustandEin({
      ok: false,
      fieldErrors: { titel: "Titel fehlt." },
      values: {
        titel: "", beschreibung: "B", prioritaet: "mittel", faelligAm: "", faelligUhrzeit: "",
        dauerMinuten: "30", nachweisArt: "text", fuerSichSelbst: "", nachweisPflicht: "",
      },
    });
    await mount(<AufgabeFormular darfFuerAndere />);
    expect(query("#af-titel-err").textContent).toBe("Titel fehlt.");
    expect(query<HTMLInputElement>("#af-titel").getAttribute("aria-invalid")).toBe("true");
  });

  /*
   * DER FALL, DEN DIE AUFGABE 9-FIX-RUNDE NAMENTLICH NENNT (Brief): ein verlorenes `fuerSichSelbst`
   * kippte die Aufgabe beim zweiten Absendeversuch von Selbst- auf Fremdaufgabe. Nach einem
   * Feldfehler MUSS das Kontrollkaestchen GENAU dem zurueckgemeldeten Wert folgen — nicht der
   * Vorgabe (unangehakt), sonst waere die Wahl der Person nach einem Tippfehler im Titel weg.
   */
  it("springt zum ersten markierten Feld, und eine Aenderung nimmt nur dessen Marke weg", async () => {
    stelleZustandEin({
      ok: false,
      fieldErrors: { titel: "Gib einen Titel ein.", beschreibung: "Gib eine Erklärung ein." },
      values: {},
    });
    await mount(<AufgabeFormular darfFuerAndere={true} />);
    expect(document.activeElement).toBe(query("#af-titel"));
    expect(query("#af-titel").getAttribute("aria-invalid")).toBe("true");
    await fill("#af-titel", "Zelt trocknen");
    expect(query("#af-titel").getAttribute("aria-invalid")).toBeNull();
    expect(exists("#af-titel-err")).toBe(false);
    expect(query("#af-beschreibung-err").textContent).toBe("Gib eine Erklärung ein.");
  });

  it("„fuer mich selbst“ UND „Nachweispflicht“ bleiben angehakt, wenn state.values es sagt", async () => {
    stelleZustandEin({
      ok: false,
      fieldErrors: { titel: "Titel fehlt." },
      values: {
        titel: "", beschreibung: "B", prioritaet: "hoch", faelligAm: "2026-09-01",
        faelligUhrzeit: "", dauerMinuten: "30", nachweisArt: "bild", fuerSichSelbst: "true",
        nachweisPflicht: "true",
      },
    });
    await mount(<AufgabeFormular darfFuerAndere />);
    expect(query<HTMLInputElement>("#af-fuerSichSelbst").checked).toBe(true);
    // `nachweisPflicht` steuert `useState`s Initialwert — mit gesetztem Haken erscheint die
    // Formwahl direkt, vorbelegt mit dem zurueckgemeldenen Wert "bild", nicht dem Vorgabewert "text".
    expect(feldWertImDom("nachweisArt")).toBe("bild");
  });

  it("die Prioritaet aus dem Feldfehler-Zustand gewinnt, nicht der Vorgabewert „mittel“", async () => {
    stelleZustandEin({
      ok: false,
      fieldErrors: { dauerMinuten: "Dauerschätzung muss eine ganze Zahl größer 0 sein." },
      values: {
        titel: "T", beschreibung: "B", prioritaet: "niedrig", faelligAm: "2026-09-01",
        faelligUhrzeit: "", dauerMinuten: "0", nachweisArt: "text", fuerSichSelbst: "",
        nachweisPflicht: "",
      },
    });
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    /*
     * DIE PRIORITAET IST SEIT DER DRITTEN OBERFLAECHEN-RUNDE EINE RADIOGRUPPE, KEIN `<select>` —
     * die Zusage bleibt woertlich dieselbe („der zurueckgemeldete Wert gewinnt gegen die
     * Vorgabe"), nur ihre Ablesestelle wechselt vom `value` des Feldes zum `checked` der Stufe.
     *
     * ALLE DREI WERDEN GEPRUEFT, NICHT NUR DIE ERWARTETE: eine Radiogruppe kann auch ZWEI gesetzte
     * Felder haben, wenn `defaultChecked` falsch abgeleitet wird — der Browser zeigt dann eine
     * Stufe, sendet aber die andere. Ein `expect(niedrig.checked).toBe(true)` allein bliebe dabei
     * gruen.
     */
    const stufen = queryAll<HTMLInputElement>("input[name=prioritaet]");
    expect(stufen.map((f) => [f.value, f.checked] as const)).toEqual([
      ["hoch", false],
      ["mittel", false],
      ["niedrig", true],
    ]);
    expect(query("#af-dauerMinuten-err").textContent).toBe(
      "Dauerschätzung muss eine ganze Zahl größer 0 sein.",
    );
  });
});

describe("AufgabeFormular — waehrend `isPending`", () => {
  it("deaktiviert den Absende-Knopf, waehrend eine Absendung laeuft", async () => {
    stelleZustandEin(FORM_START, true);
    await mount(<AufgabeFormular darfFuerAndere={false} />);
    expect(query<HTMLButtonElement>("button[type='submit']").disabled).toBe(true);
  });
});

describe("AufgabeFormular — Bearbeiten (DRK-487)", () => {
  const BESTAND = {
    id: "a-7",
    titel: "Funkgeräte laden",
    beschreibung: "Alle zwölf, danach Liste abhaken.",
    prioritaet: "hoch",
    erstellerId: "p1",
    zugewiesenAn: "p2",
    status: "in_arbeit",
    faelligAm: "2026-08-20",
    faelligUhrzeit: "14:30",
    dauerMinuten: 45,
    nachweisPflicht: true,
    nachweisArt: "bild",
    prueferId: "p1",
    istSelbst: false,
    planDatum: null,
    planUhrzeit: null,
    planRang: 0,
    vorschlagDatum: null,
    vorschlagUhrzeit: null,
    erstelltAm: new Date(0),
    aktualisiertAm: new Date(0),
  } as const;

  it("sendet an aufgabeBearbeitenAction, traegt die aufgabeId und ist mit dem Bestand vorbelegt", async () => {
    await mount(<AufgabeFormular darfFuerAndere bestand={{ ...BESTAND }} />);
    expect(useActionStateMock).toHaveBeenCalledWith(BEARBEITEN_MARKER, FORM_START);
    expect(query<HTMLInputElement>("input[type='hidden'][name='aufgabeId']").value).toBe("a-7");
    expect(query<HTMLInputElement>("#af-titel").value).toBe("Funkgeräte laden");
    expect(query<HTMLTextAreaElement>("#af-beschreibung").value).toBe("Alle zwölf, danach Liste abhaken.");
    expect(feldWertImDom("dauerMinuten")).toBe("45");
    expect(query("#af-dauerMinuten").closest(".ant-select")?.textContent).toContain("45 Min.");
    expect(query<HTMLInputElement>("input[name='prioritaet'][value='hoch']").checked).toBe(true);
    expect(query<HTMLInputElement>("#af-nachweispflicht").checked).toBe(true);
    expect(document.body.textContent).toContain("Änderungen speichern");
  });

  /*
   * IDA-386: die Dauer ist eine Auswahl in Stufen. Ein gespeicherter Wert ausserhalb der Stufen
   * (hier 20 Min.) bleibt als eigene Option erhalten — sonst setzte das blosse Speichern des
   * Bearbeiten-Formulars die Dauer still um.
   */
  it("behaelt eine Dauer ausserhalb der Stufen als eigene Option", async () => {
    await mount(<AufgabeFormular darfFuerAndere bestand={{ ...BESTAND, dauerMinuten: 20 }} />);
    expect(feldWertImDom("dauerMinuten")).toBe("20");
    await oeffneListe("#af-dauerMinuten");
    const texte = listenOptionen().map((o) => o.textContent);
    expect(texte).toContain("20 Min.");
    expect(texte.indexOf("20 Min.")).toBe(texte.indexOf("15 Min.") + 1);
    await submitForm();
    expect((absendenMock.mock.calls[0]![0] as FormData).get("dauerMinuten")).toBe("20");
  });

  it("bietet „fuer mich selbst“ nicht an und sendet es auch nicht — die Zuweisung bleibt", async () => {
    await mount(<AufgabeFormular darfFuerAndere bestand={{ ...BESTAND }} />);
    expect(queryAll("#af-fuerSichSelbst")).toHaveLength(0);
    expect(queryAll("input[name='fuerSichSelbst']")).toHaveLength(0);
  });
});

describe("AufgabeFormular — Entwurf auf dem Geraet (IDA-358)", () => {
  it("Text, Haken und Frist ueberstehen das Neuladen; ein angenommenes Absenden raeumt den Entwurf", async () => {
    await mount(<AufgabeFormular darfFuerAndere />);
    await fill("#af-titel", "Tupfer steril nachfuellen");
    await fill("#af-beschreibung", "Rucksack 92-2");
    await click("#af-nachweispflicht");
    await waehleDatum("#af-faelligAm", "2026-11-05");
    await unmount();

    await mount(<AufgabeFormular darfFuerAndere />);
    expect(query<HTMLInputElement>("#af-titel").value).toBe("Tupfer steril nachfuellen");
    expect(query<HTMLTextAreaElement>("#af-beschreibung").value).toBe("Rucksack 92-2");
    expect(query<HTMLInputElement>("#af-nachweispflicht").checked).toBe(true);
    expect(feldWertImDom("faelligAm")).toBe("2026-11-05");
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toContain("Eingaben wiederhergestellt.");

    await submitForm();
    expect((absendenMock.mock.calls[0]![0] as FormData).get("faelligAm")).toBe("2026-11-05");
    // Die Action meldet Erfolg: ein neuer `ok`-Zustand.
    stelleZustandEin({ ok: true });
    await rerender(<AufgabeFormular darfFuerAndere />);
    expect(ladeEntwurf("aufgaben:einstellen:neu")).toBeNull();
    expect(ladeEntwurf("aufgaben:einstellen:neu:wahl")).toBeNull();
  });

  it("ein Feldfehler laesst den Entwurf liegen", async () => {
    await mount(<AufgabeFormular darfFuerAndere />);
    await fill("#af-titel", "x");
    stelleZustandEin({ ok: false, fieldErrors: { dauerMinuten: "fehlt" }, values: { titel: "x" } });
    await rerender(<AufgabeFormular darfFuerAndere />);
    expect(ladeEntwurf("aufgaben:einstellen:neu")).not.toBeNull();
  });
});
