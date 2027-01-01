// @vitest-environment jsdom
// src/app/m/radio/admin/(arbeit)/geraete/[id]/GeraetFormular.test.tsx
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/**
 * INSEL 6 — DAS GERAETEFORMULAR, DAS NOTIZFELD UND DIE LOESCHFLAECHE (`Spec:4508`,
 * `briefs/V14.md`).
 *
 * ⛔ `// @vitest-environment jsdom` ALS ERSTE ZEILE. `vitest.config.ts:7` setzt
 * `environment: "node"` global und kennt kein `environmentMatchGlobs`; ohne die Zeile stirbt
 * jeder `mount()` an `document is not defined` (Vorbild `_ui/GeraeteListe.test.tsx:1`).
 *
 * ⛔ EINE TESTDATEI FUER DREI CLIENT-DATEIEN — und das ist eine benannte Entscheidung, kein
 * Versehen. `briefs/V14.md:3-5` fuehrt genau eine Testdatei; Vorabscan-Fund F22
 * (`.superpowers/sdd/planteil4/VORABSCAN.md:522-536`) verlangt dagegen, dass `NotizFeld` und
 * `GeraetLoeschen` NICHT ungeprueft ausgeliefert werden — „letztere traegt den V-L6-Fall".
 * Beides zusammen geht nur so: die Faelle stehen hier, in eigenen `describe`-Bloecken.
 *
 * ⚠️ WAS DIESE DATEI STRUKTURELL NICHT SEHEN KANN, und es steht hier, statt verschwiegen zu
 * werden: **Falle 1**. In jsdom gibt es keine RSC-Grenze — `Form.Item` ist dort ein
 * gewoehnlicher Compound-Zugriff und rendert klaglos. Zoege jemand die `Form.Item` aus der
 * Insel in `page.tsx`, bliebe JEDER Fall dieser Datei gruen (Sonde **S-V14d**, im Brief
 * vorhergesagt: „⛔ kein Vitest-Fall wird rot"). Der einzige Waechter ist der Playwright-Fall
 * aus `Spec:4879` — Eigentuemer Aufgabe V23.
 */

const INSEL_ORDNER = "src/app/m/radio/admin/(arbeit)/geraete/[id]";
const QUELLE_FORMULAR = `${INSEL_ORDNER}/GeraetFormular.tsx`;
const QUELLE_SEITE = `${INSEL_ORDNER}/page.tsx`;

/**
 * DIE DREI DATEIEN DER INSEL — ⛔ GEFUNDEN, NICHT AUFGEZAEHLT (Ruling **R-V11-1**,
 * `.superpowers/sdd/planteil4/progress.md`, Abschnitt „Rulings"): eine VIERTE Client-Datei in
 * diesem Verzeichnis, ohne Direktive oder mit einem Wertimport aus `_db/`, waere fuer eine
 * handgeschriebene Namensliste unsichtbar.
 *
 * ⛔ DER AUSSCHLUSS STEHT AM BLATT UND NICHT AM AST (Ruling **R-V11-3**): gefiltert wird ueber
 * Endung und Dateinamen. Unterverzeichnisse bleiben draussen, weil `readdirSync` nicht
 * absteigt — `ereignisse/` (V15) ist eine eigene Insel mit eigener Testdatei.
 */
const SERVER_EINSTIEGE = ["page.tsx", "layout.tsx", "template.tsx", "route.ts"];

function inselDateien(): string[] {
  return readdirSync(INSEL_ORDNER)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !/\.test\.tsx?$/.test(name))
    .filter((name) => !SERVER_EINSTIEGE.includes(name))
    .sort();
}

/** ⛔ Die Sollwerttafel steht NUR auf der rechten Seite — sie ist der Prueffling der Messung. */
const INSEL_SOLL = ["GeraetFormular.tsx", "GeraetLoeschen.tsx", "NotizFeld.tsx"];

/**
 * Das Etikett des EINEN `Form.Item` ohne `name` (`DeviceFields.tsx:169`) — der reine
 * Anzeige-Slot. Er zaehlt weder in `FORMULAR_FELDER` noch in `FELD_ETIKETTEN` mit.
 *
 * ⛔ SEIT DRK-462 RENDERT DAS FORMULAR IHN GAR NICHT MEHR: der Update-Stand ist ein Lesewert
 * und steht als Marke im Seitenkopf (`page.tsx`, `data-rolle="radio-update-stand"`). Der
 * Filter unten bleibt trotzdem stehen — ⛔ als SPERRE gegen seine Rueckkehr ins Formular, nicht
 * als toter Rest: kaeme er dorthin zurueck, waere er der einundzwanzigste Etikettentext und
 * machte die F11-Bindung falsch-rot, statt die Doppelung zu melden.
 */
const ANZEIGE_SLOT_ETIKETT = "Update-Stand";

/*
 * ⛔ `admin/actions.ts` WIRD ERSETZT, NICHT GELADEN. Die Datei traegt `"use server"` als erste
 * Zeile und zieht ueber `getDb`/`next/headers` den ganzen Serverbaum nach — in einer
 * jsdom-Umgebung ist das weder ladbar noch der Pruefgegenstand. Die drei Inseln importieren
 * ihre Actions DIREKT (Bauform-Zulaessigkeitstafel Nr. 6: eine Server Action wird nie als Prop
 * durchgereicht), und genau diese Importe werden hier ersetzt.
 *
 * ⛔ `vi.hoisted`, WEIL `vi.mock` AN DEN DATEIANFANG GEHOBEN WIRD (gemessen in V13:
 * `ReferenceError: Cannot access 'x' before initialization`, und die ganze Datei faellt aus).
 */
const { aendernMock, notizMock, loeschenMock } = vi.hoisted(() => ({
  aendernMock: vi.fn(),
  notizMock: vi.fn(),
  loeschenMock: vi.fn(),
}));
vi.mock("../../../actions", () => ({
  geraetAendernAction: aendernMock,
  notizAnfuegenAction: notizMock,
  geraetLoeschenAction: loeschenMock,
}));

import dayjs from "dayjs";
import {
  click,
  exists,
  existsPortal,
  fill,
  mount,
  query,
  queryPortal,
  rerender,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { ohneKommentare } from "../../../../_lib/quelltextScan";
import { fingerabdruck, ladeEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { FELD_ETIKETTEN } from "../../../../_lib/lesepfade/ereignisse";
import type { GeraetFormWerte, Vorschlagsfeld } from "../../../../_lib/lesepfade/geraete";
import { GERAETE_MODI, STATUS_OPTIONEN } from "../../../../_lib/geraeteFelder";
import { UPDATER_FELDER } from "../../../../_lib/rollen";
import {
  FORMULAR_FELDER,
  GeraetFormular,
  baueGeaenderteFelder,
  gesperrtFuer,
  listeZuModi,
  modiZuListe,
  type FormularWerte,
} from "./GeraetFormular";
import { GeraetLoeschen } from "./GeraetLoeschen";
import { NotizFeld } from "./NotizFeld";

/** Ein Geraet mit ausschliesslich Nullwerten ausser der ISSI — der Normalfall nach dem Anlegen. */
function werte(teil: Partial<GeraetFormWerte> = {}): GeraetFormWerte {
  return {
    id: "g-1",
    issi: "1000001",
    rufname: null,
    tei: null,
    serialNumber: null,
    deviceType: null,
    status: null,
    location: null,
    assignedTo: null,
    softwareVersion: null,
    lastUpdatedAt: null,
    notes: null,
    hiorgId: null,
    opta: null,
    funktion: null,
    hersteller: null,
    bedieneinheit: null,
    deviceModes: null,
    alamosIntegrated: null,
    loanable: null,
    updateNote: null,
    updateStand: "unbekannt",
    ...teil,
  };
}

const LEERE_VORSCHLAEGE: Record<Vorschlagsfeld, string[]> = {
  rufname: [],
  geraeteTyp: [],
  lagerort: [],
  zuordnung: [],
  opta: [],
  funktion: [],
  hersteller: [],
  bedieneinheit: [],
};

/**
 * Die Formularwerte, die antd nach dem Initialisieren liefern WUERDE — der Ausgangspunkt jedes
 * Diff-Falles.
 *
 * ⛔ DIE ZWEI FALTUNGEN SIND DIE DES BESTANDS (`DeviceEditForm.tsx:39-47`): der Datumswaehler
 * traegt ein dayjs oder `null`, die Modi eine Liste, und die beiden Wahrheitswerte werden von
 * `null` auf `false` gezogen, damit die Kaestchen kontrolliert bleiben.
 */
function formularWerte(gespeichert: GeraetFormWerte): FormularWerte {
  return {
    issi: gespeichert.issi,
    rufname: gespeichert.rufname,
    tei: gespeichert.tei,
    serialNumber: gespeichert.serialNumber,
    deviceType: gespeichert.deviceType,
    status: gespeichert.status,
    location: gespeichert.location,
    assignedTo: gespeichert.assignedTo,
    softwareVersion: gespeichert.softwareVersion,
    lastUpdatedAt: null,
    notes: gespeichert.notes,
    hiorgId: gespeichert.hiorgId,
    opta: gespeichert.opta,
    funktion: gespeichert.funktion,
    hersteller: gespeichert.hersteller,
    bedieneinheit: gespeichert.bedieneinheit,
    deviceModes: modiZuListe(gespeichert.deviceModes),
    alamosIntegrated: gespeichert.alamosIntegrated ?? false,
    loanable: gespeichert.loanable ?? false,
    updateNote: gespeichert.updateNote,
  };
}

beforeEach(() => {
  // IDA-358: das Formular legt seine Eingaben auf dem Geraet ab — jeder Fall beginnt leer.
  localStorage.clear();
  vergissFluechtig();
  aendernMock.mockReset();
  notizMock.mockReset();
  loeschenMock.mockReset();
});

afterEach(async () => {
  await unmount();
});

describe("radio-Geraetakte: der Feldriegel der Updater-Stufe", () => {
  it("als Updater sind alle Felder ausser den dreien gesperrt", () => {
    /*
     * ⛔ DER FALL, DEN `Spec:4863` NAMENTLICH NENNT, und die 1:1-Uebernahme von
     * `DeviceEditForm.tsx:36-37`. ⛔ DIE ZAHL 20 STEHT AUSSERHALB DER SCHLEIFE: eine
     * Zusicherung nur INNERHALB waere ueber einer geschrumpften Liste still gruen — dieselbe
     * Fehlerform wie NT11 („ein Waechter, der `>= 5` statt `= 6` prueft, bewacht nichts").
     */
    expect(FORMULAR_FELDER.length, "zwanzig BENANNTE Felder (DeviceFields.tsx:56-191)").toBe(20);

    const gesperrt = gesperrtFuer("updater");
    /*
     * ⚠️ SORTIERT VERGLICHEN, UND DAS IST BENANNT: `FORMULAR_FELDER` steht in der Reihenfolge
     * der MASKE (`DeviceFields.tsx:56-191`), `UPDATER_FELDER` in der des Bestands
     * (`editable-fields.ts:3`). Beide Reihenfolgen sind eigene Zusicherungen — jene haelt
     * `_lib/rollen.test.ts` mit `toEqual` fest —, und sie sind verschieden. Verglichen wird
     * hier die MENGE.
     */
    const offen = FORMULAR_FELDER.filter((feld) => !gesperrt(feld));
    expect([...offen].sort(), "die Feld-Allowlist der Updater-Stufe (editable-fields.ts:3)")
      .toEqual([...UPDATER_FELDER].sort());
    expect(
      FORMULAR_FELDER.filter((feld) => gesperrt(feld)).length,
      "17 der 20 Felder sind fuer die Updater-Stufe gesperrt",
    ).toBe(17);
  });

  it("als Admin ist kein Feld gesperrt", () => {
    /* Die Gegenprobe. Ohne sie bestuende ein `gesperrt = () => true` den Fall darueber. */
    const gesperrt = gesperrtFuer("admin");
    expect(FORMULAR_FELDER.filter((feld) => gesperrt(feld))).toEqual([]);
  });

  it("die zwanzig Feldnamen stehen im Markup und in der Etikettenliste gleich", () => {
    /*
     * ⛔ VORABSCAN-FUND F11 (`.superpowers/sdd/planteil4/VORABSCAN.md:327-344`): dieselben
     * zwanzig Felder entstehen ZWEIMAL — als `FELD_ETIKETTEN` fuer die Ereignisliste
     * (`_lib/lesepfade/ereignisse.ts:62`, V7) und als `label`/`name` dieses Formulars. Der
     * Brief verlangt „⛔ Er darf nicht an zwei Stellen verschieden dastehen" — ohne diesen
     * Fall waere das eine Bitte.
     *
     * ⛔ UND DIE LISTE WIRD AM MARKUP GEMESSEN, NICHT NUR BEHAUPTET: `FORMULAR_FELDER` koennte
     * sonst zwanzig Namen fuehren, waehrend das Formular neunzehn rendert. Gescannt werden die
     * `name="…"`-Attribute der Quelle (ueber `ohneKommentare`, weil der Kopfkommentar Feldnamen
     * nennt).
     *
     * ⛔ DER IMPORT VON `_lib/lesepfade/ereignisse.ts` STEHT NUR HIER, IN DER TESTDATEI. Die
     * Insel selbst darf ihn nie fuehren — jene Datei zieht `drizzle-orm` und `_db/schema` als
     * WERTE, und der Bundle-Waechter unten faerbt sich zu Recht.
     */
    expect(Object.keys(FELD_ETIKETTEN).sort()).toEqual([...FORMULAR_FELDER].sort());

    const quelle = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    /*
     * ⛔ DIE ZEICHEN WERDEN VORHER HERAUSGESCHNITTEN, DAS MUSTER WIRD NICHT VERENGT:
     * `<VIkone name="haken" />` (seit dem 2026-08-28 am Speichern-Knopf) traegt auch ein
     * `name=`, ist aber kein Formularfeld — gemessen meldete dieser Fall „haken" als
     * einundzwanzigsten Feldnamen. Ein enger gefasstes `name=`-Muster haette dagegen ein
     * verlorenes Formularfeld nicht mehr gesehen; geschnitten wird deshalb das ZEICHEN.
     */
    const ohneZeichen = quelle.replace(/<VIkone\b[^>]*\/>/g, "");
    const imMarkup = [...ohneZeichen.matchAll(/\bname="([a-zA-Z]+)"/g)].map((t) => t[1]!);
    expect(new Set(imMarkup).size, "ein Feldname steht doppelt im Markup").toBe(imMarkup.length);
    expect(imMarkup.sort()).toEqual([...FORMULAR_FELDER].sort());

    /*
     * ⛔ UND DIE TEXTE, NICHT NUR DIE NAMEN (Review-Fund 5). Der Spec-Satz, auf den F11 sich
     * beruft, verlangt „deutsches Etikett aus DERSELBEN Etikettenliste wie das Formular"
     * (`Spec:4763-4764`) — eine Bindung ueber die Namensmenge allein liesse ein an EINER der
     * beiden Stellen geaendertes Etikett unbemerkt.
     *
     * ⛔ DER ANZEIGE-SLOT WIRD ABGEZOGEN, NICHT AUFGENOMMEN: „Update-Stand"
     * (`DeviceFields.tsx:169`) traegt kein `name`, schreibt nichts und steht deshalb in keiner
     * der beiden Listen — dieselbe Grenze wie bei `FORMULAR_FELDER`.
     *
     * ⚠️ KEIN ETIKETT STEHT ALS LITERAL IM ANKER (Hausregel: kein Umlaut in einem zitierten
     * Wert) — die Texte kommen aus der Quelle und aus `FELD_ETIKETTEN`, verglichen werden
     * MENGEN.
     *
     * ⛔ `(?<![-\w])label="` UND NICHT `\blabel="`: zwischen `-` und `l` steht eine Wortgrenze,
     * ein `\b` fasst also auch `aria-label="…"` mit. Heute traegt `GeraetFormular.tsx` kein
     * `aria-label`, der Fall waere aber am ERSTEN falsch-rot geworden — GEMESSEN, nicht
     * gefolgert: mit einem versuchsweise gesetzten `aria-label="Sonde"` am Speichern-Knopf war
     * der Fall unter `\blabel="` **1 rot** („expected [ …(20) ] to deeply equal [ …(19) ]"),
     * unter dem Ausdruck von heute **gruen**; die Sonde ist zurueckgenommen. Dieselbe Klasse,
     * gegen die Fund 4 der Runde 1 die Quelltextzaehlung ersetzt hat: eine Zusicherung, die
     * die SCHREIBWEISE mitmisst statt der Aussage.
     */
    /*
     * ⛔ ZWEI ETIKETTEN STEHEN SEIT DRK-462 NICHT MEHR IN EINEM `label`, SONDERN AM KAESTCHEN.
     * `loanable` und `alamosIntegrated` trugen bis dahin BEIDES — ein `label` darueber und
     * einen Text daneben, der dasselbe sagte („Ausleihbar" ueber „Für Ausleihe freigegeben").
     * Das waren zwei Textzeilen fuer einen Haken; der Text am Kaestchen traegt die Aussage
     * jetzt allein.
     *
     * ⛔ DIE F11-BINDUNG WIRD DADURCH NICHT SCHWAECHER, SONDERN GENAUER: gemessen wird ab
     * jetzt das Wort, das der Bedienende LIEST, und nicht mehr ein Attribut, das im selben
     * Bauteil neben einem abweichenden Text stehen durfte. Genau diese Abweichung gab es —
     * „Für Ausleihe freigegeben" war die einzige Stelle der Suite, die das Feld nicht
     * „Ausleihbar" nannte, und der Fall sah es nicht.
     *
     * ⛔ GESCHNITTEN WIRD AUF DIE ZWEI `Checkbox` MIT `Form.Item`-BINDUNG, NICHT AUF JEDEN
     * TEXT: ein Muster ueber alle Kindtexte faengt auch den Knopf „Hinzufügen" und den
     * Platzhalter eines Vorschlagsfeldes. Der Anker ist das schliessende `</Checkbox>`.
     */
    const amKaestchen = [...quelle.matchAll(/<Checkbox\b[^>]*>([^<]+)<\/Checkbox>/g)].map(
      (t) => t[1]!.trim(),
    );
    expect(amKaestchen.length, "die zwei Haken tragen ihren Text nicht mehr am Kaestchen").toBe(2);

    const imMarkupEtiketten = [
      ...[...quelle.matchAll(/(?<![-\w])label="([^"]+)"/g)].map((t) => t[1]!),
      ...amKaestchen,
    ].filter((etikett) => etikett !== ANZEIGE_SLOT_ETIKETT);
    expect(
      new Set(imMarkupEtiketten).size,
      "ein Etikett steht doppelt im Markup",
    ).toBe(imMarkupEtiketten.length);
    expect(imMarkupEtiketten.sort(), "die Etikettentexte laufen auseinander (F11)").toEqual(
      Object.values(FELD_ETIKETTEN).sort(),
    );
  });
});

describe("radio-Geraetakte: die Feldregeln des Bestands", () => {
  it("ISSI ist das einzige Pflichtfeld", () => {
    /*
     * `DeviceFields.tsx:64`. ⛔ DIE ZAHL 1 STEHT ALS EIGENE ZUSICHERUNG — ein zweites
     * `required: true` an einem Feld, das der Bestand nicht als Pflicht fuehrt, waere eine
     * Regel, die der Alt-Bestand nicht hat, und niemand saehe sie.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    expect(
      (quelle.match(/required:\s*true/g) ?? []).length,
      "genau EIN Pflichtfeld (DeviceFields.tsx:64)",
    ).toBe(1);
    expect(quelle, "der Pflichtfeldtext des Bestands").toMatch(/Gib die ISSI ein\./);
    expect(quelle.indexOf('name="issi"')).toBeLessThan(quelle.indexOf("required:"));
  });

  it("kein Feld traegt eine Maximallaenge", () => {
    /*
     * ⛔ DER FALL GEGEN DIE ERFINDUNG. Beleg am Fall: `radio-admin/shared/src/schemas.ts:50-99`
     * fuehrt `issi` plus **19** `nullable().optional()` — KEINE serverseitige Grenze auf
     * irgendeinem Textfeld —, und die Spalten sind `text(...)` ohne Laengenbegrenzung
     * (`_db/schema.ts:19-65`). Ein erfundener Deckel waere die F1-Fehlerklasse: eine Regel, die
     * niemand beschlossen hat, und die erst beim Import einer langen Bemerkung auffaellt.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    expect(quelle, "eine erfundene Maximallaenge").not.toMatch(/maxLength/i);
  });

  it("der Statuswahl liegen genau die fuenf Optionen zugrunde", () => {
    /*
     * `radio-admin/shared/src/constants.ts:10-16`. ⛔ `toEqual`, REIHENFOLGE INKLUSIVE — und
     * die Liste kommt aus `_lib/geraeteFelder.ts`, `STATUS_OPTIONEN`, das Formular legt keine
     * zweite an — dort der ⬜-Vermerk daran: „⬜ Aufgabe V14 baut die Statusauswahl des
     * Formulars und liest sie VON HIER".
     */
    expect([...STATUS_OPTIONEN]).toEqual([
      "Einsatzbereit",
      "Defekt",
      "Ausgeliehen",
      "Wartung",
      "Sonstiges",
    ]);
    const quelle = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    expect(quelle, "eine zweite Statusliste im Formular").toMatch(/STATUS_OPTIONEN/);
    for (const wort of STATUS_OPTIONEN) {
      expect(quelle, `${wort} steht als Literal im Formular`).not.toMatch(
        new RegExp(`["']${wort}["']`),
      );
    }
  });

  it("die Geraetefunktionen tragen genau die vier Modi, in dieser Reihenfolge", () => {
    /*
     * `constants.ts:4`, woertlich: „The order here IS the canonical output order — do not
     * sort." ⛔ Deshalb `toEqual` und nicht `toContain`, und deshalb misst der zweite Teil die
     * Umrechnung: `modiZuListe`/`listeZuModi` stellen die kanonische Reihenfolge her, egal in
     * welcher der Bediener die Modi anhakt (`deviceModes.ts:8-17`, `:24-31`).
     */
    expect([...GERAETE_MODI]).toEqual(["TMO", "DMO", "REP", "GAT"]);
    expect(modiZuListe("DMO,TMO")).toEqual(["TMO", "DMO"]);
    expect(modiZuListe(null)).toEqual([]);
    expect(modiZuListe("TMO, XYZ ,GAT"), "unbekannte Token fallen weg").toEqual(["TMO", "GAT"]);
    expect(listeZuModi(["GAT", "TMO"])).toBe("TMO,GAT");
    expect(listeZuModi([]), "die leere Auswahl laeuft mit der Spalte rund").toBeNull();
  });
});

describe("radio-Geraetakte: der Diff des Formulars", () => {
  it("ein unveraendertes Formular sendet keinen Patch", () => {
    /*
     * `DeviceEditForm.tsx:87-90`. ⛔ Ohne diese Regel schriebe jedes Oeffnen-und-Speichern eine
     * Ereigniszeile je Feld — und die Action steigt zwar bei leerem Diff frueh aus
     * (`admin/actions.ts`, Schritt 4), aber sie kann nur ueberspringen, was gar nicht erst
     * ankommt.
     */
    const gespeichert = werte({
      rufname: "Florian 1",
      status: "Einsatzbereit",
      deviceModes: "TMO,DMO",
      loanable: true,
      lastUpdatedAt: "2026-08-03",
    });
    const roh = formularWerte(gespeichert);
    const gleich: FormularWerte = { ...roh, lastUpdatedAt: dayjsAus("2026-08-03") };
    expect(baueGeaenderteFelder(gespeichert, gleich)).toEqual({});
  });

  it("ein nicht kanonisch geordnetes deviceModes laeuft NICHT rund durch den Diff", () => {
    /*
     * ⛔ DER WAECHTER UEBER ⬜ **V14-L2** (`GeraetFormular.tsx`, `listeZuModi`), und er haelt die HEUTE
     * GEMESSENE Lage fest — er segnet sie NICHT ab. `GERAETE_MODI` ist die kanonische Ordnung
     * (`_lib/geraeteFelder.ts`, `GERAETE_MODI`); ein gespeichertes `"DMO,TMO"` faellt ueber
     * `modiZuListe` → `listeZuModi` auf `"TMO,DMO"` zurueck, und der Diff macht daraus einen
     * Patcheintrag, den niemand eingegeben hat.
     *
     * ⛔ WARUM DIE ZWEI EINZELFAELLE WEITER OBEN DAS NICHT FANGEN: sie messen jede Umrechnung
     * fuer sich, und jede stellt die kanonische Ordnung fuer sich her. Erst der DURCHLAUF durch
     * `baueGeaenderteFelder` zeigt, dass der Rundlauf keine Identitaet ist.
     *
     * ⛔ DIE GEGENPROBE STEHT DANEBEN: ein KANONISCH gespeicherter Wert laeuft rund. Ohne sie
     * maesse der Fall nur „der Diff meldet irgendetwas".
     */
    const schief = werte({ deviceModes: "DMO,TMO" });
    expect(
      baueGeaenderteFelder(schief, formularWerte(schief)),
      "V14-L2: der Rundlauf ist keine Identitaet",
    ).toEqual({ deviceModes: "TMO,DMO" });

    const kanonisch = werte({ deviceModes: "TMO,DMO" });
    expect(
      baueGeaenderteFelder(kanonisch, formularWerte(kanonisch)),
      "ein kanonisch gespeicherter Wert laeuft rund",
    ).toEqual({});
  });

  it("ein unangehakter Wahrheitswert ueber einem gespeicherten null erzeugt keinen Patcheintrag", () => {
    /*
     * `DeviceEditForm.tsx:79-82`, woertlich: „the form coerces null -> false on init, so treat
     * them as equal". ⛔ DER FALL GEGEN ZWEI FALSCHE EREIGNISZEILEN JE SPEICHERN: ohne ihn
     * meldete jedes Oeffnen-und-Speichern eines frisch angelegten Geraets „Ausleihbar: null ->
     * false" und „Alamos integriert: null -> false" in die Historie.
     */
    const gespeichert = werte({ loanable: null, alamosIntegrated: null });
    const roh = formularWerte(gespeichert);
    expect(roh.loanable, "die Initialisierung zieht null auf false").toBe(false);
    expect(baueGeaenderteFelder(gespeichert, roh)).toEqual({});

    /* ⛔ DIE GEGENRICHTUNG: ein ANGEHAKTES Kaestchen ueber demselben null IST eine Aenderung. */
    expect(baueGeaenderteFelder(gespeichert, { ...roh, loanable: true })).toEqual({
      loanable: true,
    });
    /* ⛔ UND EIN ABGEHAKTES ueber einem gespeicherten `true` ebenfalls. */
    const wahr = werte({ loanable: true });
    expect(baueGeaenderteFelder(wahr, { ...formularWerte(wahr), loanable: false })).toEqual({
      loanable: false,
    });
  });

  it("die Update-Anmerkung fehlt im Formular, wenn die Rolle updater ist", () => {
    /*
     * `DeviceFields.tsx:181-190`: das Feld wird fuer Updater NICHT gerendert — „so wird die
     * Anmerkung nicht doppelt angezeigt", sie haengen ueber `NotizFeld` an. ⛔ UND DER DIFF
     * BEHAELT DANN DEN GESPEICHERTEN WERT (`DeviceEditForm.tsx:73`): ein fehlendes Feld ist
     * KEINE Loeschung. Ohne die Zeile riebe jedes Speichern durch eine Updater-Person die
     * gesamte append-only-Anmerkung weg.
     */
    const gespeichert = werte({ updateNote: "[2026-08-01 · Anna] ISSI weicht ab" });
    const ohneFeld = { ...formularWerte(gespeichert) } as Partial<FormularWerte>;
    delete ohneFeld.updateNote;
    expect(baueGeaenderteFelder(gespeichert, ohneFeld as FormularWerte)).toEqual({});

    const quelle = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    expect(quelle, "die Update-Anmerkung haengt an keiner Rollenbedingung").toMatch(
      /!gesperrt\("updateNote"\)/,
    );
  });

  it("lastUpdatedAt geht als YYYY-MM-DD, nicht als Zahl", () => {
    /*
     * ⛔ ENTSCHEIDUNG **E-V11**. Der Bestand sendet `values.lastUpdatedAt.valueOf()`
     * (`DeviceEditForm.tsx:61`) — epoch-ms —, weil seine Spalte epoch-ms fuehrt. Die
     * Suite-Spalte IST der Kalendertag (`_db/schema.ts:34-39`); eine Zahl dort waere
     * typkorrekt, lint-sauber und faende sich als „1754172000000" in der Zelle wieder.
     *
     * ⛔ UND DER RUNDLAUF IST IDENTITAET: derselbe gespeicherte Tag, durch den Datumswaehler
     * und zurueck, ergibt dieselbe Zeichenkette — sonst erzeugte jedes Speichern in einer Zone
     * oestlich von Berlin einen Diff auf den VORTAG. Deshalb geht der Tag als ISO-Zeichenkette
     * in `tagAusWert` (`_lib/csv/spalten.ts:207`, Zweig „ISO YYYY-MM-DD") und NICHT als `Date`.
     */
    const gespeichert = werte({ lastUpdatedAt: null });
    const patch = baueGeaenderteFelder(gespeichert, {
      ...formularWerte(gespeichert),
      lastUpdatedAt: dayjsAus("2026-08-24"),
    });
    expect(patch).toEqual({ lastUpdatedAt: "2026-08-24" });
    expect(typeof patch.lastUpdatedAt, "eine Zahl statt des Kalendertags (E-V11)").toBe("string");

    const mitTag = werte({ lastUpdatedAt: "2026-08-24" });
    expect(
      baueGeaenderteFelder(mitTag, {
        ...formularWerte(mitTag),
        lastUpdatedAt: dayjsAus("2026-08-24"),
      }),
      "der Rundlauf durch den Datumswaehler ist nicht die Identitaet",
    ).toEqual({});

    /* Das Leeren des Waehlers ist eine echte Aenderung auf `null`. */
    expect(
      baueGeaenderteFelder(mitTag, { ...formularWerte(mitTag), lastUpdatedAt: null }),
    ).toEqual({ lastUpdatedAt: null });
  });
});

describe("radio-Geraetakte: die Zeichen der drei Bedienelemente", () => {
  it("Speichern traegt den Haken, Loeschen den Muelleimer, Anhaengen das Plus", async () => {
    /*
     * ⛔ GEMESSEN WIRD DAS `data-zeichen` IM DOM (`_ui/verwaltungIkonen.tsx` stempelt es an das
     * `<svg>`), nicht der Import: ein vertauschtes Zeichen ist sonst still — `typecheck`,
     * `lint` und `build` sehen von einem falschen Bild auf einem Knopf nichts. Vorbild
     * `lagerbuch/.../GeraeteListe.test.tsx:229`.
     *
     * ⛔ DER MUELLEIMER IST 1:1 DER BESTAND (`DeviceDetailDrawer.tsx:119`, `FiTrash2`); Haken
     * und Plus stehen fuer Speichern und Anhaengen, wo der Bestand kein Zeichen fuehrte —
     * Entscheidung 3 der Betreiberrunde vom 2026-08-28.
     */
    const zeichenVon = (rolle: string) =>
      query(`[data-rolle="${rolle}"] [data-zeichen]`).getAttribute("data-zeichen");

    await mount(
      <GeraetFormular
        geraet={werte()}
        rolle="admin"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );
    expect(zeichenVon("radio-formular-speichern")).toBe("haken");
    await unmount();

    await mount(<GeraetLoeschen geraetId="g-1" offeneLeiheEntleiher={null} />);
    expect(zeichenVon("radio-loeschen-knopf")).toBe("papierkorb");
    await unmount();

    await mount(<NotizFeld geraetId="g-1" anmerkung={null} rolle="updater" />);
    expect(zeichenVon("radio-notiz-anhaengen")).toBe("plus");
  });

  it("die Abweichungsmarke der Seite traegt das Warndreieck", () => {
    /*
     * Die Seite ist eine Server Component und laesst sich hier nicht mounten (`getDb`,
     * `requireRadioVerwaltung`, `next/headers`) — gemessen wird die Quelle, wie bei den
     * Kopfdaten. ⛔ 1:1 `DeviceDetailDrawer.tsx:97` (`FiAlertTriangle` im `Tag`).
     * ⚠️ `react-icons/pi` IST IN EINER SERVER COMPONENT GEMESSEN SICHER (`lagerbuch`,
     * 2026-08-12, echter Abruf); Falle 7 ist `@ant-design/icons` — der frueher hier
     * behauptete Gegensatz war sachlich falsch.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    /*
     * ⛔ ZWEI LOSE ANKER STATT EINER EXAKTEN ZEILE: eine Zeichenkette ueber das ganze Element
     * ist gemessen FALSCH-ROT, sobald jemand ein Attribut umbricht — bei null
     * Verhaltensaenderung (dieselbe Lehre wie beim `Divider`-Fall weiter unten).
     */
    expect(quelle, "das Warndreieck fehlt in der Abweichungsmarke").toMatch(
      /icon=\{<VIkone name="warnung"/,
    );
    expect(quelle, "die Marke hat ihren Warnton verloren").toMatch(/<Tag color="warning"/);
    expect(quelle, "die Seite zieht das Zeichenpaket der AUSLEIHflaeche").not.toMatch(
      /from\s+["'][^"']*_ui\/ikonen["']/,
    );
  });
});

describe("radio-Geraetakte: das Notizfeld", () => {
  it("zeigt die bisherige Anmerkung nur der Updater-Stufe", async () => {
    /*
     * ⛔ DIE FALLUNTERSCHEIDUNG WANDERT 1:1 MIT, SONST STEHT SIE DOPPELT
     * (`briefs/V14.md:92-96`; Bestand `DeviceDetailDrawer.tsx:109`, dort `{!isAdmin && …}`).
     * Die Suite zeigt die Anmerkung fuer Admins IM FORMULAR (`updateNote`, dort nicht gesperrt)
     * und fuer Updater HIER. ⛔ ANHAENGEN DARF ABER JEDE STUFE (`Spec:4448`, Tafel
     * `Spec:4444-4454`: „Notiz anfuegen | ja | ja") — deshalb bleibt das Eingabefeld stehen.
     */
    await mount(<NotizFeld geraetId="g-1" anmerkung="Antenne locker" rolle="updater" />);
    expect(query('[data-rolle="radio-notiz-bisher"]').textContent).toContain("Antenne locker");
    expect(exists('[data-rolle="radio-notiz-eingabe"]')).toBe(true);
    await unmount();

    await mount(<NotizFeld geraetId="g-1" anmerkung="Antenne locker" rolle="admin" />);
    expect(
      exists('[data-rolle="radio-notiz-bisher"]'),
      "die Anmerkung steht fuer Admins doppelt — hier UND im Formularfeld",
    ).toBe(false);
    expect(exists('[data-rolle="radio-notiz-eingabe"]'), "auch Admins duerfen anhaengen").toBe(
      true,
    );
  });

  it("die Seite zeigt die Anmerkungskarte nur der Updater-Stufe (IDA-383)", () => {
    /*
     * Die Anmerkung steht an EINER Stelle: für die Admin-Stufe im Formularfeld, für die
     * Updater-Stufe in dieser Karte. Bis IDA-383 stand die Karte auch für Admins da.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle.match(/<NotizFeld\b/g) ?? [], "das Notizfeld steht nicht genau einmal").toHaveLength(1);
    const abBedingung = quelle.slice(quelle.indexOf('rolle === "updater" && ('));
    expect(
      abBedingung.slice(0, abBedingung.indexOf("<NotizFeld")),
      "das Notizfeld hängt nicht an der Updater-Stufe",
    ).toMatch(/^rolle === "updater" && \(\s*(?:<(?:div|Card)\b[^>]*>\s*)*$/);
    expect(gesperrtFuer("updater")("updateNote"), "dieselbe Bedingung wie im Formular").toBe(true);
    expect(gesperrtFuer("admin")("updateNote")).toBe(false);
  });

  it("zeigt den Leertext, wenn keine Anmerkung gespeichert ist", async () => {
    /* `UpdateNotePanel.tsx:35`, woertlich. */
    await mount(<NotizFeld geraetId="g-1" anmerkung={null} rolle="updater" />);
    expect(query('[data-rolle="radio-notiz-bisher"]').textContent).toBe("Keine Anmerkung.");
  });

  it("haengt den GETRIMMTEN Text an und ruft bei leerer Eingabe gar nicht", async () => {
    /*
     * `UpdateNotePanel.tsx:17-19`: `if (!text.trim()) return;` und `mutateAsync(text.trim())`.
     * ⛔ Die serverseitige Haelfte steht in `admin/actions.ts` (`notizAnfuegenAction`, Trimmung
     * vor dem Anhaengen) — eine Regel, die nur im Client steht, ist keine Regel
     * (`Spec:3583-3585`); dieser Fall prueft die Client-Haelfte.
     */
    aendernMock.mockResolvedValue({ ok: true });
    notizMock.mockResolvedValue({ ok: true });
    await mount(<NotizFeld geraetId="g-1" anmerkung={null} rolle="updater" />);

    await click('[data-rolle="radio-notiz-anhaengen"]');
    expect(notizMock, "die leere Eingabe hat die Action gerufen").not.toHaveBeenCalled();

    await fill('[data-rolle="radio-notiz-eingabe"]', "  ISSI weicht ab  ");
    await click('[data-rolle="radio-notiz-anhaengen"]');
    expect(notizMock).toHaveBeenCalledWith("g-1", "ISSI weicht ab");
  });

  it("zeigt bei ok:false den Satz DER ACTION", async () => {
    /*
     * ⛔ KEIN TOAST UND KEINE ZWEITE TEXTLISTE — Entscheidung E6 (`Spec:3754-3776`), im Modul
     * dreimal ausgeschrieben (`_ui/RueckgabeDialog.tsx`, `_ui/AusleihVorgang.tsx`,
     * `NeuGeraetModal.tsx:40-45`). Der Text kommt aus der Action selbst.
     */
    notizMock.mockResolvedValue({ ok: false, fehler: "Die Anmerkung wurde nicht gespeichert. Lade die Seite neu und versuch es noch einmal." });
    await mount(<NotizFeld geraetId="g-1" anmerkung={null} rolle="updater" />);
    await fill('[data-rolle="radio-notiz-eingabe"]', "Text");
    await click('[data-rolle="radio-notiz-anhaengen"]');
    expect(query('[data-rolle="radio-notiz-fehler"]').textContent).toBe("Die Anmerkung wurde nicht gespeichert. Lade die Seite neu und versuch es noch einmal.");
  });
});

describe("radio-Geraetakte: die Loeschflaeche und die Warnung aus V-L6", () => {
  it("warnt VOR dem Loeschen und nennt den Entleiher", async () => {
    /*
     * ⛔ BETREIBERENTSCHEIDUNG **V-L6** vom 2026-08-24 (`progress.md`, Abschnitt „✅ V-L6"),
     * Ausformung 1: „Die Warnung steht VOR dem Loeschen, als Bestaetigungsschritt — sonst ist
     * sie keine Warnung, sondern eine Meldung ueber etwas bereits Geschehenes. Sie NENNT DEN
     * ENTLEIHER und sagt, dass die Leihe beim Loeschen als zurueckgegeben gebucht wird."
     *
     * ⚠️ SIE ERSETZT DIE ABLEHNUNG, DIE DER BRIEF NOCH SCHREIBT (`briefs/V14.md:99-101`,
     * `planteil4/briefs/KOPF.md:378`) — das Ledger ueberholt den Plan (Vorabscan-Fund F2).
     * ⛔ DER PLANTEIL STEHT IM PFAD (Ruling R-V3-1, Auflage 3): jeder Planteil fuehrt einen
     * eigenen `briefs/KOPF.md`, und `KOPF.md:N` allein trifft in jedem eine andere Zeile.
     */
    await mount(<GeraetLoeschen geraetId="g-1" offeneLeiheEntleiher="Anna Beispiel" />);
    /*
     * ⛔ ANTD RENDERT DEN `Popconfirm` DURCH EIN PORTAL nach `document.body` — der Inhalt ist
     * ein GESCHWISTER des Mount-Wirts, kein Nachfahre (`qr/_lib/test-dom.tsx:174-186`).
     * Und er entsteht erst beim Oeffnen: DAS ist der Bestaetigungsschritt, den V-L6 verlangt.
     */
    await click('[data-rolle="radio-loeschen-knopf"]');
    const warnung = queryPortal('[data-rolle="radio-loeschen-warnung"]').textContent ?? "";
    expect(warnung, "die Warnung nennt den Entleiher nicht").toContain("Anna Beispiel");
    expect(warnung, "die Warnung sagt nicht, was mit der Leihe geschieht").toMatch(
      /zur(ü|ue)ckgegeben/,
    );
    expect(loeschenMock, "die Warnung darf nichts ausloesen").not.toHaveBeenCalled();
  });

  it("ohne offene Leihe steht keine Warnung", async () => {
    /* Die Gegenprobe: eine Warnung, die immer da steht, ist keine. */
    await mount(<GeraetLoeschen geraetId="g-1" offeneLeiheEntleiher={null} />);
    expect(exists('[data-rolle="radio-loeschen-knopf"]'), "der Knopf wird versteckt").toBe(true);
    await click('[data-rolle="radio-loeschen-knopf"]');
    expect(existsPortal('[data-rolle="radio-loeschen-warnung"]')).toBe(false);
  });

  it("die Loeschflaeche steht nur fuer die Admin-Stufe im Markup der Seite", () => {
    /*
     * `DeviceDetailDrawer.tsx:111` (`{isAdmin && …}`), Rechtetafel `Spec:4444-4454`
     * („Geraet anlegen / loeschen | ja | **nein**"). ⛔ DIE SPERRE IST DIE ACTION
     * (`geraetLoeschenAction` ruft `requireRadioAdmin()` als erste Anweisung); dies hier ist
     * die ANZEIGE-Entscheidung — aber eine, die kein anderer Waechter dieses Wegs liest.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle, "die Rollenableitung der Seite").toMatch(/const istAdmin = rolle === "admin";/);

    /*
     * ⚠️ DIESER FALL IST IN DRK-454 AUFGEWEITET WORDEN, UND DIE AUFWEITUNG IST BEGRENZT.
     * Bis dahin stand hier `/istAdmin && \(\s*<GeraetLoeschen/` — die Insel musste dem
     * `&& (` UNMITTELBAR folgen. Seit die Akte ihre Inseln auf je eine `Card` setzt, steht
     * dazwischen eine Huelle, und der Fall wurde rot, ohne dass die ZUSAGE gebrochen war:
     * die Loeschflaeche hing weiter an derselben Rollenbedingung. Eine Zusicherung, die die
     * SCHACHTELUNG mitmisst statt der Aussage, faellt bei jeder Gestaltungsaenderung.
     *
     * ⛔ ABER NICHT AUF „steht irgendwo dahinter" AUFGEWEITET: zwischen Bedingung und Insel
     * duerfen nur OEFFNENDE `div`/`Card` stehen — ein `)}` dazwischen faellt durch, und genau
     * das ist der Fall, der zaehlt (jede Updater-Person saehe sonst den Loeschknopf). GEMESSEN,
     * nicht gefolgert: die Insel versuchsweise hinter den Rollenzweig geschoben, dieser Fall
     * **1 rot** („expected 'istAdmin && (\\n <div className…' to match …"); die Sonde ist
     * zurueckgenommen.
     * ⛔ UND GENAU EINMAL: eine zweite, ungeschuetzte `<GeraetLoeschen />` weiter unten faenge
     * eine Ortspruefung am ersten Treffer nicht.
     */
    expect(
      quelle.match(/<GeraetLoeschen\b/g) ?? [],
      "die Loeschflaeche steht nicht genau einmal auf der Seite",
    ).toHaveLength(1);
    const abBedingung = quelle.slice(quelle.indexOf("istAdmin && ("));
    expect(
      abBedingung.slice(0, abBedingung.indexOf("<GeraetLoeschen")),
      "die Loeschflaeche haengt an keiner Rollenbedingung",
    ).toMatch(/^istAdmin && \(\s*(?:<(?:div|Card)\b[^>]*>\s*)*$/);
  });
});

describe("radio-Geraetakte: die Bauform der Insel", () => {
  it("die drei Dateien der Insel tragen use client als erste Zeile", () => {
    /*
     * ⛔ FALLE 1 (Bauform-Zulaessigkeitstafel Nr. 3): `DeviceFields.tsx` ist 194 Zeilen fast
     * ausschliesslich `Form.Item` — **21 gerenderte, davon 20 benannte**. Compound-Zugriff in
     * einer Server Component ist HTTP 500, und typecheck, lint und build saehen nichts.
     * Dieselbe Lage bei `Input.TextArea` (`:178`, `:187`) und `Space.Compact`
     * (`UpdateNotePanel.tsx:37`).
     *
     * ⛔ DIE MENGE WIRD GEFUNDEN, NICHT AUFGEZAEHLT (R-V11-1).
     */
    const gefunden = inselDateien();
    expect(gefunden, "eine Datei ist dazugekommen oder verschwunden").toEqual(INSEL_SOLL);
    for (const datei of gefunden) {
      const quelle = readFileSync(`${INSEL_ORDNER}/${datei}`, "utf8");
      expect(quelle.trimStart().split("\n")[0]!.trim(), `${datei}: keine Direktive`).toMatch(
        /^["']use client["'];?$/,
      );
    }
  });

  it("keine Datei der Insel zieht _db/ oder drizzle-orm in den Browser", () => {
    /*
     * ⛔ DER FEHLER WAR IN V13 EINMAL GEBAUT, und alle fuenf Tore blieben gruen
     * (`.superpowers/sdd/planteil4/BERICHT-V13.md`): eine Insel-Datei las einen WERT aus
     * `_lib/lesepfade/geraete.ts`, und jene Datei importiert `drizzle-orm` und `_db/schema` als
     * Werte. Die Regel steht im Modul woertlich (`_lib/csv/klassifizieren.ts:6-9`): „ein
     * Wertimport aus `_db/` zoege Drizzle und `better-sqlite3` ins Browser-Bundle, und weder
     * `typecheck` noch `lint` noch `build` saehen es."
     *
     * ⛔ HIER IST DIE GEFAHR NAMENTLICH: `_lib/lesepfade/ereignisse.ts` (die Etikettenliste aus
     * F11) und `_lib/lesepfade/geraete.ts` (der Typ `GeraetFormWerte`) duerfen NUR als
     * `import type` vorkommen — und ein `import type` ist eine EIGENE Anweisung, kein `type`
     * in einer gemischten Klammer.
     *
     * ⛔ ER FOLGT DEM IMPORTGRAPHEN, ER LIEST NICHT NUR DIE DREI DATEIEN (Ruling R-V11-3: „Ein
     * Gegen-`grep` mit Dateiliste prueft die Liste, nicht die Klasse").
     *
     * ⚠️ ER IST DIE UNTERGRENZE, NICHT DER BEWEIS: keine dynamischen Importe, kein
     * Nicht-Relativpfad ausser den vier verbotenen Namen, kein Seiteneffekt-Import. Was das
     * Bundle wirklich enthaelt, zeigt erst `pnpm build` (V23).
     */
    const gefunden = inselDateien();
    expect(gefunden, "eine Datei ist dazugekommen oder verschwunden").toEqual(INSEL_SOLL);
    const WURZELN = gefunden.map((datei) => `${INSEL_ORDNER}/${datei}`);

    /** Ein `import`/`export … from` mit seiner Typ-Markierung und seinem Modulpfad. */
    const BEZUG = /\b(?:import|export)\s+(type\s+)?([^;]*?)\s*from\s*["']([^"']+)["']/g;

    function aufloesen(vonDatei: string, spezifizierer: string): string | null {
      if (!spezifizierer.startsWith(".")) return null;
      const basis = normalize(join(dirname(vonDatei), spezifizierer));
      for (const kandidat of [`${basis}.ts`, `${basis}.tsx`, join(basis, "index.ts")]) {
        if (existsSync(kandidat)) return kandidat;
      }
      return null;
    }

    const gesehen = new Set<string>(WURZELN);
    const offen = [...WURZELN];
    const verstoesse: string[] = [];

    /*
     * ⛔ AN EINER `"use server"`-DATEI ENDET DER GRAPH, UND DAS IST DIE GRENZE SELBST: Next
     * ersetzt den Import durch eine Referenz, die Datei wird nie ins Client-Bundle kopiert.
     * Ohne diese Zeile waere der Fall rot-by-construction, sobald eine Insel eine Action ruft.
     */
    const istServerModul = (datei: string): boolean =>
      /^["']use server["'];?$/.test(readFileSync(datei, "utf8").trimStart().split("\n")[0]!.trim());

    while (offen.length > 0) {
      const datei = offen.pop()!;
      if (istServerModul(datei)) continue;
      const quelle = ohneKommentare(readFileSync(datei, "utf8"));
      for (const treffer of quelle.matchAll(BEZUG)) {
        const nurTyp = treffer[1] !== undefined;
        const spezifizierer = treffer[3]!;
        if (nurTyp) continue;
        if (/^(?:drizzle-orm|node:|better-sqlite3)(?:\/|$)|^node:/.test(spezifizierer)) {
          verstoesse.push(`${datei}: Wertimport von ${spezifizierer}`);
          continue;
        }
        const ziel = aufloesen(datei, spezifizierer);
        if (ziel === null) continue;
        if (/[/\\]_db[/\\]/.test(ziel)) {
          verstoesse.push(`${datei}: Wertimport aus _db/ (${spezifizierer})`);
          continue;
        }
        if (!gesehen.has(ziel)) {
          gesehen.add(ziel);
          offen.push(ziel);
        }
      }
    }

    /*
     * ⛔ DIE UNTERGRENZE DES WALKERS (Ruling R-V11-1, Auflage 1): ohne sie waere `toEqual([])`
     * ueber einer Menge von drei Wurzeln gruen, auch wenn die Aufloesung gar nichts findet.
     * Gemessen am 2026-08-25 mit DIESEM Walker: **7** Module — die drei Wurzeln,
     * `_lib/rollen.ts`, `_lib/geraeteFelder.ts`, `_lib/csv/spalten.ts` und `admin/actions.ts`
     * als Graphgrenze. Die Untergrenze ist bewusst KEINE exakte Zahl.
     */
    expect(gesehen.size, "der Walker ist dem Importgraphen nicht gefolgt").toBeGreaterThanOrEqual(7);
    expect(verstoesse).toEqual([]);
  });

  it("die Seite traegt den Riegel der Verwaltungs-Stufe und antwortet mit notFound", () => {
    /*
     * ⛔ `Spec:4371`: die Geraeteakte ist eine der Flaechen, die auch eine Updater-Person sieht
     * (`Spec:4444-4454`). `riegel.test.ts` faengt eine faelschlich ANGEHOBENE Seite im
     * `(arbeit)`-Zweig strukturell NICHT — die ODER-Klausel dort laesst beide Namen zu
     * (`riegel.test.ts:253-262`). Diese Zeile ist der einzige Waechter dagegen.
     *
     * ⛔ UND EIN FEHLENDES GERAET IST `notFound()`, NICHT EINE FEHLERSEITE
     * (`radio-admin/server/src/routes/devices.ts:84`, `_lib/lesepfade/geraete.ts:708-732`).
     *
     * ⛔ Ueber `ohneKommentare`: der Kopfkommentar der Seite nennt beide Riegelnamen, um die
     * Stufenwahl zu begruenden.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle).toMatch(/await requireRadioVerwaltung\(\)/);
    expect(quelle, "auf die Admin-Stufe angehoben — jede Updater-Person bekaeme 404").not.toMatch(
      /\brequireRadioAdmin\s*\(/,
    );
    expect(quelle, "ein fehlendes Geraet endet nicht in notFound()").toMatch(/notFound\(\)/);
  });

  it("die Seite reicht KEINE Funktion und KEIN Date ueber die Grenze", () => {
    /*
     * Bauform-Zulaessigkeitstafel Nr. 6 und 7 (`Spec:4495-4497`, `Spec:4536-4539`): ueber die
     * Insel-Grenze gehen nur serialisierbare, VORFORMATIERTE Werte. Eine Server Action wird
     * DIREKT importiert, nie durchgereicht.
     */
    /*
     * ⛔ DIE MUSTER ZIELEN AUF DIE KLASSE, NICHT AUF EINE SCHREIBWEISE (Review-Fund 6): die
     * Tafel verbietet JEDE Server Action und JEDES `Date` ueber die Grenze. Ein Muster, das nur
     * `=\{…Action\}` faengt, liesse `aktion={geraetAendernAction}` und
     * `onDelete={() => geraetLoeschenAction(id)}` durch; eines, das nur `=\{new Date\(` faengt,
     * liesse `const jetzt = new Date(); … wann={jetzt}` durch.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle, "eine Action als Prop").not.toMatch(/=\{[^}]*Action\b/);
    expect(quelle, "eine Pfeilfunktion als Prop").not.toMatch(/=\{[^}]*=>/);
    expect(quelle, "ein Date in der Seite").not.toMatch(/\bnew Date\(/);
  });

  it("die Versionsliste erreicht die Insel", () => {
    /*
     * ⛔ DER WAECHTER UEBER DEM VIERTEN PROP. `versionen` steht ueber `Spec:4508` hinaus, weil
     * der Bestand das Feld „Letztes Update" an einen `Combobox allowCreate` ueber
     * `useSoftwareVersions()` bindet (`DeviceFields.tsx:152-160`) und ein ersatzloses
     * Weglassen ein stiller Verlust an einem Feld waere. ⛔ Genau deshalb schuldet die
     * Wiederherstellung ihren eigenen Fall: ein weggefallenes `versionen={versionen}` oder
     * eine leere Liste waere sonst eine Mutation ohne Waechter — Ruling **R-V11-1**.
     *
     * ⛔ BEIDE HAELFTEN: die Quelle der Liste (V5) UND ihr Weg ueber die Grenze.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle, "die Liste wird gar nicht erst gelesen").toMatch(/versionenMitGeraetezahl\(db\)/);
    expect(quelle, "die Versionsliste erreicht die Insel nicht").toMatch(/versionen=\{versionen\}/);

    const insel = ohneKommentare(readFileSync(QUELLE_FORMULAR, "utf8"));
    expect(insel, "die Insel bietet die Versionen nicht an").toMatch(
      /options=\{versionen\.map\(/,
    );
  });

  it("der Seitenkopf traegt den Zustand, die Herkunft und die Hiorg-Regel", () => {
    /*
     * ⛔ DER NACHFOLGER VON „die Kopfdaten tragen die fuenf Alt-Felder" (DRK-462). Bis dahin
     * mass dieser Fall fuenf `<KopfZeile etikett="…">` auf einer eigenen Lesekarte, 1:1 aus
     * `DeviceDetailDrawer.tsx:77-102`. Die Karte ist weg, und der Grund steht in `page.tsx`
     * mit der Zahl: DREI ihrer fuenf Zeilen — Hiorg-ID, Ausleihbar, Zuletzt aktualisiert —
     * wiederholten ein Eingabefeld desselben Bildschirms, 400 px weiter unten.
     *
     * ⛔ WAS DER FALL WEITERHIN HAELT, IST DIE ZUSAGE UND NICHT DIE BAUFORM: kein Wert, den
     * die alte Karte trug, darf beim Umbau still verschwinden. Deshalb wird jeder der fuenf
     * einzeln benannt — vier als Zustandsmarke, einer in der Herkunftszeile.
     *
     * ⛔ DIE SEITE IST EINE SERVER COMPONENT UND LAESST SICH HIER NICHT MOUNTEN (`getDb`,
     * `requireRadioVerwaltung`, `next/headers`); gemessen wird die Quelle. ⚠️ Das ist die
     * Untergrenze, nicht der Beweis — den fuehrt der echte Abruf
     * (`e2e/radio-verwaltung.spec.ts`, Fall 3).
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));

    /*
     * ⛔ DIE VIER ZUSTANDSMARKEN, JEDE AN IHREM GRIFF. Ein `data-rolle` und nicht ein Text:
     * die Hausregel verbietet einen Umlaut im Anker, und die Texte der Marken sind Freitext
     * aus der Datenbank (`status`) oder wandern mit dem Wortlaut (`Nicht ausleihbar`).
     * ⛔ `radio-update-stand` IST WORTGLEICH DER GRIFF, DEN DER ANZEIGE-SLOT IM FORMULAR TRUG:
     * `e2e/radio-verwaltung.spec.ts` Fall 3 haengt daran, und ein umbenannter Griff waere dort
     * ein gruener Lauf auf einer Flaeche, die nichts mehr zeigt.
     */
    for (const griff of [
      "radio-marke-status",
      "radio-update-stand",
      "radio-marke-ausleihbar",
      "radio-marke-verliehen",
    ]) {
      expect(quelle, `die Zustandsmarke ${griff} fehlt`).toMatch(
        new RegExp(`data-rolle="${griff}"`),
      );
    }

    /*
     * ⛔ DER STATUS WIRD NUR GEZEIGT, WENN ER GESETZT IST: `zuZeile` faltet die nullable
     * Spalte auf die LEERE Zeichenkette (`_lib/lesepfade/geraete.ts`, `status: d.status ?? ""`),
     * und eine leere Marke waere ein farbiger Fleck ohne Aussage.
     */
    // Seit IDA-383 steht der Status immer, mit Etikett; leer heißt einsatzbereit (`statusText`).
    expect(quelle, "der Status trägt kein Etikett").toMatch(/`Status: \$\{statusText\(akte\.status\)\}`/);
    expect(quelle, "der Status ist nicht nach Einsatzbereitschaft gefärbt").toMatch(
      /BEREITSCHAFT_TON\[einsatzbereitschaftAus\(akte\.status\)\]/,
    );
    expect(quelle, "die Leihe heißt nicht „ausgeliehen von“").toMatch(/`ausgeliehen von \$\{/);
    expect(quelle, "der Rückweg zur Liste fehlt").toMatch(/<Rueckweg titel="Geräte" href="\/admin\/geraete" \/>/);

    /*
     * ⛔ DIE ABWEICHUNGSMARKE HAENGT WEITER AN `updateAnmerkung` (`DeviceDetailDrawer.tsx:95-101`)
     * — die fuenfte der alten Kopfzeilen, und die einzige, die schon dort bedingt war.
     */
    expect(quelle, "die Abweichungsmarke steht auch ohne gemeldete Abweichung").toMatch(
      /akte\.updateAnmerkung && \(/,
    );

    /*
     * ⛔ DIE OFFENE LEIHE KOSTET KEINE ZWEITE ABFRAGE: `offeneLeiheZuGeraet` wird fuer die
     * Loeschwarnung ohnehin geladen. Der Anker haelt genau das fest — wer die Marke spaeter
     * aus einem eigenen Lesepfad speist, sieht hier, dass es einen gab.
     */
    expect(quelle, "die Leihmarke haengt nicht an der bereits geladenen Leihe").toMatch(
      /offeneLeihe !== null && \(/,
    );

    /*
     * ⛔ DIE RUECKFALLKETTE DES TITELS KOMMT SEIT DRK-455 AUS `_lib/geraetTitel.ts`, dieselbe
     * wie auf der Aenderungshistorie. `||` statt `??` und die ISSI-Bedingung prueft dort
     * `_lib/geraetTitel.test.ts` am Verhalten — hier steht nur, dass die Akte sie auch nutzt.
     */
    expect(quelle, "die Akte fuehrt die Titelkette wieder selbst").toMatch(
      /const \{ titel, issiNeben \} = geraetTitel\(akte\)/,
    );

    /*
     * ⛔ DIE ISSI STEHT NEBEN DEM TITEL — UND NUR DANN, WENN SIE NICHT SCHON DER TITEL IST.
     * Der Bestand setzte sie in Klammern dahinter (`DeviceDetailDrawer.tsx:61`); seit DRK-462
     * ist sie eine eigene, gedaempfte Nebenangabe. ⛔ OHNE DIE BEDINGUNG TRUEGE EIN GERAET OHNE
     * RUFNAME UND OHNE OPTA — der Seed fuehrt eines, `g-8` — SEINE NUMMER ZWEIMAL
     * NEBENEINANDER, und kein Tor faellt.
     */
    expect(quelle, "die ISSI steht auch dann daneben, wenn sie der Titel ist").toMatch(
      /issiNeben !== null && /,
    );

    /*
     * ⛔ DIE ZWEI ZEITANGABEN SIND AN IHREN WERT GEBUNDEN, NICHT NUR AN IHREN NAMEN
     * (Review-Fund 2). Der Kopfkommentar der Seite warnt genau davor: „Wer sie nach ihren
     * NAMEN bindet, vertauscht beide Zeilen auf einmal, und kein Tor faellt." Gemessen: ein
     * Tausch der beiden Ausdruecke war vor dieser Zusicherung **0 rot**.
     *
     * ⛔ IN DER HERKUNFTSZEILE STEHT DER ZEITPUNKT DER DATENSATZAENDERUNG, und der aufgeloeste
     * Name gehoert 1:1 dahinter (`DeviceDetailDrawer.tsx:89-94`). ⛔ DER GEPFLEGTE UPDATE-TAG
     * (`letztesUpdateText`) STEHT NICHT MEHR AUF DIESER SEITE: er ist ein FELD des Formulars
     * (`lastUpdatedAt`), und genau seine Doppelung war der Befund von DRK-462. Der zweite
     * Anker haelt ihn draussen — ohne ihn kaeme er beim naechsten Umbau still zurueck.
     */
    expect(
      quelle,
      "der Zeitpunkt der Datensatzaenderung traegt nicht den aufgeloesten Namen",
    ).toMatch(/\{akte\.zuletztAktualisiertText\}\s*\n\s*\{akte\.geaendertVonName/);
    expect(
      quelle,
      "der gepflegte Update-Tag steht wieder im Seitenkopf — er ist ein Formularfeld",
    ).not.toMatch(/letztesUpdateText/);

    /*
     * ⛔ UND DIE HIORG-REGEL 1:1 (`DeviceDetailDrawer.tsx:28-40`): Link nur bei `http://` oder
     * `https://`, sonst Text — inklusive `target="_blank" rel="noreferrer"`. Ohne `noreferrer`
     * traegt der Abruf der fremden Seite die Adresse dieser Verwaltungsflaeche im Referer.
     *
     * ⛔ BEIDE ZWEIGE, NICHT NUR EINER (Review-Fund 3): gemessen liess sich mit nur dem
     * `https`-Anker der `http`-Zweig ersatzlos streichen, ohne dass ein Fall rot wurde. Zwei
     * Anker statt eines Musters ueber die ganze Bedingung, damit eine reine Umformatierung
     * nicht falsch-rot wird.
     */
    expect(quelle, "der Hiorg-Link entsteht nicht bei https").toMatch(/startsWith\("https:\/\/"\)/);
    expect(quelle, "der Hiorg-Link entsteht nicht bei http").toMatch(/startsWith\("http:\/\/"\)/);
    expect(quelle, "der Hiorg-Link ohne noreferrer").toMatch(/rel="noreferrer"/);

    /*
     * ⛔ UND DIE HIORG-ANGABE STEHT NUR, WENN SIE GESETZT IST. In einer TABELLE mit festen
     * Zeilen ist der Gedankenstrich richtig — er haelt die Spalte; in der FLIESSENDEN
     * Herkunftszeile ist „Hiorg-ID —" eine Angabe ohne Inhalt (gemessen an `g-5`, das keine
     * traegt). ⚠️ `HiorgWert` BEHAELT SEINEN GEDANKENSTRICH TROTZDEM: die Funktion ist 1:1 aus
     * dem Bestand und wird hier nur nicht mehr mit einem Leerwert gerufen.
     */
    expect(quelle, "die Hiorg-Angabe steht auch ohne eingetragenen Wert").toMatch(
      /akte\.hiorgId && \(/,
    );
  });

  it("der Textlink auf die Aenderungshistorie steht, in der aeusseren Pfadform", () => {
    /*
     * ⚠️ DIESER FALL IST IN V15 UMGEKEHRT WORDEN, und die Umkehr ist die Aussage. Solange die
     * Zielseite fehlte, hielt er die Stelle FREI („⛔ ein Link auf eine 404 ist schlimmer als
     * kein Link", `briefs/V14.md:33-36`, Vorbild `qr/layout.tsx:16-18`) und verlangte, dass
     * der ⬜-Vermerk den Nachfolger NAMENTLICH nennt. V15 hat
     * `admin/(arbeit)/geraete/[id]/ereignisse/page.tsx` gebaut; ⛔ der Vermerk ist damit
     * eingeloest, und derselbe Fall bewacht jetzt den Link.
     *
     * ⛔ DER LINK IST DIE EINZIGE VERBINDUNG ZUR FLAECHE: `_lib/nav.ts` fuehrt keinen
     * Menuepunkt „Ereignisse" (`radioNav`), und `Spec:4774` benennt genau diesen Weg. Faellt
     * er weg, ist die Seite gebaut und unerreichbar — bei gruenem typecheck, lint und build.
     *
     * ⛔ KEIN REITER (`Spec:4775-4776`): „nicht als Reiter, weil `Tabs` eine Insel erzwingen
     * wuerde, die die Detailseite sonst nicht braucht" — und `Tabs` waere in dieser Server
     * Component ausserdem Falle 1.
     *
     * ⛔ DIE AEUSSERE PFADFORM, NICHT DIE INNERE: ein `href="/m/radio/admin/..."` fuehrte auf
     * dem Verwaltungshost auf `/m/radio/m/radio/...` — 404, gemessen in
     * `_lib/nav.test.ts:134-152`, und typecheck wie lint bleiben gruen.
     */
    const quelle = ohneKommentare(readFileSync(QUELLE_SEITE, "utf8"));
    expect(quelle, "der Textlink auf die Aenderungshistorie fehlt").toMatch(
      /href=\{`\/admin\/geraete\/\$\{akte\.id\}\/ereignisse`\}/,
    );
    expect(quelle, "die Historie steht als Reiter statt als Textlink (Spec:4775-4776)").not.toMatch(
      /<Tabs\b/,
    );
    expect(quelle, "innere Pfadform im href — sie gehoert allein revalidatePath").not.toMatch(
      /href=\{?["'`]?\/m\/radio/,
    );
  });
});

describe("radio-Geraetakte: Entwurf auf dem Geraet (IDA-358)", () => {
  const formular = (teil: Partial<GeraetFormWerte> = {}) => mount(
    <GeraetFormular geraet={werte(teil)} rolle="admin" vorschlaege={LEERE_VORSCHLAEGE} versionen={["FW 1", "FW 2"]} />,
  );

  // Der Serverstand steht im Schluessel (Review zu #502): ein Entwurf gilt nur gegen den Stand, gegen den getippt wurde.
  const schluessel = (teil: Partial<GeraetFormWerte> = {}) => `radio:geraet:g-1:${fingerabdruck({ ...werte(teil), updateNote: null })}`;

  it("eine ungespeicherte Eingabe uebersteht ein Neuladen, die Update-Anmerkung nicht", async () => {
    await formular();
    await fill("#tei", "TEI-4711");
    await fill("#updateNote", "nicht ablegen");
    expect(ladeEntwurf<Record<string, unknown>>(schluessel())?.stand).toHaveProperty("tei", "TEI-4711");
    expect(ladeEntwurf<Record<string, unknown>>(schluessel())?.stand).not.toHaveProperty("updateNote");
    await unmount();
    await formular();
    expect(document.querySelector<HTMLInputElement>("#tei")!.value).toBe("TEI-4711");
    expect(document.querySelector("[data-rolle='entwurf-hinweis']")?.textContent).toContain("Eingaben wiederhergestellt.");
  });

  it("hat sich der Serverstand inzwischen geaendert, kommt der alte Entwurf nicht zurueck", async () => {
    await formular();
    await fill("#tei", "TEI-4711");
    await unmount();
    await formular({ rufname: "von jemand anderem" });
    expect(document.querySelector<HTMLInputElement>("#tei")!.value).not.toBe("TEI-4711");
  });

  it("eine inzwischen fortgeschriebene Update-Anmerkung laesst den Entwurf stehen", async () => {
    await formular();
    await fill("#tei", "TEI-4711");
    await unmount();
    await formular({ updateNote: "spaeter angehaengt" });
    expect(document.querySelector<HTMLInputElement>("#tei")!.value).toBe("TEI-4711");
  });

  it("nach bestaetigtem Speichern ist der Entwurf geloescht, die Werte bleiben stehen", async () => {
    aendernMock.mockResolvedValue({ ok: true });
    await formular();
    await fill("#tei", "TEI-4711");
    expect(ladeEntwurf(schluessel())).not.toBeNull();
    await click('[data-rolle="radio-formular-speichern"]');
    expect(ladeEntwurf(schluessel())).toBeNull();
    expect(document.querySelector<HTMLInputElement>("#tei")!.value).toBe("TEI-4711");
  });
});

describe("radio-Geraetakte: das Formular im DOM", () => {
  it("rendert die fuenf Abschnitte und ruft die Action mit dem Diff", async () => {
    /*
     * ⛔ DIE FUENF ABSCHNITTE SIND DIE `Divider` DES BESTANDS (`DeviceFields.tsx:56`, `:91`,
     * `:119`, `:149`, `:174`): Identitaet · Geraet · Einsatz · Update · Bemerkung. Ein
     * verlorener Abschnitt faellt sonst nirgends auf — die Felder stuenden weiter da, nur ohne
     * Gliederung.
     *
     * ⚠️ DER DIFF-WEG WIRD HIER AM ECHTEN FORMULAR GEFAHREN, damit `baueGeaenderteFelder` nicht
     * nur als reine Funktion gruen ist, sondern auch verdrahtet.
     */
    aendernMock.mockResolvedValue({ ok: true });
    await mount(
      <GeraetFormular
        geraet={werte()}
        rolle="admin"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={["FW 1", "FW 2"]}
      />,
    );

    /*
     * ⛔ FUENF ABSCHNITTE, GEMESSEN AN IHREN TEXTEN — nicht mehr an `.ant-divider` (DRK-462).
     * Die Gliederung ist dieselbe; das Bauteil ist es nicht. Der Bestand setzte fuenf
     * `Divider titlePlacement="start"` (`DeviceFields.tsx:56`, `:91`, `:119`, `:149`, `:174`),
     * und gemessen kostete jeder 25 px Hoehe plus zweimal 16 px Abstand — 285 px allein fuer
     * Ueberschriften auf einer Seite von 2359 px. Die Abstaende waren nicht zu kuerzen, ohne
     * gegen antds eigenes CSS zu schreiben (Falle 5), also traegt sie jetzt eigenes Markup.
     *
     * ⛔ UEBER DAS ELEMENT UND NICHT UEBER EINE KLASSE DES CSS-MODULS: ein Modulname ist zur
     * Laufzeit gehasht, und `.formAbschnitt` stuende so in keinem Selektor. Die Ueberschrift
     * misst ausserdem die ZUSAGE — die fuenf Abschnitte sind eine Gliederung, die eine
     * Vorleseanwendung ansagen koennen muss —, und nicht die Schreibweise des Markups.
     *
     * ⛔ DIE STUFE WIRD MITGEMESSEN, UND SIE IST `<h2>`: `Card title=` rendert eine `div` und
     * besetzt die zweite Stufe NICHT, ein `<h3>` liesse zwischen dem `<h1>` der Seite und den
     * Abschnitten also eine Stufe aus. Ein `<strong>` saehe gleich aus und haette gar keine
     * Rolle. Die Begruendung samt Hausvorbild steht an `Abschnitt` in `GeraetFormular.tsx`.
     */
    const abschnitte = Array.from(document.querySelectorAll("h2")).map((el) =>
      (el.textContent ?? "").trim(),
    );
    expect(abschnitte.length, "fuenf Abschnitte").toBe(5);
    expect(
      abschnitte.every((text) => text !== ""),
      "ein Abschnittskopf traegt keinen Text",
    ).toBe(true);
    expect(new Set(abschnitte).size, "zwei Abschnitte heissen gleich").toBe(5);
    /*
     * ⛔ GEFUELLT WIRD EIN SCHLICHTES `Input` (`tei`), NICHT EIN VORSCHLAGSFELD: antds
     * `AutoComplete` ist ein `Select` im Combobox-Modus (`_ui/EntleiherFeld.tsx:39-41`), und
     * ein getippter Text landet dort im Suchzustand, nicht im Formularwert. Der Fall pruefte
     * sonst das Zeichenpaket statt dieser Flaeche.
     */
    await fill("#tei", "TEI-4711");
    await click('[data-rolle="radio-formular-speichern"]');
    expect(aendernMock).toHaveBeenCalledWith("g-1", { tei: "TEI-4711" });
  });

  it("zeigt bei ok:false den Satz DER ACTION", async () => {
    aendernMock.mockResolvedValue({ ok: false, fehler: "Nicht gespeichert." });
    await mount(
      <GeraetFormular
        geraet={werte()}
        rolle="admin"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );
    await fill("#tei", "TEI-4711");
    await click('[data-rolle="radio-formular-speichern"]');
    expect(query('[data-rolle="radio-formular-fehler"]').textContent).toBe("Nicht gespeichert.");
  });

  it("stellt einen Satz zur ISSI an das Feld (IDA-537)", async () => {
    aendernMock.mockResolvedValue({ ok: false, fehler: "Diese ISSI ist schon bei einem anderen Gerät eingetragen.", feld: "issi" });
    await mount(
      <GeraetFormular geraet={werte()} rolle="admin" vorschlaege={LEERE_VORSCHLAEGE} versionen={[]} />,
    );
    await fill("#issi", "1000099");
    await click('[data-rolle="radio-formular-speichern"]');
    expect(query("#issi").getAttribute("aria-invalid")).toBe("true");
    await vi.waitFor(() => expect(query(".ant-form-item-explain").textContent).toBe("Diese ISSI ist schon bei einem anderen Gerät eingetragen."));
    expect(document.activeElement).toBe(query("#issi"));
  });

  it("eine angehaengte Anmerkung ueberlebt ein spaeteres Speichern des Formulars", async () => {
    /*
     * ⛔ DER STILLE DATENVERLUST AUF EINER APPEND-ONLY-SPALTE (`_db/schema.ts:56-59`),
     * Review-Fund 1. Der Weg entsteht erst in der Suite: der Bestand rendert das ganze Panel
     * fuer Admins gar nicht (`DeviceDetailDrawer.tsx:109`, `{!isAdmin && <UpdateNotePanel …>}`),
     * hier steht das Eingabefeld fuer BEIDE Stufen (`briefs/V14.md:92-96`). Haengt eine
     * Admin-Person ueber `NotizFeld` an und speichert DANACH das Formular, ohne die Seite
     * dazwischen neu zu laden, dann traegt das Formular noch den ALTEN Wert — antds `Form`
     * uebernimmt geaenderte `initialValues` bei einem Neu-Rendern NICHT —, und
     * `baueGeaenderteFelder` macht daraus einen Patcheintrag, den der Server fuer die
     * Admin-Stufe ungefiltert schreibt (`_lib/rollen.ts:105`, `admin/actions.ts:546`).
     *
     * ⛔ GEMESSEN WIRD DER UEBERGANG, NICHT ZWEI GETRENNTE BAEUME: `rerender`
     * (`qr/_lib/test-dom.tsx:69-75`) rendert denselben Wurzelknoten erneut — ein zweites
     * `mount` waere ein frischer Baum und ueberspraenge genau den Uebergang, um den es geht.
     *
     * ⚠️ WAS DER UEBERGANG NACHSTELLT: `notizAnfuegenAction` ruft `revalidatePath` auf genau
     * diese Seite (`admin/actions.ts:689`), und die Seite reicht das frische `geraet` an die
     * Insel. ⛔ NICHT GEMESSEN IST, OB NEXT DIE INSEL DABEI AN ORT UND STELLE NEU RENDERT
     * ODER SIE NEU AUFBAUT — ⬜ Eigentuemer **V23**. Die Zusicherung hier traegt in BEIDEN
     * Faellen: baut Next neu auf, greifen die frischen `initialValues`; rendert er an Ort und
     * Stelle, greift der Abgleich in `GeraetFormular.tsx`.
     */
    aendernMock.mockResolvedValue({ ok: true });
    const vorher = werte({ updateNote: "[2026-08-01 Anna] ALT" });
    const nachher = werte({ updateNote: "[2026-08-01 Anna] ALT\n[2026-08-02 Anna] NEU" });
    await mount(
      <GeraetFormular
        geraet={vorher}
        rolle="admin"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );
    await rerender(
      <GeraetFormular
        geraet={nachher}
        rolle="admin"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );

    expect(
      query<HTMLTextAreaElement>("#updateNote").value,
      "das Feld steht noch auf dem Stand VOR dem Anhaengen",
    ).toBe(nachher.updateNote);

    await fill("#tei", "TEI-4711");
    await click('[data-rolle="radio-formular-speichern"]');
    expect(
      aendernMock,
      "das Speichern schreibt die angehaengte Zeile wieder weg",
    ).toHaveBeenCalledWith("g-1", { tei: "TEI-4711" });
  });

  it("ein Speichern durch die Updater-Stufe ruehrt die Anmerkung nicht an", async () => {
    /*
     * ⛔ DIE ANDERE HAELFTE VON FUND 1, UND SIE IST BISHER UNBEWACHT: der Fall „die
     * Update-Anmerkung fehlt im Formular, wenn die Rolle updater ist" ruft
     * `baueGeaenderteFelder` als REINE FUNKTION mit geloeschtem Schluessel. Ob antds Speicher
     * den Wert fuer eine Stufe, die das Feld nie rendert, trotzdem fuehrt und ueber `onFinish`
     * herausgibt, kann er strukturell nicht sehen — das misst nur ein echtes Formular.
     *
     * ⛔ DER ANGRIFFSPUNKT IST DERSELBE UEBERGANG: nach einem Anhaengen ueber `NotizFeld`
     * (`Spec:4448`, „Notiz anfuegen | ja | ja" fuer BEIDE Stufen) traegt der Speicher den alten
     * Text. Kein Feld dieser Stufe hat sich geaendert, also darf GAR NICHTS gesendet werden —
     * ein leerer Patch laeuft in `GeraetFormular.tsx` gar nicht erst los
     * (`DeviceEditForm.tsx:87-90`).
     */
    aendernMock.mockResolvedValue({ ok: true });
    const vorher = werte({ updateNote: "[2026-08-01 Anna] ALT" });
    const nachher = werte({ updateNote: "[2026-08-01 Anna] ALT\n[2026-08-02 Anna] NEU" });
    await mount(
      <GeraetFormular
        geraet={vorher}
        rolle="updater"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );
    expect(exists("#updateNote"), "das Feld steht fuer die Updater-Stufe im Markup").toBe(false);

    await rerender(
      <GeraetFormular
        geraet={nachher}
        rolle="updater"
        vorschlaege={LEERE_VORSCHLAEGE}
        versionen={[]}
      />,
    );
    await click('[data-rolle="radio-formular-speichern"]');
    expect(
      aendernMock,
      "die Updater-Stufe schickt die veraltete Anmerkung mit",
    ).not.toHaveBeenCalled();

    /*
     * ⛔ DIE GEGENPROBE, OHNE DIE DIE ZUSICHERUNG DARUEBER VAKUUM-GRUEN WAERE: ein Absendeweg,
     * der gar nicht laeuft, ruft die Action auch nicht. `softwareVersion` ist eines der drei
     * Felder der Updater-Stufe (`editable-fields.ts:3`), also offen — und der Patch traegt
     * danach GENAU dieses eine Feld.
     */
    await fill("#softwareVersion", "FW 9");
    await click('[data-rolle="radio-formular-speichern"]');
    expect(aendernMock).toHaveBeenCalledWith("g-1", { softwareVersion: "FW 9" });
  });
});

/**
 * Ein dayjs-Objekt aus einem Kalendertag — der Wert, den antds `DatePicker` liefert.
 *
 * ⛔ ER STEHT AM ENDE DER DATEI UND NICHT OBEN: `dayjs` ist ein WERTimport, und die Faelle
 * darueber sollen zeigen, dass die Umrechnung in `_lib/csv/spalten.ts` liegt und nicht hier.
 */
function dayjsAus(tag: string): FormularWerte["lastUpdatedAt"] {
  return dayjs(tag);
}
