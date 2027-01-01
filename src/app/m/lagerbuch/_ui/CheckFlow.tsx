"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Stepper } from "./Stepper";
import { HelferChip } from "./HelferChip";
import { LeerZustand } from "./LeerZustand";
import { Ikone } from "./ikonen";
import { CheckGeraetScan } from "./CheckGeraetScan";
import { checkAbschluss, type CheckAbschlussWert, type CheckScanTreffer } from "../_actions/check";
import { erneuereSitzung } from "../_actions/sitzung";
import { CODEFELD_LAENGE, CODEFELD_MUSTER, CODEFELD_PLATZHALTER } from "../_lib/tokenForm";
import {
  BZ_OHNE_FACH,
  bzSchluessel,
  checkNutzlast,
  zaehleAblaufende,
  geraetBeantwortet,
  geraetAuffaellig,
  type CheckZaehlung,
  type CheckGeraetAntwort,
} from "../_lib/checkNutzlast";
import { verfallStatus, type VerfallSchwellen } from "../_lib/domain/verfall";
import { druckHoechstBar, druckZuHoch, o2Status, o2VerfallStatus } from "../_lib/domain/o2";
import { auffaelligHoch, obergrenze, ueberschuss } from "../_lib/domain/sollBereich";
import { chargeText, ampelTon, o2VerfallText } from "../_lib/format";
import {
  dieseEinheit, einheitMeta, grossAmAnfang, inDerEinheit, inDieEinheit, MONAT_REGEX, ZUSTAENDE,
  type Einheitenart, type Zustand,
} from "../_lib/konstanten";
import {
  ANMELDUNG_TEXT, NETZ_TEXT_CHECK, darfKaertchenErneuern, type HelferGrund,
} from "../_lib/actionTypen";
import { plombenNummerNorm } from "../_lib/plombe";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { useEntwurfMeldung } from "@/core/entwurf/useEntwurfMeldung";
import { useOffenerVorgang } from "./offenerVorgang";
import { useUeberbestand } from "./useUeberbestand";
import { fachSatz, merkeNachCheck } from "../_lib/ueberbestand";
import { packungText } from "../_lib/packung";
import {
  holWeg, platzRang, platzText, vergleichePlatzRang, type HolPlaetze, type HolWeg, type PlatzRang,
} from "../_lib/domain/lagerplatz";
import { kastenAblauf, monatText, monatVon } from "../_lib/domain/kastenAblauf";
import { istErsteHilfeKasten } from "../_lib/domain/fahrzeugpruefung";
import { CheckSkizze } from "./CheckSkizze";
import { KleinerUmriss, type LagekarteFach } from "./Lagekarte";
import { UMRISS_LABEL, type Umriss } from "../_lib/domain/grundriss";
import { fachSchluessel } from "../_lib/domain/laufweg";
import { jeOrt, kurzName, OHNE_FACH, voller } from "../_lib/domain/taschen";
import s from "./helfer.module.css";

/**
 * DER FAHRZEUG-CHECK — §7.9.
 *
 * ⚠️ DIE EINE STRUKTURAENDERUNG (Falle 15, §7.9.1): DIESE KOMPONENTE KENNT NUR
 * NOCH EIN FAHRZEUG. Heute reicht `helfer/check/page.tsx` vier
 * `Object.fromEntries(fahrzeuge.map(...))`-Woerterbuecher KOMPLETT herein
 * (`CheckFlow.tsx:50-58`) — damit wandert bei JEDEM Helfer-Aufruf die
 * Soll-Bestueckung, Geraeteliste, Flaschenliste und Verfallslage DER GESAMTEN
 * ORGANISATION in den RSC-Payload: auf ein PRIVATES Telefon, in einer Sitzung
 * OHNE Konto (§3.4.5). Die vier Woerterbuecher und `preselect` entfallen; die
 * Fahrzeugwahl wird eine NAVIGATION (`_ui/FahrzeugWahl.tsx`, T80).
 *
 * ⚠️ DIE NUTZLAST WIRD NICHT HIER GEBAUT, sondern von `checkNutzlast`
 * (Teil 3, T43). Das Verfallsfeld im Zaehlschritt und die Live-Vorschau
 * „{n} laufen ab" sind laut §12.1 DIE EINZIGE Absicherung ihrer Fachlichkeit —
 * `actions/check.test.ts:229` beweist nur, dass der Server richtig zaehlt,
 * WENN der Wert ankommt.
 *
 * ⚠️ DIE AMPEL WIRD IM CLIENT GERECHNET, und das ist keine Zeitzonenfrage mehr
 * (§7.9.3): `verfallStatus` rechnet ueber `monatsEnde()` aus `_lib/zeit.ts` und
 * ist ZONENEXPLIZIT. Ob die Funktion im Browser oder im Container laeuft,
 * aendert das Ergebnis nicht mehr — Chip im Zaehlschritt und Zahl in der
 * Abschlussmeldung koennen KONSTRUKTIV nicht auseinanderfallen.
 */

export type CheckPos = {
  id: string;
  fachLabel: string;
  artikelId: string;
  artikelName: string;
  einheit: string;
  handlagerFach: string;
  soll: number;
  /** IDA-247: „OK bis", `null` = kein Bereich. Erst darueber ist es zu viel. */
  sollMax: number | null;
  fahrzeugBestand: number;
  handlagerBestand: number;
  /** IDA-445: „Dose" zu 50 — im Zählschritt steht dann „+1 Dose" neben dem Zähler. */
  packung?: { einheit: string; menge: number };
  /** IDA-476: Stammplatz und Nachfüllplatz; fehlt er, gilt das Lager-Fach wie vorher. */
  plaetze?: HolPlaetze;
};
/** IDA-411: `selbsttest` = der Check fragt „Selbsttest bestanden?" (C3, AED). */
export type CheckGeraet = {
  id: string; typ: "medizin" | "objekt"; name: string; selbsttest?: boolean;
  /** IDA-441: das Fach auf der Einheit; die Liste kommt schon im Laufweg sortiert. */
  fachLabel?: string | null;
  /** IDA-447: im Kurzcheck der Satz, warum das Gerät heute dran ist; im Vollcheck fehlt er. */
  grund?: string;
  /** IDA-461: „YYYY-MM-DD", nur bei einem Objekt; der Schritt „Fahrzeug" zeigt es am Erste-Hilfe-Kasten. */
  ablaufdatum?: string | null;
};
/** IDA-447: ein gescanntes Gerät einer anderen Einheit — es wird als „falsches Gerät“ gemeldet. */
type FremdesGeraet = { id: string; name: string; ort: string };
/** IDA-433: ein BZ-Gerät der Einheit; `fachLabel` `null` = kein Fach gepflegt. */
export type CheckBz = { id: string; name: string; fachLabel: string | null };
export type CheckFlasche = {
  id: string;
  name: string;
  /** IDA-441: das Fach auf der Einheit („O2 links“); die Liste kommt im Laufweg sortiert. */
  fachLabel?: string | null;
  nennfuelldruckBar: number;
  /**
   * % vom Nennfuelldruck, ab dem der Wechselhinweis erscheint (DRK-308).
   *
   * ⚠️ EIN PROP, KEIN IMPORT. Diese Datei ist eine Client-Insel; ein Wert aus
   * einem Servermodul kaeme hier als Client-Referenz an statt als Zahl
   * (Falle 6, `CLAUDE.md`). Die Zahl kommt aus `o2FlaschenFuerLagerort` und
   * damit aus der Stammzeile DIESER Flasche — eine Konstante an dieser Stelle
   * zeigte etwas anderes an, als der Abschluss danach zaehlt.
   */
  wechselAbProzent: number;
  /**
   * Der zuletzt gemessene Druck, oder `null`, wenn NIE gemessen wurde.
   *
   * ⚠️ Seit Teil 3 nullbar, und der Grund ist ein Fehlalarm: eine fehlende
   * Messung wurde vorher als „0 bar" gelesen — Ampel rot, und jemand lief los,
   * um eine volle Flasche zu tauschen. Der Null-Fall MUSS deshalb als „noch
   * nicht gemessen" erscheinen (Uebergabe Teil 3, Punkt 4). Das ist eine ANDERE
   * Aussage als „Nennfuelldruck nicht hinterlegt" (keine Messung vs. kein
   * Sollwert), und die eine ersetzt die andere nicht.
   */
  letzterDruck: number | null;
  /**
   * IDA-448: der Verfall der Flasche am Platz („YYYY-MM", vom Etikett), `null` = nicht erfasst.
   * Optional, damit ein Aufrufer von vorher ohne ihn auskommt: fehlt er, fragt der Schritt danach.
   */
  verfall?: string | null;
};

/**
 * IDA-222: eine Plombe, wie die Insel sie sieht.
 *
 * `erwartet` ist die NORMALISIERTE Nummer und nur im Kurzcheck gesetzt, wenn
 * die Plombe eine Nummer hat. `null` heisst im Kurzcheck „keine Nummer
 * bekannt" (IDA-432: dann wird eingetragen, was dran ist), im Vollcheck
 * immer: dort wird gesetzt, nicht verglichen.
 */
export type CheckPlombe = {
  id: string;
  bezeichnung: string;
  fachLabel: string | null;
  erwartet: string | null;
};

/*
 * IDA-442: „Nachfüllen" und (im Vollcheck) „Plomben" sind keine eigenen Schritte mehr. Gezählt,
 * aufgefüllt und verplombt wird je Fach im Schritt „Zählen und Auffüllen". Ein Entwurf von vorher
 * (IDA-358) kann noch auf „nachfuellen" oder „plomben" stehen; er beginnt dann beim Zählen.
 */
type Phase = "zaehlen" | "geraete" | "sauerstoff";
/**
 * IDA-442 — DER STAND EINES FACHS. Fehlt der Eintrag, wird im Fach (noch) blind gezählt.
 * `aufgedeckt`: „Fach gezählt" ist getippt, Fehlmenge und Überschuss stehen da.
 * `fertig`: das Fach ist durch. IDA-458: was dann noch fehlt, steht von selbst auf der Holliste.
 */
type FachStand = "aufgedeckt" | "fertig";
/** „1 Gerät" · „2 Geräte" — statt „Gerät(e)". */
/** IDA-476: der Nachfüllplatz unter „Holen aus“, wenn der Stammplatz nicht reicht. */
function NachfuellHinweis({ rest }: { rest: HolWeg["rest"] }) {
  if (!rest) return null;
  return (
    <div className={s.nfWoher} data-rolle="nf-nachfuell">
      <span>{rest.art === "rest" ? "Den Rest holen aus" : "Reicht es nicht, holen aus"}</span>
      <span className={s.fach}>{rest.platz}</span>
    </div>
  );
}

function mehrzahl(n: number, eins: string, viele: string): string {
  return `${n} ${n === 1 ? eins : viele}`;
}

/** „1 läuft bald ab“ · „3 laufen bald ab“. */
function ablaufText(n: number): string {
  return `${n} ${n === 1 ? "läuft" : "laufen"} bald ab`;
}

const PHASE_LABEL: Record<Phase, string> = {
  zaehlen: "Zählen und Auffüllen",
  geraete: "Geräte",
  sauerstoff: "Sauerstoff",
};

/** Der Schritt-Kopf zeigt NUR die Schritte, die dieses Fahrzeug wirklich hat (1:1, `:28-39`). */
function Schritte({ folge, aktiv }: { folge: Phase[]; aktiv: Phase }) {
  const idx = folge.indexOf(aktiv);
  return (
    <div className={s.schritte}>
      {folge.map((p, i) => (
        <div
          key={p}
          className={`${s.schritt} ${i === idx ? s.schrittAktiv : i < idx ? s.schrittFertig : ""}`}
          data-rolle="schritt"
        >
          <span className={s.schrittNr}>{i + 1}</span> <span className={s.schrittLabel}>{PHASE_LABEL[p]}</span>
        </div>
      ))}
    </div>
  );
}

/** IDA-461: ein Erste-Hilfe-Kasten (Objekt) — er wird nach seinem Ablaufdatum gefragt. */
const istKasten = (g: CheckGeraet): boolean => g.typ === "objekt" && istErsteHilfeKasten(g.name);

const zustandTon = (z: Zustand) =>
  z === "In Ordnung" ? "ok" : z === "Gebrauchsspuren" ? "gelb" : "rot";

/**
 * NACH OBEN BEIM SCHRITTWECHSEL — IDA-233.
 *
 * Gescrollt wird nicht das Fenster, sondern `.inhalt` des `HelferRahmen`
 * (`overflow-y: auto`). Ohne diese Funktion behielt der Kasten beim Wechsel
 * seine Position: wer am Ende einer 210er-Zaehlliste „Weiter" tippte, landete
 * mitten im Nachfuellschritt, ohne dessen Anweisung gesehen zu haben.
 *
 * Gesucht wird der naechste Vorfahr, der WIRKLICH scrollt, statt die Klasse zu
 * kennen: die Insel weiss nicht, in welchem Rahmen sie steht, und der Rahmen
 * darf seinen Scroller umbauen. Ohne Treffer (jsdom rechnet kein CSS) bleibt
 * das Dokument selbst — `scrollTop` statt `window.scrollTo`, das jsdom nicht
 * kennt.
 */
function nachOben(von: HTMLElement | null) {
  for (let el = von?.parentElement; el; el = el.parentElement) {
    const o = getComputedStyle(el).overflowY;
    if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight) {
      el.scrollTop = 0;
      return;
    }
  }
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
}

/** Die fünf Geräteknöpfe teilen das 56x56px-Tippziel aus `.chipKnopf` (DRK-399). */
export function CheckFlow({
  fahrzeug,
  art,
  soll: sollAlle,
  stichprobe,
  plomben,
  geraete: geraeteVorgabe,
  geraeteUebrig = 0,
  bz = [],
  flaschen,
  verfall,
  verfallFach = {},
  faecherFolge = [],
  grundriss,
  warn,
  andereEinheitErreichbar,
  kontoZugang,
  letzterCheckText,
  entnahmebox,
  lager = { name: "Handlager", ueberschussBleibtAnBord: false },
}: {
  /**
   * ⚠️ `einheitenart` GEHOERT HIER HER UND NICHT NUR IN DIE VERWALTUNG
   * (DRK-309). Diese Strecke ist die Flaeche, auf der jemand den Gegenstand in
   * der Hand haelt — eine Sanitaetstasche, die zum „Fahrzeug waehlen" auffordert
   * und „aufs Fahrzeug legen" sagt, ist genau die Einheit, die das Ticket
   * sichtbar machen wollte. `null` heisst „noch nicht zugeordnet" und faellt auf
   * das neutrale Wort zurueck, nie auf „Fahrzeug".
   */
  fahrzeug: {
    id: string; name: string; kennung: string | null;
    einheitenart: Einheitenart | null;
  };
  /** IDA-222: Kurzcheck (Stichprobe + Plomben ablesen) oder Vollcheck. */
  art: "kurz" | "voll";
  /** Die GANZE Bestueckung. Was davon gezaehlt wird, entscheidet `art`. */
  soll: CheckPos[];
  /**
   * IDA-222: im Kurzcheck die gezogenen Positionen mit ihrem Grund als Satz;
   * im Vollcheck `null`.
   */
  stichprobe: Record<string, string> | null;
  /** IDA-457: eine Plombe deckt nichts ab; `fachLabel` sagt nur, in welchem Fach sie abgelesen wird. */
  plomben: CheckPlombe[];
  /** Im Vollcheck alle Geräte der Einheit, im Kurzcheck die heute gezogenen (IDA-447). */
  geraete: CheckGeraet[];
  /** IDA-447: wie viele Geräte der Einheit heute NICHT dran sind (nur im Kurzcheck größer 0). */
  geraeteUebrig?: number;
  /** IDA-433: die aktiven BZ-Geräte; sie stehen im Zählschritt in ihrem Fach. */
  bz?: CheckBz[];
  flaschen: CheckFlasche[];
  /** Beim letzten Check gemeldeter Verfall je artikelId („YYYY-MM"), leer = keine Angabe. */
  verfall: Record<string, string>;
  /**
   * IDA-412: gemeldeter Verfall je FACH (sollPositionId → „YYYY-MM"). Ein Fach ohne Eintrag zeigt
   * das Datum des Artikels an dieser Einheit (`verfall`).
   */
  verfallFach?: Record<string, string>;
  /**
   * IDA-441 — DIE FÄCHER DER EINHEIT IM LAUFWEG, mit ihrer Lage („links, 3. Fach“) oder `null`.
   * Der Server rechnet die Folge aus dem Fachplan (`_lib/domain/laufweg.ts`); die Insel ordnet
   * nur danach. Ein Fach, das hier fehlt, kommt dahinter — so verliert kein Fach seinen Platz.
   */
  faecherFolge?: { fach: string; lage: string | null }[];
  /**
   * IDA-484 — DIE LAGEKARTE DER EINHEIT über dem Zählschritt: Umriss und Fächer des Fachplans mit
   * ihrem Kasten. Ohne Plan fehlt sie, und der Zählschritt sieht aus wie vorher.
   */
  grundriss?: {
    umriss: Umriss; faecher: LagekarteFach[];
    /** IDA-540: die Taschen im Fahrzeug, jede mit eigenem Umriss und eigenem Abschnitt. */
    taschen?: { name: string; umriss: Umriss; ort: string | null; faecher: (LagekarteFach & { anzeige?: string })[] }[];
  };
  warn: VerfallSchwellen;
  /**
   * DIE HERKUNFT DES ZUGANGS — DRK-305: `true` heisst „angemeldetes Konto, kein
   * Kaertchen".
   *
   * Sie steuert GENAU EINE Sache: was passiert, wenn der Zugang MITTEN IM CHECK
   * ausfaellt. Der Server kann das nicht entscheiden — faellt der Konto-Zweig
   * aus, sieht er nur noch „kein Kaertchen, kein Konto" und gibt den
   * Kaertchen-Grund `sitzung` zurueck (`_lib/helferZugang.ts`). Die Seite
   * dagegen KENNT die Herkunft, weil sie mit ihr gerendert hat.
   *
   * ⚠️ OHNE SIE IST DER AUSFALL EINE SACKGASSE, und eine teure: `darfErneuern`
   * oeffnete das Code-Feld, die angemeldete Person hat aber kein Kaertchen
   * einzugeben — und zum Anmelden muesste sie diese Seite verlassen, wo der
   * gesamte Zaehlstand in sechs `useState` liegt. Gefunden hat das die
   * Codex-Review zu PR #164.
   *
   * PFLICHT-PROP, KEIN OPTIONAL — dieselbe Begruendung wie bei
   * `andereEinheitErreichbar` darunter: ein vergessenes `kontoZugang?` waere
   * still `undefined` und damit „Kaertchen", also genau der Defekt.
   */
  kontoZugang: boolean;
  /**
   * FUEHRT „ANDERE EINHEIT" UEBERHAUPT WOANDERSHIN? — DRK-376.
   *
   * Die beiden Auswege dieses Flows — der Rueckweg im Leerzustand und der Knopf
   * auf dem Abschlussschirm — zeigen auf `/helfer/check`, also auf DIESELBE
   * Seite, die ihre Einheit als `gebunden ?? (?fz= …) ?? (genau eine aktive)`
   * waehlt. Sie sind genau dann wirkungslos, wenn diese Kette wieder dieselbe
   * Einheit liefert, und dafuer gibt es ZWEI Gruende:
   *
   *   `gebunden`         — das Kaertchen zeigt auf DIESE Einheit und gewinnt
   *                        gegen jedes `?fz=` (DRK-302).
   *   genau EINE aktive  — die Wahl wird uebersprungen.
   *
   * Bis DRK-376 kannte der Flow nur den ersten (als Prop `gebunden`). Beim
   * zweiten lud der Link denselben Schirm, und zwar ohne dass etwas kaputt
   * aussieht: er funktioniert, die Seite laedt, sie zeigt dasselbe — wer
   * davorsteht, haelt den eigenen Klick fuer danebengegangen und klickt noch
   * einmal. Getroffen hat es genau die Bereitschaften mit einer einzigen
   * aktiven Einheit, also die, denen am wenigsten auffaellt, dass eine Wahl
   * fehlt.
   *
   * ⚠️ DIE ENTSCHEIDUNG GEHOERT DER SEITE, NICHT DIESER INSEL. Nur sie kennt
   * die Bindung der Sitzung und die Zahl der aktiven Einheiten; die Insel
   * bekaeme beides nur, wenn man ihr mehr in den Payload legt, als sie zeigt.
   * Dieselbe Aufteilung und DERSELBE NAME wie bei `BoxAbgabe` — zwei Woerter
   * fuer dieselbe Frage liefen beim naechsten Griff auseinander.
   *
   * ⚠️ NICHT DIE BINDUNG LOCKERN. Sie ist eine Anzeige-Entscheidung, kein
   * Riegel, aber sie im Vorbeigehen zu umgehen hiesse, die offene
   * Betreiberfrage 5 zu beantworten. Geaendert ist der WEG, nicht die Wahl.
   *
   * PFLICHT-PROP, KEIN OPTIONAL. Ein `andereEinheitErreichbar?: boolean` waere
   * in jeder vergessenen Aufrufstelle still `undefined` und damit „nicht
   * erreichbar" — der Weg in die Wahl verschwaende auf JEDEM Schirm, auch dort,
   * wo er gebraucht wird. Die Seite ist heute der einzige Aufrufer; ein zweiter
   * muesste die Frage ausdruecklich beantworten.
   *
   * ⚠️ DER WERT FRIERT BEI DER INLINE-ERNEUERUNG EIN, UND DAS BLEIBT SO.
   * `erneuereSitzung` (§7.4.4) tauscht das Cookie OHNE Seitenaufbau; wer mit
   * einem Kaertchen eines anderen Fahrzeugs erneuert, sieht die zwei Auswege
   * danach weiter nach dem ALTEN Kaertchen. Drei Gruende, warum hier trotzdem
   * nichts nachgezogen wird:
   *
   * 1. EINE NEUAUFLOESUNG VOR DEM ABSENDEN WAERE DER SCHADEN, NICHT DIE
   *    HEILUNG. Sie hiesse Seitenaufbau, und der verwirft die eingetragenen
   *    Mengen — genau der Datenverlust, gegen den das Inline-Feld ueberhaupt
   *    gebaut ist (§7.4.4, `docs/design/README.md`: Fehler aus Server-Actions
   *    kommen AM FELD an, nicht als Redirect). Zwanzig Minuten Zaehlarbeit
   *    stehen an dieser Stelle auf dem Spiel.
   * 2. `fahrzeug.id` FRIERT MIT EIN, und das ist RICHTIG: gezaehlt wurde
   *    DIESES Fahrzeug, also gehoeren die Mengen dorthin. Ein Ziel, das unter
   *    der Helferin wechselt, waere die Fehlbuchung.
   * 3. KEINE SACKGASSE. Das Prop steuert allein, WOHIN der eine Ausweg fuehrt
   *    — die Tab-Leiste des `HelferRahmen` liegt in JEDER Lage darunter
   *    (der Flow ist ihr Kind, `helfer/check/page.tsx`), und ihr
   *    „Fahrzeug-Check" fuehrt auf `/helfer/check`, wo die Bindung frisch
   *    aufgeloest wird.
   *
   * WAS BLEIBT, ist die Frage, ob ein an Fahrzeug B haengendes Kaertchen einen
   * Check auf A bezeugen darf. Das ist die BERECHTIGUNGSFRAGE, nicht die
   * Anzeigefrage — offene Betreiberfrage 5, Ansatzpunkt 2 in
   * `_actions/check.ts`, und sie gilt dort unveraendert AUCH OHNE Erneuerung.
   */
  andereEinheitErreichbar: boolean;
  /**
   * DER LETZTE ABGESCHLOSSENE CHECK DIESES FAHRZEUGS — DRK-306, als FERTIGER
   * TEXT; `null` heisst „noch nie abgeschlossen geprueft".
   *
   * ⚠️ TEXT UND KEIN `Date`, und das ist keine Bequemlichkeit: ein `Date` reist
   * klaglos ueber die RSC-Grenze und wuerde hier in der Zone des GERAETS
   * formatiert. Die Seite formatiert deshalb zonenexplizit vor
   * (`helfer/check/page.tsx`, `fmtDatumZeit`) — dieselbe Zusage, die
   * `verwaltung/fahrzeuge` woertlich traegt.
   *
   * PFLICHT-PROP, KEIN OPTIONAL — aus demselben Grund wie
   * `andereEinheitErreichbar` darueber. Ein `letzterCheckText?: string | null`
   * waere in jeder vergessenen Aufrufstelle still `undefined` und damit vom
   * „noch nie geprueft"-Fall NICHT
   * zu unterscheiden: ein gestern geprueftes Fahrzeug bekaeme die Zeile „Noch
   * kein Check erfasst" und saehe aus wie ein vergessenes. Ein fehlender Wert
   * soll LAUT sein, nicht falsch.
   *
   * ⚠️ ER WIRD AUF DEM FERTIG-SCHIRM NICHT GEZEIGT. Nach dem Abschluss ist der
   * letzte Check DIESER hier; die vorgeladene Zahl waere dort die
   * VORLETZTE — ein Wert, der stimmt und trotzdem das Falsche behauptet.
   */
  letzterCheckText: string | null;
  /**
   * IDA-247: die Kiste in der Halle, wenn sie aufnimmt — sonst `null`. Mit Box
   * schlaegt der Nachfuellschritt den Ueberschuss ueber „OK bis" zum
   * Hineinlegen vor; ohne nennt er ihn nur.
   *
   * PFLICHT-PROP, KEIN OPTIONAL — dieselbe Begruendung wie bei
   * `andereEinheitErreichbar`: ein vergessenes `entnahmebox?` waere still
   * „keine Box", und der Vorschlag verschwaende ohne Spur.
   */
  entnahmebox: { name: string } | null;
  /**
   * IDA-450: das Lager, aus dem diese Einheit nachgefüllt wird — sein Name steht überall, wo bis
   * dahin „Handlager" stand. `ueberschussBleibtAnBord` gilt für das Bund-Lager: Überschuss wird
   * nur angezeigt, nicht in die Box gelegt und nicht auf dem Gerät gemerkt (es gibt nichts zu tun).
   * Ohne Angabe der Handlager, das Verhalten vor IDA-450.
   */
  lager?: { name: string; ueberschussBleibtAnBord: boolean };
}) {
  // DIE SECHS CLIENT-ZUSTAENDE (1:1, `:62-71`). Sie bleiben bei JEDEM Fehler
  // stehen — das ist die tragende Zusage von §7.4.4 und §7.10.3.
  /*
   * IDA-222 — DIE PLOMBEN. IDA-457: SIE GEBEN NICHTS MEHR AN DIE ZAEHLLISTE.
   * Bis dahin gab eine offene oder neue Plombe ihr ganzes Fach in die Liste,
   * und eine stehende nahm es aus der Stichprobe. Ein verplombter Behaelter
   * liegt aber neben unverplombtem Material; jetzt wird abgelesen und gemeldet,
   * gezaehlt wird, was die Stichprobe zieht.
   */
  /*
   * IDA-432: im Kurzcheck JEDE Plombe — Pflicht, als erste Zeile ihres Fachs.
   * Eine Plombe ohne bekannte Nummer bekommt die, die jetzt dran ist.
   */
  const ablesen = art === "kurz" ? plomben : [];
  /*
   * IDA-442: im Vollcheck wird je Fach neu verplombt — die Plombe steht als letzte Zeile im
   * aufgedeckten Fach (bei „Später holen" in der Holliste, nach dem Einräumen).
   */
  const setzen = art === "voll" ? plomben : [];
  const [plombenWert, setPlombenWert] = useState<Record<string, string>>({});
  const [plombeFehlt, setPlombeFehlt] = useState<Record<string, boolean>>({});
  const plombeEingabe = (id: string) => (plombenWert[id] ?? "").trim();
  const plombeErfasst = (p: CheckPlombe) => !!plombeFehlt[p.id] || plombeEingabe(p.id) !== "";
  const plombeOffen = (p: CheckPlombe) =>
    p.erwartet !== null && (
      !!plombeFehlt[p.id]
      || (plombeEingabe(p.id) !== "" && plombenNummerNorm(plombeEingabe(p.id)) !== p.erwartet));
  /** IDA-432: eine Plombe ohne bekannte Nummer, für die jetzt eine eingetragen ist. */
  const plombeNeu = (p: CheckPlombe) =>
    p.erwartet === null && !plombeFehlt[p.id] && plombeEingabe(p.id) !== "";

  /*
   * DIE ZAEHLLISTE. Im Vollcheck die ganze Bestueckung. Im Kurzcheck die
   * Stichprobe — und dann JEDE Position jedes gezogenen Artikels: der Abschluss
   * gleicht den Bestand je Artikel ab, eine Teilsumme buchte das ungezaehlte
   * Fach auf null (der Server weist eine solche Nutzlast ab).
   */
  const gezogenIds = new Set(Object.keys(stichprobe ?? {}));
  const soll = (() => {
    if (art === "voll") return sollAlle;
    const artikelIds = new Set(sollAlle.filter((p) => gezogenIds.has(p.id)).map((p) => p.artikelId));
    return sollAlle.filter((p) => artikelIds.has(p.artikelId));
  })();
  /*
   * IDA-433 — DIE BZ-GERÄTE DIESES CHECKS. Im Vollcheck alle, im Kurzcheck die gezogenen.
   * Sie stehen im Zählschritt in ihrem Fach; geprüft wird nur,
   * ob das Gerät da ist.
   */
  const bzImCheck = art === "voll" ? bz : bz.filter((b) => gezogenIds.has(bzSchluessel(b.id)));
  const bzFach = (b: CheckBz) => b.fachLabel ?? BZ_OHNE_FACH;
  /** IDA-441: das Fach, in dem eine Plombe im Kurzcheck als erste Zeile steht. */
  const plombeFach = (p: CheckPlombe) => p.fachLabel ?? BZ_OHNE_FACH;
  /** Der Schlüssel einer Plombe in der Sprungreihe des Zählschritts (`zaehlFelder`). */
  const plombeSchluessel = (id: string) => `plombe:${id}`;
  const grundZu = (id: string, gleicherArtikel: boolean): string | null => {
    if (art === "voll") return null;
    const g = stichprobe?.[id];
    if (g) return g;
    return gleicherArtikel ? "Gleicher Artikel wie eine gezogene Position" : null;
  };
  const grundFuer = (p: CheckPos): string | null => grundZu(p.id, true);

  const [phase, setPhase] = useState<Phase>("zaehlen");
  const [ist, setIst] = useState<Record<string, number>>({});
  const [nachfuell, setNachfuell] = useState<Record<string, number>>({});
  // IDA-247: was je Position in die Entnahmebox wandert.
  const [box, setBox] = useState<Record<string, number>>({});
  const [geraeteState, setGeraeteState] = useState<Record<string, CheckGeraetAntwort>>({});
  /*
   * IDA-447 — WAS DER SCAN IM GERÄTESCHRITT HINZUFÜGT. Ein Gerät dieser Einheit, das heute nicht dran
   * ist, kommt dazu (`geraeteDazu`) und wird geprüft wie die übrigen. Ein Gerät einer anderen Einheit
   * wird beim Abschluss als „falsches Gerät“ gemeldet (`fremdeGeraete`). `gescannt` sind die Geräte,
   * deren Nummer gepasst hat — nur Anzeige, aber im Entwurf, damit ein Neuladen sie nicht vergisst.
   */
  const [geraeteDazu, setGeraeteDazu] = useState<CheckGeraet[]>([]);
  const [fremdeGeraete, setFremdeGeraete] = useState<FremdesGeraet[]>([]);
  const [gescannt, setGescannt] = useState<string[]>([]);
  /** Die Geräte dieses Checks: die von der Seite (im Kurzcheck die gezogenen) und was der Scan dazugab. */
  const geraeteAlle: CheckGeraet[] = [
    ...geraeteVorgabe,
    ...geraeteDazu.filter((g) => !geraeteVorgabe.some((v) => v.id === g.id)),
  ];
  /*
   * IDA-490: der Schritt „Fahrzeug" ist weg (technischer Check in der Fahrzeugverwaltung); ein
   * Erste-Hilfe-Kasten steht wieder bei den Geräten, mit seinem Ablaufdatum (IDA-461, `geraetZeile`).
   */
  const geraete = geraeteAlle;
  /*
   * IDA-484 — GERÄTE MIT FACH STEHEN IM ZÄHLSCHRITT IN IHREM FACH (Ruben 27.12.2026), wie die
   * BZ-Geräte (IDA-433), und ein Fach ist erst gezählt, wenn jedes seiner Geräte eine Antwort hat.
   * Der Schritt „Geräte“ bleibt nur für Geräte ohne Fach (Altdaten). Antworten, Selbsttest und Scan
   * sind dieselben wie vorher.
   */
  /** Der Sprungschlüssel einer Gerätezeile im Fach — neben Position, Plombe und BZ-Gerät. */
  const geraetSchluessel = (id: string) => `geraet-zeile:${id}`;
  const geraetFach = (g: CheckGeraet) => g.fachLabel?.trim() ? g.fachLabel : null;
  /*
   * Ein im Schritt „Geräte“ gescanntes Gerät (IDA-447) bleibt dort, wo es gescannt wurde, auch mit
   * Fach — sonst verschwände es nach dem Scan in einen Schritt, den man schon hinter sich hat. Gibt es
   * den Schritt nicht, steht der Scan im Zählschritt und das Gerät kommt in sein Fach.
   */
  const hatGeraeteSchritt = geraete.some((g) => geraetFach(g) === null);
  const geraeteImFach = geraete.filter((g) => geraetFach(g) !== null
    && !(hatGeraeteSchritt && geraeteDazu.some((d) => d.id === g.id) && !geraeteVorgabe.some((v) => v.id === g.id)));
  const geraeteOhneFach = geraete.filter((g) => !geraeteImFach.includes(g));
  /** IDA-433: je BZ-Gerät `true` = da, `false` = fehlt; fehlt der Eintrag, ist es nicht geprüft. */
  const [bzDa, setBzDa] = useState<Record<string, boolean>>({});
  const [druck, setDruck] = useState<Record<string, number>>({});
  /** IDA-448: je Flasche `true` = gegen eine volle Reserveflasche aus dem Handlager getauscht. */
  const [tausch, setTausch] = useState<Record<string, boolean>>({});
  /** IDA-448: Verfall vom Etikett je Flasche („YYYY-MM"); nur ohne erfasstes Datum oder nach dem Tausch. */
  const [o2Verfall, setO2Verfall] = useState<Record<string, string>>({});
  const [verfallState, setVerfallState] = useState<Record<string, string>>({});
  /** IDA-442: je Fach, wie weit es ist (`FachStand`). */
  const [fachStand, setFachStand] = useState<Record<string, FachStand>>({});
  /**
   * IDA-458 — DIE HOLLISTE, „STAND JETZT". Offen, sobald hier etwas steht: die Positionen, an denen
   * beim Öffnen etwas fehlte. Eine Momentaufnahme, damit keine Zeile verschwindet, während man sie
   * auffüllt. Reine Anzeige, nicht im Entwurf.
   */
  const [holAnsicht, setHolAnsicht] = useState<{ ids: string[]; teile: number } | null>(null);
  /**
   * IDA-442: die Zählung je Position in dem Moment, in dem ihr Fach aufgedeckt wurde. Weicht `ist`
   * beim Abschluss davon ab, geht sie mit und die Verwaltung sieht einen Vermerk.
   */
  const [aufgedeckt, setAufgedeckt] = useState<Record<string, number>>({});
  /**
   * IDA-443: je Position die auffällig hohe Zahl, zu der die Helferin „Stimmt so" gesagt hat.
   * Eine andere Zahl fragt neu. Im Entwurf, damit ein Neuladen nicht noch einmal fragt.
   */
  const [hochBestaetigt, setHochBestaetigt] = useState<Record<string, number>>({});

  /*
   * IDA-444 — ÜBERBESTAND, DEN DIESES GERÄT SICH MERKT (`_lib/ueberbestand.ts`). Gelesen für den
   * Hinweis am aufgedeckten Fach und den Fertig-Schirm, geschrieben nach dem bestätigten Abschluss.
   */
  const { eintraege: merkliste, jetzt: merkJetzt } = useUeberbestand();
  const gemerktFuer = (p: CheckPos) =>
    merkliste.find((e) => e.fahrzeugId === fahrzeug.id && e.sollPositionId === p.id);
  function merkeUeberbestand(positionen: readonly {
    sollPositionId: string; ist: unknown; nachfuellMenge: unknown; boxMenge?: unknown;
  }[]) {
    // IDA-450: aus dem Bund-Lager versorgt, bleibt der Überschuss an Bord — nichts zu erinnern.
    if (lager.ueberschussBleibtAnBord) return;
    const jeId = new Map(sollAlle.map((p) => [p.id, p]));
    merkeNachCheck({
      fahrzeug: { id: fahrzeug.id, name: fahrzeug.name, einheitenart: fahrzeug.einheitenart },
      jetzt: Date.now(),
      positionen: positionen.flatMap((x) => {
        const p = jeId.get(x.sollPositionId);
        return p ? [{
          sollPositionId: p.id, fachLabel: p.fachLabel, artikelName: p.artikelName,
          soll: p.soll, sollMax: p.sollMax,
          ist: Number(x.ist) || 0, aufgefuellt: Number(x.nachfuellMenge) || 0, inBox: Number(x.boxMenge) || 0,
        }] : [];
      }),
    });
  }

  const [ergebnis, setErgebnis] = useState<CheckAbschlussWert | null>(null);
  const [fehler, setFehler] = useState<{ text: string; grund: HelferGrund } | null>(null);
  const [erneuerungsCode, setErneuerungsCode] = useState("");
  const [erneuerungsFehler, setErneuerungsFehler] = useState<string | null>(null);
  const [erneuertGerade, start] = useTransition();

  /*
   * IDA-358 — DER ZAEHLSTAND LIEGT AUF DEM GERAET, NICHT NUR IN `useState`.
   * Am 04.11.2026 scheiterte ein Abschluss waehrend eines Rollouts, und nach dem
   * Neuladen war der ganze Check weg. Seitdem legt `useEntwurf` jede Eingabe ab,
   * stellt sie beim naechsten Aufbau derselben Einheit wieder her und haelt den
   * Abschluss fest, bis der Server ihn bestaetigt hat — samt erneuten Versuchen
   * und einem Neuladen, wenn der Rollout die Action-IDs getauscht hat.
   *
   * ⚠️ NUR EINGABEN, KEINE ANZEIGE: `verfallAuf`, `fehler` und `ergebnis` gehoeren
   * nicht in den Entwurf. Der Schritt (`phase`) schon — wer nach dem Neuladen bei
   * den Plomben wieder anfaengt, sucht seine Zaehlung.
   */
  const entwurf = useEntwurf<
    {
      /** Ein Entwurf von vor IDA-442 kann noch „nachfuellen" oder „plomben" tragen. */
      phase: string; ist: typeof ist; nachfuell: typeof nachfuell; box: typeof box;
      geraete: typeof geraeteState; druck: typeof druck; verfall: typeof verfallState;
      plombenWert: typeof plombenWert; plombeFehlt: typeof plombeFehlt;
      /** IDA-433: fehlt in jedem Entwurf von vorher. */
      bz?: typeof bzDa;
      /** IDA-442: fehlen in jedem Entwurf von vorher. */
      fach?: Record<string, FachStand | "spaeter">; aufgedeckt?: typeof aufgedeckt;
      /** IDA-443: fehlt in jedem Entwurf von vorher. */
      hoch?: typeof hochBestaetigt;
      /** IDA-445: die Zähleinheit je Position beim Ablegen; fehlt in jedem Entwurf von vorher. */
      einheiten?: Record<string, string>;
      /** IDA-448: fehlen in jedem Entwurf von vorher. */
      tausch?: typeof tausch; o2Verfall?: typeof o2Verfall;
      /** IDA-447: fehlen in jedem Entwurf von vorher. */
      geraeteDazu?: typeof geraeteDazu; fremdeGeraete?: typeof fremdeGeraete; gescannt?: typeof gescannt;
      /** IDA-449, seit IDA-490 nur noch gelesen und verworfen: der Schritt „Fahrzeug" ist weg. */
      fahrzeug?: unknown;
    },
    Parameters<typeof checkAbschluss>[0] & object,
    Awaited<ReturnType<typeof checkAbschluss>>
  >({
    schluessel: `lagerbuch:check:${fahrzeug.id}:${art}`,
    stand: {
      phase, ist, nachfuell, box, geraete: geraeteState, druck, verfall: verfallState,
      plombenWert, plombeFehlt, bz: bzDa, fach: fachStand, aufgedeckt, hoch: hochBestaetigt,
      einheiten: Object.fromEntries(soll.map((p) => [p.id, p.einheit])),
      tausch, o2Verfall,
      geraeteDazu, fremdeGeraete, gescannt,
    },
    wiederherstellen: (w) => {
      /*
       * IDA-445 — EINE ZÄHLUNG IN DER ALTEN EINHEIT FÄLLT WEG. Hat die Verwaltung einen Artikel
       * zwischendurch von Packung auf Stück umgestellt, hieße die gemerkte „2" jetzt 2 Stück statt
       * 2 Dosen, und der Abschluss buchte 98 Stück als fehlend. Solche Positionen sind wieder
       * „nicht gezählt"; ein Entwurf von vorher trägt keine Einheiten und bleibt, wie er ist.
       */
      const alt = new Set(soll.filter((p) => w.einheiten?.[p.id] !== undefined && w.einheiten[p.id] !== p.einheit)
        .map((p) => p.id));
      const ohne = <T,>(z: Record<string, T>): Record<string, T> => (alt.size === 0 ? z
        : Object.fromEntries(Object.entries(z).filter(([id]) => !alt.has(id))));
      // IDA-490: ein Entwurf auf dem alten Schritt „Fahrzeug" beginnt beim ersten Schritt, den es noch gibt.
      setPhase(w.phase === "geraete" || w.phase === "sauerstoff" ? w.phase : "zaehlen");
      setIst(ohne(w.ist)); setNachfuell(ohne(w.nachfuell)); setBox(ohne(w.box));
      setGeraeteState(w.geraete); setDruck(w.druck); setVerfallState(verfallJeFach(w.verfall));
      setPlombenWert(w.plombenWert); setPlombeFehlt(w.plombeFehlt); setBzDa(w.bz ?? {});
      // Ein Fach mit einer verworfenen Zählung ist wieder offen — sonst stünde es als fertig da.
      const offeneFaecher = new Set(soll.filter((p) => alt.has(p.id)).map((p) => p.fachLabel));
      // IDA-458: „Später holen" gibt es nicht mehr; ein Entwurf von vorher trägt es als „fertig".
      setFachStand(Object.fromEntries(Object.entries(w.fach ?? {}).filter(([f]) => !offeneFaecher.has(f))
        .map(([f, stand]) => [f, stand === "aufgedeckt" ? "aufgedeckt" : "fertig"])));
      setAufgedeckt(ohne(w.aufgedeckt ?? {})); setHochBestaetigt(ohne(w.hoch ?? {}));
      setTausch(w.tausch ?? {}); setO2Verfall(w.o2Verfall ?? {});
      setGeraeteDazu(w.geraeteDazu ?? []); setFremdeGeraete(w.fremdeGeraete ?? []); setGescannt(w.gescannt ?? []);
    },
    /*
     * IDA-444: erst NACH der Bestätigung des Servers merkt sich das Gerät, was zu viel an Bord
     * bleibt — aus der gesendeten Nutzlast, nicht aus dem Zustand: nach einem Neuladen mit liegender
     * Sendung ist die Nutzlast das, was wirklich gezählt wurde.
     */
    senden: async (nutzlast, sendungId) => {
      const r = await checkAbschluss({ ...nutzlast, sendungId });
      const positionen = (nutzlast as { positionen?: unknown }).positionen;
      if (r.ok && Array.isArray(positionen)) merkeUeberbestand(positionen);
      return r;
    },
    antwort: (r) => {
      if (!r.ok) {
        // Der Server hat den Text; die Insel formuliert ihn NICHT neu (§7.3).
        // Das gilt auch fuer den fuenften Grund `"eingabe"`
        // (Betreiberentscheidung B4): er traegt seine Botschaft im `text`,
        // und weil `darfErneuern("eingabe")` false ist, erscheint das
        // Erneuerungsfeld nicht — eine unvollstaendige Nutzlast wird nicht
        // dadurch vollstaendig, dass jemand die Sitzung erneuert.
        //
        // ⚠️ HIER WIRD KEIN ZUSTAND ZURUECKGESETZT, und der Entwurf bleibt.
        setFehler({ text: r.text, grund: r.grund });
        return false;
      }
      setFehler(null);
      setErgebnis(r.wert);
      return true;
    },
  });
  const entwurfMeldung = useEntwurfMeldung(entwurf);
  const laeuft = erneuertGerade || entwurf.zustand === "sendet";

  /*
   * REINE ANZEIGE, KEIN SIEBTER ZAEHLZUSTAND (IDA-233): welches Verfallsfeld
   * aufgeklappt ist. Es geht in keine Nutzlast; ein zugeklapptes Feld mit
   * Angabe zeigt sie im Knopf weiter an.
   */
  const [verfallAuf, setVerfallAuf] = useState<Record<string, boolean>>({});
  const verfallFokus = useRef<string | null>(null);
  /** Die Zahlenfelder der Zaehlliste je Position — Ziel von „Nächste offene" und Enter. */
  const zaehlFelder = useRef(new Map<string, HTMLElement>());
  const weiterKnopf = useRef<HTMLButtonElement>(null);
  const kopf = useRef<HTMLDivElement>(null);
  /*
   * IDA-442 — WELCHES FACH AUFGEKLAPPT IST. Reine Anzeige, nicht im Entwurf. `undefined` heisst
   * „von selbst": das erste noch offene im Laufweg. `null` heisst: alle zu, so gewollt.
   */
  const [offenesFach, setOffenesFach] = useState<string | null | undefined>(undefined);
  /** IDA-540: der Abschnitt, der offen bleibt, wenn darin gerade kein Fach aufgeklappt ist. */
  const [ortWahl, setOrtWahl] = useState<string | null>(null);
  const ortEl = useRef<HTMLDivElement | null>(null);
  /** Nach dem Aufklappen eines Fachs: wohin der Fokus geht, sobald es im Baum steht. */
  const sprungNachRender = useRef<string | null>(null);
  /** Ein neuer Abschnitt beginnt mit seinem Umriss im Bild, nicht mit dem Zahlenfeld in der Mitte. */
  const neuerOrt = useRef(false);
  useEffect(() => {
    const ziel = sprungNachRender.current;
    if (!ziel) return;
    sprungNachRender.current = null;
    const el = zaehlFelder.current.get(ziel);
    if (!el) return;
    if (neuerOrt.current && ortEl.current) ortEl.current.scrollIntoView?.({ block: "start" });
    else el.scrollIntoView?.({ block: "center" });
    neuerOrt.current = false;
    el.focus({ preventScroll: true });
  });

  /*
   * DIE FÄCHER DES ZÄHLSCHRITTS IM LAUFWEG — IDA-441. Die Folge kommt vom Server (`faecherFolge`);
   * was dort fehlt, behält die Reihenfolge von vorher (Bestückung, dann BZ-Geräte, dann Plomben).
   * „Ohne Fach" steht immer zuletzt. Im Kurzcheck bringt jede Plombe ihr Fach mit: sie wird dort als
   * erste Zeile abgelesen.
   */
  const lageJeFach = new Map(faecherFolge.map((f) => [f.fach, f.lage]));
  /*
   * IDA-540 — EIN ABSCHNITT JE ORT: das Fahrzeug, dann jede Tasche mit eigenem Umriss. Ein Fach, das
   * in keiner Tasche steht, gehört zum Fahrzeug; ohne Tasche gibt es nur diesen einen Ort, und der
   * Zählschritt sieht aus wie immer. Der Schlüssel bleibt überall das gespeicherte Fach-Label.
   */
  const taschen = grundriss?.taschen ?? [];
  const tascheJeFach = new Map(taschen.flatMap((t) =>
    [t.name, ...t.faecher.map((f) => f.name)].map((f) => [fachSchluessel(f), t] as const)));
  const tascheVon = (fach: string) => tascheJeFach.get(fachSchluessel(fach)) ?? null;
  /** Außerhalb seines Abschnitts: „Notfallrucksack, Deckelfach“. */
  const fachVoll = (fach: string) => voller(fach, tascheVon(fach)?.name);
  /** IDA-441: „G1 · links, 1. Fach" unter einem Gerät oder einer Flasche — wo man es findet. */
  const fachAngabe = (fach: string | null | undefined) => fach ? (
    <div className={s.zeileMeta} data-rolle="fach-angabe">
      <span className={s.fach}>{fachVoll(fach)}</span>
      {lageJeFach.get(fach) && <span>{lageJeFach.get(fach)}</span>}
    </div>
  ) : null;
  const rangImLaufweg = new Map(faecherFolge.map((f, i) => [f.fach, i]));
  const orte = (() => {
    const roh = [...new Set([
      ...soll.map((p) => p.fachLabel),
      ...bzImCheck.map(bzFach),
      ...geraeteImFach.map((g) => geraetFach(g)!),
      ...ablesen.map(plombeFach),
      ...setzen.map(plombeFach),
    ])];
    const ohne = roh.filter((f) => f === BZ_OHNE_FACH);
    const mit = roh.filter((f) => f !== BZ_OHNE_FACH);
    const rang = (f: string) => rangImLaufweg.get(f) ?? faecherFolge.length + mit.indexOf(f);
    return jeOrt([...mit.sort((a, b) => rang(a) - rang(b)), ...ohne], (f) => tascheVon(f)?.name).map((ort) => {
      // Die Plombe der ganzen Tasche liest man ab, bevor man sie öffnet.
      const ganz = ort.faecher.find((f) => kurzName(f, ort.tasche) === null && ablesen.some((p) => plombeFach(p) === f));
      return ganz === undefined ? ort : { ...ort, faecher: [ganz, ...ort.faecher.filter((f) => f !== ganz)] };
    });
  })();
  const faecher = orte.flatMap((o) => o.faecher);
  const mitAbschnitten = orte.some((o) => o.tasche !== null);
  /** Der Name eines Fachs in seinem Abschnitt. Was an der Tasche selbst hängt, ist ihre Plombe oder noch ohne Fach. */
  const fachTitel = (fach: string) => kurzName(fach, tascheVon(fach)?.name)
    ?? (soll.some((p) => p.fachLabel === fach) || bzImCheck.some((b) => bzFach(b) === fach)
      || geraeteImFach.some((g) => geraetFach(g) === fach) ? OHNE_FACH : "Plombe");

  /*
   * DEFAULT = 0, NICHT MEHR SOLL — DRK-304.
   *
   * Bis hierher galt „voll annehmen, Gezaehltes runterkorrigieren" (`:97`).
   * Diese Vorbelegung WAR die Aktion „Alles auf Soll", die das Ticket
   * entfernt: wer den Schritt durchklickte, bezeugte einen vollen Wagen, ohne
   * ein Fach gesehen zu haben — und serverseitig ist „gezaehlt und stimmt" von
   * „nicht gezaehlt" nicht unterscheidbar (`_lib/checkNutzlast.ts`, Kopf).
   *
   * ⚠️ DIE UMKEHR IST NICHT FOLGENLOS, UND DESHALB STEHT `gezaehlt` DANEBEN.
   * `check.ts` rechnet aus der Summe der gezaehlten Ist JE ARTIKEL eine
   * Korrekturbuchung auf den Fahrzeugbestand — in ein Journal ohne UPDATE und
   * ohne DELETE. Eine 0, die niemand gezaehlt hat, waere damit eine
   * unwiderrufliche Leerbuchung; das Ticket verbietet sie ausdruecklich
   * („keine automatische Deutung von 0 als bestaetigter Leerbestand"). Der
   * Riegel im Zaehlschritt ist die Antwort darauf — NICHT eine zweite
   * Vorbelegung.
   *
   * Der RECORDED Fahrzeugbestand ist weiterhin kein Per-Position-Default: er
   * ist pro ARTIKEL, nicht pro Fach, und derselbe Artikel in mehreren Faechern
   * wuerde sich vervielfachen (`:94-96`, §5.7.1).
   */
  const istWert = (p: CheckPos) => ist[p.id] ?? 0;

  /**
   * Hat jemand diese Position ANGEFASST? `undefined` heisst „noch nicht
   * gezaehlt" und ist von einer gezaehlten 0 zu unterscheiden — genau darauf
   * steht und faellt DRK-304.
   *
   * ⚠️ DER AUSGANG FUER EIN WIRKLICH LEERES FACH IST DAS „−" — ODER SEIT
   * IDA-233 EINE GETIPPTE „0". `Stepper.tsx` ruft `setWert` auch dann, wenn der
   * Wert bei `min` schon steht; der Klick schreibt also die 0 in `ist` und macht
   * sie zur Aussage. Ohne diese Eigenschaft gaebe es aus dem Riegel keinen Weg,
   * und sie darf beim naechsten Umbau des Steppers nicht stillschweigend
   * verloren gehen. Ein blosser Tipp INS Feld schreibt dagegen nichts (`leer`).
   */
  const gezaehlt = (p: CheckPos) => ist[p.id] !== undefined;
  const zuViel = (p: CheckPos) => ueberschuss(istWert(p), p.soll, p.sollMax);
  const luecke = (p: CheckPos) => Math.max(0, p.soll - istWert(p));
  /** IDA-476: wo zuerst geholt wird und ob der Nachfüllplatz dazukommt; ohne Plätze das Lager-Fach. */
  const holWegVon = (p: CheckPos): HolWeg => holWeg(p.plaetze ?? {
    stammplatz: platzText(lager.name, { schrank: null, ebene: null, fach: p.handlagerFach }),
    stammRang: platzRang({ schrank: null, ebene: null, fach: p.handlagerFach }, null),
    nachfuellplatz: null, nachfuellRang: null, stammBestand: null,
  }, Math.min(luecke(p), p.handlagerBestand));
  /*
   * IDA-442: GEKAPPT BEIM LESEN, nicht beim Schreiben. Die Zählung bleibt nach dem Aufdecken
   * änderbar; „aufgefüllt" gilt dann höchstens bis zur neuen Lücke, „in die Box" höchstens bis zum
   * neuen Überschuss. Der Server klemmt dasselbe noch einmal (`check.ts`).
   */
  /*
   * IDA-444: „aufgefüllt" darf über die Lücke hinaus (Entscheidung 05.12.2026) — wer eine ganze
   * Packung hineinlegt, trägt ein, was drin ist; das Mehr merkt sich das Gerät als Überbestand. Ohne
   * Lücke gilt 0, der Zähler steht dann gar nicht da.
   */
  const nfWert = (p: CheckPos) => (luecke(p) > 0 ? nachfuell[p.id] ?? 0 : 0);
  const boxWert = (p: CheckPos) => (entnahmebox ? Math.min(box[p.id] ?? 0, zuViel(p)) : 0);

  /*
   * IDA-412 — VERFALL JE FACH. Bis hier hing er am Artikel, und zwei Fächer desselben Artikels
   * teilten ein Datum. Vorbelegt ist das Datum DIESES Fachs, sonst das des Artikels an der Einheit;
   * leeren heisst „keine Angabe". Der Zustand ist nach sollPositionId geschlüsselt.
   */
  const verfallVorwert = (p: CheckPos) => verfallFach[p.id] ?? verfall[p.artikelId] ?? "";
  const verfallWert = (p: CheckPos) => verfallState[p.id] ?? verfallVorwert(p);
  /**
   * Ein Entwurf von vor IDA-412 (IDA-358, er liegt auf dem Gerät) ist nach artikelId geschlüsselt.
   * Sein Wert gilt dann für jedes Fach des Artikels — genau das, was er damals bedeutete.
   */
  function verfallJeFach(roh: Record<string, string> | undefined): Record<string, string> {
    const aus: Record<string, string> = {};
    for (const [k, wert] of Object.entries(roh ?? {})) {
      if (sollAlle.some((p) => p.id === k)) aus[k] = wert;
      else for (const p of sollAlle.filter((q) => q.artikelId === k)) aus[p.id] ??= wert;
    }
    return aus;
  }

  // Anzeigereihenfolge Fach fuer Fach. Seit IDA-305 traegt JEDE Zeile den
  // Verfallsknopf: nur in der ersten Zeile je Artikel stand er bei 215
  // Positionen ein paar Faecher weiter oben, und in der Modultasche, in der
  // man die Packung in der Hand hielt, fehlte er ohne jeden Hinweis. Der Wert
  // bleibt EINER je Artikel (`lagerort_verfall`), alle Zeilen teilen ihn.
  const zaehlFolge = faecher.flatMap((f) => soll.filter((p) => p.fachLabel === f));
  const zeilenJeArtikel = new Map<string, number>();
  for (const p of zaehlFolge) zeilenJeArtikel.set(p.artikelId, (zeilenJeArtikel.get(p.artikelId) ?? 0) + 1);

  /*
   * IDA-442 — JE FACH ZÄHLEN, AUFDECKEN, AUFFÜLLEN. Ein Fach ist gezählt, wenn jede seiner Zeilen
   * eine Antwort hat (Plombe abgelesen, Menge gezählt, BZ-Gerät geprüft). Erst „Fach gezählt" deckt
   * auf, was fehlt und was zu viel ist — und nur für dieses Fach. Erledigt ist es mit „Fach fertig";
   * was dann noch fehlt, steht auf der Holliste (IDA-458).
   *
   * ⚠️ DER STAND HÄNGT AN DER ZÄHLUNG, NICHT NUR AM KNOPF. Steht in einem schon erledigten Fach
   * wieder eine ungezählte Zeile (ein Entwurf mit verworfener Zählung, IDA-445), ist es offen und
   * blind — aufgedeckt wird nur, was gezählt ist.
   */
  const fachInhalt = (fach: string) => ({
    ablesenImFach: ablesen.filter((p) => plombeFach(p) === fach),
    imFach: zaehlFolge.filter((p) => p.fachLabel === fach),
    bzImFach: bzImCheck.filter((b) => bzFach(b) === fach),
    geraeteImFach: geraeteImFach.filter((g) => geraetFach(g) === fach),
    setzenImFach: setzen.filter((p) => plombeFach(p) === fach),
  });
  const fachRest = (fach: string) => {
    const f = fachInhalt(fach);
    return f.ablesenImFach.filter((p) => !plombeErfasst(p)).length
      + f.imFach.filter((p) => !gezaehlt(p)).length
      + f.bzImFach.filter((b) => bzDa[b.id] === undefined).length
      + f.geraeteImFach.filter((g) => !geraetBeantwortet(geraeteState[g.id], g.selbsttest === true)).length;
  };
  const fachAufgedeckt = (fach: string) => fachStand[fach] !== undefined && fachRest(fach) === 0;
  const fachErledigt = (fach: string) => fachStand[fach] === "fertig" && fachRest(fach) === 0;
  const faecherOffen = faecher.filter((f) => !fachErledigt(f));
  const aktivesFach = offenesFach === undefined || (offenesFach !== null && !faecher.includes(offenesFach))
    ? (faecherOffen[0] ?? null)
    : offenesFach;
  const ortVon = (fach: string | null) => orte.find((o) => fach !== null && o.faecher.includes(fach));
  const offenerOrt = ortVon(aktivesFach) ?? orte.find((o) => o.tasche === ortWahl) ?? orte[0];
  /*
   * IDA-458 — WAS JETZT ZU HOLEN IST: jede Position in einem aufgedeckten Fach, an der noch etwas
   * fehlt. Niemand entscheidet das je Fach; ein Fach, das noch blind gezählt wird, verrät nichts
   * (IDA-219) und kommt dazu, sobald es gezählt ist.
   */
  const nochOffen = (p: CheckPos) => Math.max(0, luecke(p) - nfWert(p));
  const holOffen = soll.filter((p) => fachAufgedeckt(p.fachLabel) && nochOffen(p) > 0);
  const holTeile = holOffen.reduce((z, p) => z + nochOffen(p), 0);
  const holOeffnen = () => {
    setFehler(null);
    setHolAnsicht({ ids: holOffen.map((p) => p.id), teile: holTeile });
  };
  /** Der eine Knopf zur Holliste — steht nur, wenn es etwas zu holen gibt. */
  const holKnopf = (klasse: string) => holTeile > 0 && (
    <button type="button" className={`${s.knopf} ${klasse}`} onClick={holOeffnen} data-rolle="holen">
      Holen · {mehrzahl(holTeile, "Teil", "Teile")}
    </button>
  );

  const verfallChip = (wert: string) => {
    if (!wert) return null;
    const st = verfallStatus(wert, warn, new Date());
    return { ton: ampelTon(st.ampel), text: chargeText(st, wert) };
  };

  const hatArtikel = soll.length > 0;
  /*
   * IDA-441: IM KURZCHECK GIBT ES KEINEN PLOMBENSCHRITT MEHR. Jede Plombe steht als erste Zeile in
   * ihrem Fach im Zählschritt.
   * IDA-442: IM VOLLCHECK AUCH NICHT. Nachfüllen ist kein eigener Schritt mehr; aufgefüllt und
   * verplombt wird je Fach, gleich nach dem Aufdecken.
   */
  const schrittFolge: Phase[] = [
    ...(hatArtikel || bzImCheck.length > 0 || geraeteImFach.length > 0 || ablesen.length > 0 || setzen.length > 0
      ? (["zaehlen"] as const) : []),
    ...(geraeteOhneFach.length > 0 ? (["geraete"] as const) : []),
    ...(flaschen.length > 0 ? (["sauerstoff"] as const) : []),
  ];
  const aktivePhase: Phase = schrittFolge.includes(phase) ? phase : (schrittFolge[0] ?? "zaehlen");
  const idx = schrittFolge.indexOf(aktivePhase);
  const istLetzter = idx === schrittFolge.length - 1;
  const naechste = schrittFolge[idx + 1];

  // Jeder Wechsel — Schritt vor, Schritt zurueck, Fertig-Schirm — beginnt oben
  // (`nachOben`). Nicht beim ersten Aufbau: da steht die Seite ohnehin oben,
  // und ein ScanHinweis darueber (`helfer/check/page.tsx`) bliebe im Bild.
  // IDA-458: die Holliste ist eine eigene Ansicht. Zurück im Zählschritt steht wieder das Fach im
  // Bild, in dem man war — nicht der Seitenanfang.
  const ansicht = ergebnis ? "fertig" : holAnsicht ? "holen" : aktivePhase;
  const letzteAnsicht = useRef(ansicht);
  const offenesFachEl = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const vorher = letzteAnsicht.current;
    if (vorher === ansicht) return;
    letzteAnsicht.current = ansicht;
    if (vorher === "holen" && ansicht === "zaehlen" && offenesFachEl.current) {
      offenesFachEl.current.scrollIntoView?.({ block: "start" });
      return;
    }
    nachOben(kopf.current);
  }, [ansicht]);

  /*
   * IDA-377 — GERAETE UND DRUCK STARTEN LEER. Bis hier stand jedes Geraet auf „vorhanden, In Ordnung"
   * und jede Flasche auf ihrem Nennfuelldruck (gruen, 100 %), direkt neben „zuletzt gemessen: 40 bar".
   * Ein Tipp auf „Abschliessen" buchte dann eine volle Flasche, die niemand abgelesen hatte. Jetzt gilt
   * dasselbe wie beim Zaehlen (DRK-304): erst eine Antwort je Geraet und ein abgelesener Druck je
   * Flasche, dann geht es weiter. Der letzte Messwert bleibt ein Hinweis, keine Vorbelegung.
   */
  const geraetE = (id: string): CheckGeraetAntwort => geraeteState[id] ?? {};
  const setGeraet = (id: string, patch: Partial<CheckGeraetAntwort>) =>
    setGeraeteState((v) => ({ ...v, [id]: { ...(v[id] ?? {}), ...patch } }));
  /** IDA-484: nur die Geräte des Schritts „Geräte“; die mit Fach zählen im Fach (`fachRest`). */
  const geraeteOffen = geraeteOhneFach
    .filter((g) => !geraetBeantwortet(geraeteState[g.id], g.selbsttest === true)).length;

  /**
   * Eine Gerätezeile — im Schritt „Geräte“ und (IDA-484) im Zählschritt in ihrem Fach. Im Fach
   * steht keine Fach-Angabe darunter, und der erste Knopf ist das Sprungziel von „Nächste offene“.
   */
  function geraetZeile(g: CheckGeraet, imFach: boolean) {
    const e = geraetE(g.id);
    /*
     * IDA-461 — DER KASTEN LÄUFT AB. Das Datum steht auf dem Kasten als Monat; die Zeile zeigt, was
     * gespeichert ist, und nimmt eine Korrektur an (Kasten getauscht, Datum nie gepflegt). Ein
     * Angebot, kein Riegel: ohne lesbares Etikett geht der Check trotzdem zu Ende. Abgelaufen ist
     * rot und wird beim Abschluss ein Mangel (`bucheGeraeteAntworten`).
     */
    const ablauf = istKasten(g) && e.vorhanden !== false ? kastenAblauf(g.ablaufdatum ?? null, e.ablauf, new Date()) : null;
    const abgelaufen = ablauf?.stand.ueberfaellig === true;
    // IDA-434: dreiwertig wie beim Zaehlen — neutral, bis das Geraet beantwortet ist.
    const kreis = geraetAuffaellig(e) || (abgelaufen && geraetBeantwortet(e, g.selbsttest === true))
      ? s.pruefKreisFehl
      : geraetBeantwortet(e, g.selbsttest === true) ? s.pruefKreisOk : "";
    return (
      <div
        className={imFach ? `${s.zeile} ${s.zaehlZeile}` : s.zeile}
        key={imFach ? geraetSchluessel(g.id) : g.id}
        style={{ alignItems: "flex-start" }}
        data-rolle="geraet"
      >
        <div className={`${s.pruefKreis} ${kreis}`} />
        <div className={s.zeileHaupt}>
          <div className={s.zeileName}>
            {g.name}
            {gescannt.includes(g.id) && (
              <>{" "}<HelferChip ton="ok"><Ikone name="haken" groesse={13} />Nummer passt</HelferChip></>
            )}
          </div>
          {!imFach && fachAngabe(g.fachLabel)}
          {g.grund && <div className={s.grundZeile} data-rolle="geraet-grund">{g.grund}</div>}
          <div className={s.wahlReihe}>
            {/* ⚠️ `aria-pressed` UND der Haken sind die Zusage, dass die
                Auswahl nicht allein auf der Farbe steht: der Chiptext ist
                im gewaehlten wie im ungewaehlten Fall derselbe.
                IDA-434: kein Knopf „vorhanden" mehr — allein beantwortete er
                nichts; ein Zustand sagt es mit. */}
            {/* IDA-459: ein Fehltipp ist zurücknehmbar — ein zweiter Tipp auf „fehlt" macht das
                Gerät wieder unbeantwortet, und die Zustände bleiben daneben stehen. */}
            <button
              type="button"
              aria-pressed={e.vorhanden === false}
              data-rolle="geraet-fehlt"
              className={s.chipKnopf}
              ref={imFach ? (el) => {
                if (el) zaehlFelder.current.set(geraetSchluessel(g.id), el);
                else zaehlFelder.current.delete(geraetSchluessel(g.id));
              } : undefined}
              onClick={() => setGeraet(g.id, {
                vorhanden: e.vorhanden === false ? undefined : false, zustand: undefined, selbsttest: undefined,
              })}
            >
              <HelferChip ton={e.vorhanden === false ? "rot" : "grau"}>
                {e.vorhanden === false && <Ikone name="haken" groesse={13} />}fehlt
              </HelferChip>
            </button>
            {/* Ein Zustand sagt zugleich „vorhanden" — ein Tipp statt zwei, auch nach „fehlt". */}
            {ZUSTAENDE.map((z) => (
                <button
                  key={z}
                  type="button"
                  aria-pressed={e.zustand === z}
                  data-rolle="geraet-zustand"
                  className={s.chipKnopf}
                  onClick={() => setGeraet(g.id, { vorhanden: true, zustand: z })}
                >
                  <HelferChip ton={e.zustand === z ? zustandTon(z) : "grau"}>
                    {e.zustand === z && <Ikone name="haken" groesse={13} />}
                    {z}
                  </HelferChip>
                </button>
              ))}
          </div>
          {/* IDA-411: nur bei Geräten mit Selbsttest-Frage, und nur, wenn das Gerät da ist. */}
          {g.selbsttest === true && e.vorhanden !== false && (
            <div className={s.wahlReihe} data-rolle="geraet-selbsttest">
              <span className={s.wahlLabel}>Selbsttest</span>
              {([true, false] as const).map((ok) => (
                <button
                  key={String(ok)}
                  type="button"
                  aria-pressed={e.selbsttest === ok}
                  aria-label={`${g.name}: Selbsttest ${ok ? "bestanden" : "nicht bestanden"}`}
                  data-rolle={ok ? "geraet-selbsttest-ok" : "geraet-selbsttest-nicht-ok"}
                  className={s.chipKnopf}
                  onClick={() => setGeraet(g.id, { vorhanden: true, selbsttest: ok })}
                >
                  <HelferChip ton={e.selbsttest === ok ? (ok ? "ok" : "rot") : "grau"}>
                    {e.selbsttest === ok && <Ikone name="haken" groesse={13} />}
                    {ok ? "bestanden" : "nicht bestanden"}
                  </HelferChip>
                </button>
              ))}
            </div>
          )}
          {ablauf && (
            <div className={s.verfallZeile} data-rolle="geraet-ablauf">
              <span className={s.wahlLabel}>Läuft ab – steht auf dem Kasten</span>
              <input
                type="month"
                inputMode="numeric"
                pattern="\d{4}-\d{2}"
                aria-label={`Ablaufdatum ${g.name}`}
                value={e.ablauf ?? monatVon(g.ablaufdatum)}
                onChange={(ev) => setGeraet(g.id, { ablauf: ev.target.value })}
              />
              {/* Fehltipp verzeihbar (IDA-459): zurück auf das, was gespeichert ist. */}
              {e.ablauf !== undefined && e.ablauf !== monatVon(g.ablaufdatum) && (
                <button
                  type="button"
                  className={s.verfallLeeren}
                  aria-label={`${g.name}: Eingabe zum Ablaufdatum verwerfen`}
                  data-rolle="geraet-ablauf-verwerfen"
                  onClick={() => setGeraet(g.id, { ablauf: undefined })}
                >
                  <Ikone name="kreuz" groesse={20} />
                </button>
              )}
              <span className={s.kastenStand} data-rolle="geraet-ablauf-stand">
                {ablauf.stand.keinDatum ? (
                  <HelferChip ton="grau">kein Datum erfasst</HelferChip>
                ) : abgelaufen ? (
                  <HelferChip ton="rot">abgelaufen, galt bis {monatText(ablauf.monat)}</HelferChip>
                ) : (
                  <HelferChip ton={ablauf.stand.ampel === "gelb" ? "gelb" : "ok"}>
                    {ablauf.stand.ampel === "gelb" ? "läuft bald ab" : "gültig"} bis {monatText(ablauf.monat)}
                  </HelferChip>
                )}
              </span>
            </div>
          )}
          <input
            className={s.feld}
            placeholder="Bemerkung (optional)"
            aria-label={`Bemerkung ${g.name}`}
            value={e.bemerkung ?? ""}
            onChange={(ev) => setGeraet(g.id, { bemerkung: ev.target.value })}
          />
        </div>
      </div>
    );
  }

  /**
   * IDA-447 — Scan und falsche Geräte. Im Schritt „Geräte“; gibt es den nicht, weil jedes Gerät ein
   * Fach hat (IDA-484), am Ende des Zählschritts.
   */
  function geraeteScan() {
    return (
      <>
        <CheckGeraetScan fahrzeugId={fahrzeug.id} onTreffer={geraetGescannt} />
        {scanMeldung && (
          <p className={s.fussnote} role="status" data-rolle="geraet-scan-meldung">{scanMeldung}</p>
        )}
        {/* IDA-447: ein Gerät einer anderen Einheit — gemeldet wird es erst mit dem Abschluss. */}
        {fremdeGeraete.map((f) => (
          // Dieselbe Bauform wie der Hinweis „Dein Scan gilt hier nicht" (DRK-373): gelbe Kante, Tinte im Text.
          <div className={`${s.karte} ${s.scanHinweis}`} key={f.id} data-rolle="geraet-fremd">
            <div className={s.scanHinweisKopf}>
              <span className={s.scanHinweisZeichen}><Ikone name="warnung" /></span>
              {f.name} gehört zu {f.ort}
            </div>
            <p className={s.fussnote} style={{ margin: "0 0 8px" }}>
              Falsches Gerät. Der Check meldet es der Verwaltung, umgebucht wird es nicht.
            </p>
            <button
              type="button"
              className={`${s.knopf} ${s.knopfGeist}`}
              data-rolle="geraet-fremd-entfernen"
              onClick={() => setFremdeGeraete((v) => v.filter((x) => x.id !== f.id))}
            >
              Nicht melden
            </button>
          </div>
        ))}
      </>
    );
  }

  /*
   * IDA-447 — EIN SCAN IM GERÄTESCHRITT. Passt die Nummer zu einem Gerät der Liste, bekommt es den
   * Haken „Nummer passt“ und rückt ins Bild. Ein Gerät dieser Einheit, das heute nicht dran ist, kommt
   * dazu. Ein Gerät einer anderen Einheit steht als „falsches Gerät“ über der Liste und wird beim
   * Abschluss gemeldet. Reine Anzeige ist nur die Meldung darunter, nicht im Entwurf.
   */
  const [scanMeldung, setScanMeldung] = useState<string | null>(null);
  function geraetGescannt(t: CheckScanTreffer) {
    if (t.art === "fremd") {
      setFremdeGeraete((v) => (v.some((x) => x.id === t.geraet.id) ? v : [...v, t.geraet]));
      setScanMeldung(null);
      return;
    }
    const g = t.geraet;
    const schonDa = geraete.some((x) => x.id === g.id);
    if (!schonDa) {
      setGeraeteDazu((v) => [...v, {
        id: g.id, typ: g.typ, name: g.name, selbsttest: g.selbsttest, fachLabel: g.fachLabel,
        grund: "Gescannt, heute nicht dran",
      }]);
    }
    setGescannt((v) => (v.includes(g.id) ? v : [...v, g.id]));
    setScanMeldung(schonDa ? `Nummer passt: ${g.name}.` : `${g.name} ist dazugekommen. Prüf es mit.`);
  }

  /** `undefined` = noch nicht abgelesen. */
  const druckWert = (f: CheckFlasche): number | undefined => druck[f.id];
  const druckFalsch = (f: CheckFlasche) => {
    const d = druckWert(f);
    return d !== undefined && druckZuHoch(d, f.nennfuelldruckBar);
  };
  const flaschenOffen = flaschen.filter((f) => druckWert(f) === undefined).length;
  const flaschenFalsch = flaschen.filter(druckFalsch).length;

  /*
   * IDA-448 — DER VERFALL, DER FÜR DIESE FLASCHE GILT. Nach dem Tausch zählt nur das Etikett der
   * neuen Flasche (das gespeicherte Datum gehörte der alten); ohne Tausch das gespeicherte, und erst
   * wenn keins erfasst ist, das eingetragene. Dieselbe Regel wendet der Server beim Buchen an.
   */
  const o2VerfallGilt = (f: CheckFlasche): string | null => {
    const eingetragen = o2Verfall[f.id] && MONAT_REGEX.test(o2Verfall[f.id]) ? o2Verfall[f.id] : null;
    return tausch[f.id] ? eingetragen : (f.verfall ?? eingetragen);
  };
  const o2VerfallSt = (f: CheckFlasche) => {
    const v = o2VerfallGilt(f);
    return v ? o2VerfallStatus(v, warn.gelbTage, new Date()) : null;
  };
  /** Getauscht, aber das Etikett der neuen Flasche fehlt — der Server nähme es nicht an. */
  const tauschOhneVerfall = flaschen.filter((f) => tausch[f.id] && o2VerfallGilt(f) === null).length;
  const flascheTauschen = (f: CheckFlasche, an: boolean) => {
    setTausch((z) => ({ ...z, [f.id]: an }));
    // Der abgelesene Druck und ein eingetragenes Datum gehören zur Flasche von vorher.
    setDruck((z) => { const n = { ...z }; delete n[f.id]; return n; });
    setO2Verfall((z) => ({ ...z, [f.id]: "" }));
  };

  /*
   * IDA-377 — „GEHOLT" STARTET BEI 0 und ist keine Vorbelegung: „36 Teile aufs Fahrzeug" war sonst
   * bestaetigt, bevor jemand im Handlager war. IDA-426: auch der Sammelknopf „Alles geholt" ist weg;
   * jede Zeile bekommt ihren eigenen Tipp.
   */

  /*
   * IDA-377 — EIN OFFENER CHECK HAELT „ABMELDEN" AUF. Offen ist er, sobald etwas eingegeben ist und
   * solange er nicht abgeschlossen ist; der Knopf im Kopf fragt dann nach (`AbmeldenKnopf`).
   */
  const etwasEingegeben = [ist, nachfuell, geraeteState, druck, verfallState, plombenWert, plombeFehlt, bzDa, fachStand,
    tausch, o2Verfall]
    .some((z) => Object.keys(z).length > 0)
    || geraeteDazu.length > 0 || fremdeGeraete.length > 0;
  useOffenerVorgang(etwasEingegeben && !ergebnis);

  const zaehlung = (): CheckZaehlung => ({
    ist: Object.fromEntries(soll.map((p) => [p.id, istWert(p)])),
    nachfuell: Object.fromEntries(soll.map((p) => [p.id, nfWert(p)])),
    box: Object.fromEntries(soll.map((p) => [p.id, boxWert(p)])),
    // IDA-442: `checkNutzlast` sendet davon nur, was von `ist` abweicht.
    aufgedeckt: Object.fromEntries(soll.map((p) => [p.id, aufgedeckt[p.id]])),
    geraete: Object.fromEntries(geraeteAlle.map((g) => [g.id, geraetE(g.id)])),
    druck: Object.fromEntries(flaschen.map((f) => [f.id, druckWert(f)])),
    tausch,
    o2Verfall,
    bz: Object.fromEntries(bzImCheck.map((b) => [b.id, bzDa[b.id]])),
    /*
     * NUR die Artikel mit einer ÄNDERUNG — ein fehlender Eintrag lässt die Angabe unangetastet.
     * IDA-412: hat sich an EINEM Fach etwas geändert, gehen ALLE Fächer dieses Artikels mit dem
     * angezeigten Wert. Der Server rechnet daraus das früheste Datum des Artikels, und das soll aus
     * dem stammen, was auf dem Schirm stand, nicht aus einem Rest von vorher.
     */
    verfaelle: Object.fromEntries((() => {
      const geaendert = new Set(soll
        .filter((p) => verfallState[p.id] !== undefined && verfallState[p.id] !== verfallVorwert(p))
        .map((p) => p.artikelId));
      return soll
        .filter((p) => geaendert.has(p.artikelId))
        .map((p) => [p.id, verfallWert(p) || null]);
    })()),
  });

  function abschliessen() {
    /*
     * IDA-377 — DER RIEGEL GEHOERT DER FUNKTION, NICHT DEM KNOPF (wie `zurNachfuellung`, DRK-304). Ein
     * wiederhergestellter Entwurf kann auf einem spaeteren Schritt stehen als dem, der noch offen ist;
     * dann fuehrt der Tipp dorthin, statt Unbeantwortetes zu senden.
     */
    // IDA-442: jedes Fach muss erledigt sein — gezählt und „Fach fertig".
    if (faecherOffen.length > 0) { setPhase("zaehlen"); return; }
    if (geraeteOffen > 0) { setPhase("geraete"); return; }
    if (flaschenOffen > 0 || flaschenFalsch > 0 || tauschOhneVerfall > 0) { setPhase("sauerstoff"); return; }
    setFehler(null);
    const nutzlast = checkNutzlast({
      fahrzeugId: fahrzeug.id,
      positionen: soll.map((p) => ({ id: p.id, artikelId: p.artikelId, soll: p.soll })),
      geraete: geraeteAlle.map((g) => ({
        id: g.id, selbsttest: g.selbsttest === true,
        // IDA-461: der Erste-Hilfe-Kasten wird nach seinem Datum gefragt (seit IDA-490 im Schritt „Geräte").
        ...(istKasten(g) ? { ablaufMonat: monatVon(g.ablaufdatum) } : {}),
      })),
      flaschen: flaschen.map((f) => ({
        id: f.id, nennfuelldruckBar: f.nennfuelldruckBar, verfallErfasst: f.verfall != null,
      })),
      bz: bzImCheck,
      z: zaehlung(),
    });
    /*
     * FALLE 62/66 — EIN WURF ERREICHT HIER NIEMANDEN MEHR ALS ENGLISCHER SATZ:
     * `useEntwurf` faengt ihn, haelt die Sendung auf dem Geraet und versucht es
     * erneut; die Statuszeile im Fehlerbereich sagt „Nicht gesendet". Ein
     * erneutes Tippen auf „Abschliessen" zieht den Versuch vor und nimmt die
     * aktuelle Zaehlung mit (dieselbe Sendungs-ID).
     */
    entwurf.sende({
      ...nutzlast,
      art,
      // Kurzcheck: jede Plombe, abgelesen, neu eingetragen oder als fehlend
      // gemeldet (IDA-432). Vollcheck: nur die neu gesetzten.
      plomben: art === "kurz"
        ? ablesen.map((p) => ({ plombeId: p.id, nummer: plombeFehlt[p.id] ? null : plombeEingabe(p.id) }))
        : plomben
            .filter((p) => plombeEingabe(p.id) !== "")
            .map((p) => ({ plombeId: p.id, nummer: plombeEingabe(p.id) })),
      // IDA-447: gescannte Geräte anderer Einheiten — der Server meldet sie als „falsches Gerät“.
      ...(fremdeGeraete.length > 0 ? { fremdeGeraete: fremdeGeraete.map((f) => ({ geraetId: f.id })) } : {}),
    });
  }

  function erneuern() {
    setErneuerungsFehler(null);
    start(async () => {
      try {
        const r = await erneuereSitzung(erneuerungsCode);
        if (!r.ok) {
          setErneuerungsFehler(r.text);
          return;
        }
        // Danach tippt die Helferin erneut auf „Abschliessen" (§7.4.4).
        setFehler(null);
        setErneuerungsCode("");
      } catch {
        setErneuerungsFehler(NETZ_TEXT_CHECK);
      }
    });
  }

  /*
   * ⚠️ DIE KOPFZEILE NENNT DIE ART — AUF JEDEM SCHIRM (DRK-309,
   * Reviewrunde 11).
   *
   * Bis hierher stand die Art nur dort, wo ein Satz sie ohnehin brauchte
   * („Wie viel liegt wirklich in der Tasche") und in der Wahl davor. Das
   * reicht fuer den Regelfall und genau fuer den nicht, den dieser Befund
   * nennt: ein kaertchengebundenes Ziel mit bereits erfasstem Check, das NUR
   * Geraete oder NUR Sauerstoff traegt. Dann faellt die Wahl weg, die
   * Zaehlstrecke mit ihren art-bewussten Saetzen ebenso — und auf dem ganzen
   * Schirm steht ein blosser Name, der bei einer Tasche nichts ueber sie sagt.
   *
   * ⚠️ DIESELBE FORM WIE IN DER WAHL EINEN SCHIRM VORHER (`FahrzeugWahl`,
   * `einheitMeta`): „Name · Art · Kennung". Wer dort „Rucksack Betreuung ·
   * Tasche" angetippt hat, liest hier dieselbe Zeile wieder — eine zweite
   * Schreibweise waere an dieser Stelle ein eigener kleiner Zweifel.
   */
  /*
   * DIE UEBERSCHRIFT TRAEGT SEIT DRK-373 EIN `data-rolle="check-einheit"` — an
   * ALLEN SECHS Stellen, an denen sie steht.
   *
   * ⚠️ DER GRUND IST NICHT KOSMETIK: seit DRK-373 steht der Name der
   * GEBUNDENEN Einheit auf diesem Schirm zweimal — hier und im Hinweis
   * „dein Scan gilt hier nicht" (`_ui/ScanHinweis.tsx`). Ein e2e-Greifer ueber
   * den blossen Text traf damit zwei Elemente und riss an Playwrights
   * Strict-Mode; er liess sich mit `.first()` beruhigen, und DANN haette er
   * gruen behauptet „der Check laeuft auf meiner Einheit", waehrend er in
   * Wahrheit den HINWEIS gelesen hat — also genau die Verwechslung, gegen die
   * DRK-373 geschrieben ist, nur im Test.
   *
   * ⚠️ AN ALLEN SECHS, NICHT NUR AN DER ERSTEN. Welche Phase die erste ist,
   * haengt an der Bestueckung (`schrittFolge`), und die beiden Endschirme
   * tragen ihre eigene. Ein Greifer, der nur im Zaehlschritt traegt, ist in
   * einer Einheit ohne Soll-Artikel still weg — dieselbe Begruendung, aus der
   * `letzterCheckZeile` an JEDEM Schritt steht.
   */
  const kopfEinheit = `${fahrzeug.name} · ${einheitMeta(fahrzeug)}`;

  // ——— Fahrzeug ohne Soll, Geraet und Flasche ———
  if (schrittFolge.length === 0) {
    return (
      <>
        <div className={s.schirmKopf} ref={kopf} data-rolle="check-einheit">{kopfEinheit}</div>
        <LeerZustand
          titel="Nichts zu prüfen"
          text={
            `Für ${dieseEinheit(fahrzeug.einheitenart)} ist weder ein Soll noch ein Gerät noch eine Sauerstoffflasche ` +
            "hinterlegt. Die Verwaltung pflegt die Bestückung."
          }
          /*
           * DER RUECKWEG WIRD GETAUSCHT, NICHT VERSTECKT (DRK-302, DRK-376).
           * Fuehrt die Wahl auf DIESELBE Einheit zurueck, waere „Andere
           * Einheit" ein Knopf, der nichts tut — und er ist hier die einzige
           * Handlung des Schirms neben der Reiterleiste. `weg` ist Pflicht-Prop
           * (§11.7), ein Weglassen ist also ohnehin keine Option; die Entnahme
           * ist der Ort, an dem es fuer diese Sitzung wirklich weitergeht.
           */
          weg={andereEinheitErreichbar
            ? { href: "/helfer/check", text: "Andere Einheit" }
            : { href: "/helfer", text: "Zur Entnahme" }}
        />
      </>
    );
  }

  // ——— Fertig ———
  if (ergebnis) {
    const alles =
      ergebnis.offen === 0 &&
      ergebnis.geraeteAuffaellig === 0 &&
      ergebnis.flaschenAuffaellig === 0 &&
      ergebnis.verfallAuffaellig === 0 &&
      ergebnis.flaschenNichtBewertbar === 0 &&
      (ergebnis.flaschenAbgelaufen ?? 0) === 0 &&
      ergebnis.plombenOffen === 0;
    /*
     * IDA-377 — WARUM ETWAS FEHLT. Bis hier hiess es immer „Das Handlager hatte nicht genug", auch
     * wenn bewusst nichts geholt wurde und das Handlager voll war. Je Artikel getrennt: was das
     * Handlager hergegeben haette und nicht geholt wurde, und was es gar nicht hatte.
     */
    const ursache = { nichtGeholt: 0, handlagerLeer: 0 };
    for (const artikelId of new Set(soll.map((p) => p.artikelId))) {
      const pos = soll.filter((p) => p.artikelId === artikelId);
      const luecke = pos.reduce((z, p) => z + Math.max(0, p.soll - istWert(p)), 0);
      const geholt = pos.reduce((z, p) => z + nfWert(p), 0);
      const machbar = Math.min(luecke, pos[0].handlagerBestand);
      ursache.nichtGeholt += Math.max(0, machbar - geholt);
      ursache.handlagerLeer += luecke - machbar;
    }
    const inEinheit = inDerEinheit(fahrzeug.einheitenart);
    const zuVielHier = merkliste.filter((e) => e.fahrzeugId === fahrzeug.id && soll.some((p) => p.id === e.sollPositionId));
    const gemeldet = [
      ...geraeteAlle.filter((g) => geraetAuffaellig(geraeteState[g.id]))
        .map((g) => `${g.name} (${geraeteState[g.id]?.vorhanden === false ? "fehlt" : "defekt"})`),
      ...bzImCheck.filter((b) => bzDa[b.id] === false).map((b) => `${b.name} (fehlt)`),
      ...fremdeGeraete.map((f) => `${f.name} (falsches Gerät)`),
    ];
    return (
      <>
        <div className={s.schirmKopf} ref={kopf} data-rolle="check-einheit">{kopfEinheit} · Fertig</div>
        <div className={`${s.karte} ${s.kartePad}`} data-rolle="check-ergebnis">
          <div className={s.zeileName}>{art === "kurz" ? "Kurzcheck" : "Vollcheck"} abgeschlossen</div>
          <div className={s.zeileMeta}>
            {/* Ohne Soll-Bestueckung gab es nichts nachzufuellen — ein Chip
                „0 aus Handlager geholt" waere eine Aussage ueber Arbeit, die
                nie stattgefunden hat. */}
            {hatArtikel && (
              <HelferChip ton="ok">{ergebnis.nachgefuellt} aufgefüllt</HelferChip>
            )}
            {ergebnis.inBox > 0 && (
              <HelferChip ton="ok">{ergebnis.inBox} in die Entnahmebox gelegt</HelferChip>
            )}
            {ergebnis.offen > 0 && (
              <HelferChip ton="rot">{ergebnis.offen} {ergebnis.offen === 1 ? "fehlt" : "fehlen"} noch</HelferChip>
            )}
            {ergebnis.geraeteAuffaellig > 0 && (
              <HelferChip ton="rot">{mehrzahl(ergebnis.geraeteAuffaellig, "Gerät", "Geräte")} auffällig</HelferChip>
            )}
            {ergebnis.flaschenAuffaellig > 0 && (
              <HelferChip ton="rot">{mehrzahl(ergebnis.flaschenAuffaellig, "Flasche", "Flaschen")} wechseln</HelferChip>
            )}
            {/* IDA-448: ein Server von vor IDA-448 kennt beide Zahlen nicht. */}
            {(ergebnis.flaschenAbgelaufen ?? 0) > 0 && (
              <HelferChip ton="rot">
                {mehrzahl(ergebnis.flaschenAbgelaufen, "Flasche", "Flaschen")} abgelaufen
              </HelferChip>
            )}
            {(ergebnis.flaschenGetauscht ?? 0) > 0 && (
              <HelferChip ton="ok">
                {mehrzahl(ergebnis.flaschenGetauscht, "Flasche", "Flaschen")} getauscht
              </HelferChip>
            )}
            {ergebnis.flaschenNichtBewertbar > 0 && (
              <HelferChip ton="grau">
                {mehrzahl(ergebnis.flaschenNichtBewertbar, "Flasche", "Flaschen")} nicht bewertbar
              </HelferChip>
            )}
            {ergebnis.verfallAuffaellig > 0 && (
              <HelferChip ton="gelb">{ablaufText(ergebnis.verfallAuffaellig)}</HelferChip>
            )}
            {ergebnis.plombenOffen > 0 && (
              <HelferChip ton="gelb">{mehrzahl(ergebnis.plombenOffen, "Plombe", "Plomben")} offen</HelferChip>
            )}
            {ergebnis.plombenGesetzt > 0 && (
              <HelferChip ton="ok">{mehrzahl(ergebnis.plombenGesetzt, "Plombe", "Plomben")} gesetzt</HelferChip>
            )}
            {alles && <HelferChip ton="ok">Alles in Ordnung</HelferChip>}
          </div>

          {/*
            NEU (§7.9.4): `umlagerung` kappt STILL an der Verfuegbarkeit, und der
            Helfer hat die Teile IN DER HAND. Ohne diesen Satz legt er sie ins
            Fahrzeug und das Journal weiss es nicht.
          */}
          {ergebnis.nachgefuellt < ergebnis.nachfuellBestaetigt && (
            <p className={s.fussnote}>
              Nur {ergebnis.nachgefuellt} von {ergebnis.nachfuellBestaetigt} Teilen gebucht, das
              {" "}{lager.name} war inzwischen leer. Sag der Verwaltung Bescheid.
              
            </p>
          )}
          {/* IDA-444: was zu viel an Bord bleibt, und dass dieses Gerät daran erinnert. */}
          {zuVielHier.length > 0 && (
            <p className={s.fussnote} data-rolle="ueberbestand-fertig">
              Zu viel an Bord:{" "}
              {zuVielHier.map((e) => `${e.menge} × ${e.artikelName} (${e.fachLabel})`).join(", ")}.
              {" "}Dieses Gerät erinnert dich zwei Tage lang auf der Startseite daran.
            </p>
          )}
          {ergebnis.offen > 0 && (
            <p className={s.fussnote} data-rolle="offen-grund">
              {ursache.handlagerLeer === 0 && ursache.nichtGeholt > 0
                ? `${grossAmAnfang(inEinheit)} fehlen noch ${ergebnis.offen} Teile. Es wurde nicht aufgefüllt.`
                : ursache.nichtGeholt === 0 && ursache.handlagerLeer > 0
                  ? `${grossAmAnfang(inEinheit)} fehlen noch ${ergebnis.offen} Teile. Das ${lager.name} hatte nicht`
                    + " genug. Sag der Verwaltung Bescheid."
                  : ursache.nichtGeholt > 0
                    ? `${grossAmAnfang(inEinheit)} fehlen noch ${ergebnis.offen} Teile: ${ursache.nichtGeholt} nicht `
                      + `aufgefüllt, ${ursache.handlagerLeer} nicht im ${lager.name}.`
                    : `${grossAmAnfang(inEinheit)} fehlen noch ${ergebnis.offen} Teile.`}
            </p>
          )}
          {ergebnis.geraeteAuffaellig > 0 && (
            <p className={s.fussnote} data-rolle="geraete-gemeldet">
              {/* IDA-377: der Check legt den Mangel selbst an. Ein Server von vor IDA-377 meldet 0. */}
              {(ergebnis.geraeteGemeldet ?? 0) < ergebnis.geraeteAuffaellig
                ? "Fehlende oder defekte Geräte: Sag der Verwaltung Bescheid."
                : gemeldet.length === 0
                  ? "An die Verwaltung gemeldet."
                  : `An die Verwaltung gemeldet: ${gemeldet.join(", ")}.`}
            </p>
          )}
          {ergebnis.flaschenAuffaellig > 0 && (
            <p className={s.fussnote}>
              Tausch die Flaschen oder sag der Verwaltung Bescheid.
            </p>
          )}
          {(ergebnis.flaschenAbgelaufen ?? 0) > 0 && (
            <p className={s.fussnote} data-rolle="o2-abgelaufen-gemeldet">
              Abgelaufene Flaschen sind an die Verwaltung gemeldet. Tausch sie gegen volle
              Reserveflaschen aus dem Handlager.
            </p>
          )}
          {ergebnis.flaschenNichtBewertbar > 0 && (
            <p className={s.fussnote}>
              Für diese Flaschen fehlt der Nennfülldruck. Der Druck ist trotzdem gespeichert.
              
            </p>
          )}
          {ergebnis.plombenOffen > 0 && (
            <p className={s.fussnote}>
              Offene Plomben gelten ab jetzt nicht mehr. Sag der Verwaltung Bescheid; der nächste
              Check trägt die neue Nummer ein.
            </p>
          )}
          {ergebnis.verfallAuffaellig > 0 && (
            <p className={s.fussnote}>
              Tausch, was bald abläuft oder abgelaufen ist, oder sag der Verwaltung Bescheid.
              
            </p>
          )}
        </div>

        {/*
          IDA-442: KEINE EINRÄUMLISTE MEHR. Sie stand hier, weil nach dem eigenen Schritt
          „Nachfüllen" oft erst nach dem Bestätigen eingeräumt wurde (IDA-226). Jetzt wird je Fach
          gleich nach dem Aufdecken aufgefüllt, und die Holliste nennt das Zielfach vor dem Abschluss.
        */}
        {/*
          ZWEI LINKS statt eines Zustandsresets ueber sieben Setter (`:210`,
          §7.9.1). Ein Seitenaufbau ist hier ohnehin gewollt — DIE BESTAENDE
          HABEN SICH GERADE GEAENDERT. AEUSSERE Pfade, beide.

          ⚠️ `encodeURIComponent` (Befund 31): T80 baut dieselbe URL und
          begruendet die Kodierung damit, dass ein importierter Alt-Bestand
          andere IDs tragen kann — ein rohes `?fz=a b` erzeugt eine kaputte URL.
          „Nochmal dieses Fahrzeug" fuehrt auf exakt denselben Pfad; die Gefahr
          besteht hier unveraendert.
        */}
        <Link
          className={`${s.knopf} ${s.knopfGeist}`}
          href={`/helfer/check?fz=${encodeURIComponent(fahrzeug.id)}`}
          data-rolle="nochmal"
        >
          Nochmal {dieseEinheit(fahrzeug.einheitenart)}
        </Link>
        {/*
          NUR, WENN ES EINE ANDERE GIBT (DRK-302, DRK-376). Gibt die Wahl
          dieselbe Einheit zurueck — gebundenes Kaertchen ODER genau eine aktive
          Einheit —, fuehrte der Knopf sichtbar nach nirgendwo.

          ⚠️ HIER WIRD VERSTECKT UND NICHT GETAUSCHT, anders als im Leerzustand
          darueber und in `BoxAbgabe`: dieser Schirm behaelt seinen Ausgang
          ohnehin. „Nochmal diese Einheit" bleibt in BEIDEN Lagen stehen — es ist
          der Weg, mit dem die Helferin nach einer Buchung frische Bestaende
          sieht —, und ein zweites „Zur Entnahme" daneben waere ein zweiter
          Ausgang statt eines Ersatzes.
        */}
        {andereEinheitErreichbar && (
          <Link className={`${s.knopf} ${s.knopfGeist}`} href="/helfer/check" data-rolle="anderes">
            Andere Einheit
          </Link>
        )}
      </>
    );
  }

  /**
   * DIE HERKUNFTSZEILE DES SCHRITTS — DRK-306, AK1.
   *
   * Sie steht auf JEDEM Schritt und nicht nur auf dem ersten: welcher Schritt
   * der erste ist, haengt an der Bestueckung (`schrittFolge`), und ein Fahrzeug
   * ohne Soll-Artikel faengt bei „Geraete" an. Eine Zeile, die nur im
   * Zaehlschritt steht, waere dort ersatzlos weg — „sichtbar" waere dann eine
   * Aussage ueber die Bestueckung statt ueber die Oberflaeche.
   *
   * Sie macht zugleich den Satz der Einleitungskarte ueberpruefbar: dort steht
   * „Das Verfallsdatum kommt aus dem letzten Check", und ohne Zeitpunkt kann
   * niemand beurteilen, ob dieser Stand von gestern oder vom Vorjahr ist.
   */
  const letzterCheckZeile = (
    <div className={s.letzterCheck} data-rolle="letzter-check">
      {/* IDA-222: die Art steht auf JEDEM Schritt, aus demselben Grund wie die Herkunftszeile. */}
      <b data-rolle="check-art">{art === "kurz" ? "Kurzcheck" : "Vollcheck"}</b>
      {" · "}
      {letzterCheckText === null
        ? `Noch kein Check erfasst — das ist der erste für ${dieseEinheit(fahrzeug.einheitenart)}.`
        : `Letzter Check: ${letzterCheckText}`}
      {entwurfMeldung?.art === "wiederhergestellt" && (
        <>
          {" · "}
          <span data-rolle="entwurf-hinweis">{entwurfMeldung.text}</span>{" "}
          <button
            className={s.entwurfVerwerfen}
            type="button"
            onClick={entwurf.verwerfen}
            data-rolle="entwurf-verwerfen"
          >
            Neu beginnen
          </button>
        </>
      )}
    </div>
  );
  /** IDA-452: Einheit und Herkunftszeile teilen sich eine Zeile (am Telefon bricht sie um), darunter die Schritte. */
  const schrittKopf = (zusatz: string) => (
    <>
      <div className={s.checkKopf}>
        <div className={s.schirmKopf} ref={kopf} data-rolle="check-einheit">{kopfEinheit}{zusatz}</div>
        {letzterCheckZeile}
      </div>
      <Schritte folge={schrittFolge} aktiv={aktivePhase} />
    </>
  );

  /*
   * IDA-358: „Nicht gesendet" steht dort, wo der Abschluss steht — mit der Zeit
   * bis zum naechsten Versuch. „Abschliessen" daneben zieht ihn vor.
   */
  const sendeBereich = !fehler && entwurfMeldung && entwurfMeldung.art !== "wiederhergestellt" && (
    <div className={`${s.karte} ${s.kartePad}`}>
      <div className={s.gateFehler} data-rolle="check-fehler" data-art={entwurfMeldung.art} role="status">
        {entwurfMeldung.text}
      </div>
    </div>
  );

  /** Der Fehlerbereich am Abschluss — samt Inline-Erneuerung (§7.4.4). */
  const fehlerBereich = !fehler ? sendeBereich : (
    <div className={`${s.karte} ${s.kartePad}`}>
      <div className={s.gateFehler} data-rolle="check-fehler" role="status">
        {/*
          DER SATZ DES SERVERS GILT — AUSSER FUER DEN KONTO-WEG (DRK-305).
          `RIEGEL_TEXTE.sitzung` lautet woertlich „Scanne das Kaertchen erneut";
          wer angemeldet zaehlt, hat keins. Die Herkunft kennt nur diese Seite,
          also setzt sie hier den richtigen Satz ein.
        */}
        {kontoZugang && fehler.grund === "sitzung" ? ANMELDUNG_TEXT : fehler.text}
      </div>
      {kontoZugang && fehler.grund === "sitzung" && (
        /*
          NEUER TAB, und das ist die ganze Zusage: der Zaehlstand liegt im
          Client. `rel="noreferrer"` gehoert zu `target="_blank"` — ohne es
          bekaeme die Zielseite `window.opener`.
        */
        <p className={s.fussnote}>
          <a href="/verwaltung" target="_blank" rel="noreferrer" data-rolle="check-anmelden">
            Verwaltung in neuem Tab öffnen
          </a>
        </p>
      )}
      {darfKaertchenErneuern(fehler.grund, kontoZugang) && (
        <div data-rolle="erneuern">
          <p className={s.fussnote}>
            Kärtchen erneut eingeben — <b>die gezählten Mengen bleiben stehen.</b>
          </p>
          <div className={s.feldZeile}>
            <input
              className={s.codefeld}
              autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              autoComplete="off"
              maxLength={CODEFELD_LAENGE}
              pattern={CODEFELD_MUSTER}
              placeholder={CODEFELD_PLATZHALTER}
              aria-label="Zugangscode"
              value={erneuerungsCode}
              onChange={(e) => setErneuerungsCode(e.target.value)}
              data-rolle="erneuern-code"
            />
            <button
              className={`${s.knopf} ${s.knopfTinte}`}
              type="button"
              disabled={laeuft}
              onClick={erneuern}
              data-rolle="erneuern-weiter"
            >
              Weiter
            </button>
          </div>
          {erneuerungsFehler && (
            <div className={s.gateFehler} data-rolle="erneuern-fehler" role="status">
              {erneuerungsFehler}
            </div>
          )}
        </div>
      )}
    </div>
  );

  /** Der Zähler „aufgefüllt" — im Fach oder auf der Holliste, derselbe Zustand. */
  const auffuellZaehler = (p: CheckPos) => (
    <div className={s.nfGeholt}>
      {/* Eingetragen wird, was WIRKLICH aufgefüllt ist — die Buchung folgt der Wirklichkeit, nicht
          dem Vorschlag. IDA-377: er beginnt bei 0. IDA-444: kein Deckel bei der Lücke mehr. */}
      <Stepper
        wert={nfWert(p)}
        min={0}
        beschriftung={`aufgefüllt ${p.artikelName}`}
        setWert={(v) => setNachfuell((z) => ({ ...z, [p.id]: v }))}
      />
      <small>aufgefüllt</small>
    </div>
  );

  /** IDA-442: die neue Plombe im Vollcheck — gesetzt, wenn das Fach voll ist. */
  const plombeSetzenZeile = (p: CheckPlombe) => (
    <div className={s.zeile} key={`setzen:${p.id}`} data-rolle="plombe-setzen">
      <div className={`${s.pruefKreis} ${plombeEingabe(p.id) !== "" ? s.pruefKreisOk : ""}`} />
      <div className={s.zeileHaupt}>
        <div className={s.zeileName}>Plombe {p.bezeichnung}</div>
        <div className={s.zeileMeta}><span>Neu verplomben, wenn alles drin ist</span></div>
      </div>
      <div className={s.verfallZeile}>
        <input
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label={`Neue Plombennummer ${p.bezeichnung}`}
          placeholder="Neue Plombennummer"
          value={plombenWert[p.id] ?? ""}
          onChange={(e) => setPlombenWert((v) => ({ ...v, [p.id]: e.target.value }))}
          data-rolle="plombe-nummer"
        />
      </div>
    </div>
  );

  // Die Warnung nur dort, wo jemand von Hand mehr einträgt, als das Handlager für den Artikel hergibt.
  const knapp = (() => {
    const je = new Map<string, { verfuegbar: number; gewuenscht: number }>();
    for (const p of soll) {
      const e = je.get(p.artikelId) ?? { verfuegbar: p.handlagerBestand, gewuenscht: 0 };
      e.gewuenscht += nfWert(p);
      je.set(p.artikelId, e);
    }
    return [...je.values()].some((e) => e.gewuenscht > e.verfuegbar);
  })();
  /*
   * ⚠️ Diese Warnung erscheint erst, wenn jemand von Hand mehr einträgt, als das Handlager für
   * diesen Artikel hergibt: dann kappt die Buchung serverseitig, und er soll es VORHER wissen.
   */
  const knappHinweis = knapp && (
    <div className={`${s.karte} ${s.kartePad}`} data-rolle="nf-knappheit">
      <span className={`${s.chip} ${s.gelb} ${s.warnhinweis}`} data-rolle="helfer-chip">
        Mehr eingetragen, als im {lager.name} liegt. Gebucht wird nur, was da ist.
      </span>
    </div>
  );

  /*
   * ——— DIE HOLLISTE (IDA-458) ———
   * Entscheidung 08.12.2026: niemand entscheidet mehr je Fach, ob er gleich oder später holt. Was im
   * Fach nicht aufgefüllt wird, steht von selbst hier; der Knopf „Holen · n Teile" öffnet die Liste
   * aus jedem Schritt. Sie zeigt den Stand beim Öffnen: alles, was in den bis dahin gezählten Fächern
   * fehlt, in EINEM Gang aus dem Handlager, sortiert nach Handlager-Fach. Jede Zeile nennt, wohin es
   * gehört. Der Zähler „aufgefüllt" ist derselbe Zustand wie im Fach.
   */
  if (holAnsicht) {
    const positionen = soll.filter((p) => holAnsicht.ids.includes(p.id));
    const zielFaecher = new Set(positionen.map((p) => p.fachLabel));
    // IDA-476: gruppiert nach dem Platz, an dem zuerst geholt wird, in der Folge der Schränke.
    const gruppen = (() => {
      const je = new Map<string, { rang: PlatzRang; zeilen: CheckPos[] }>();
      for (const p of positionen) {
        const weg = holWegVon(p);
        const g = je.get(weg.erst) ?? { rang: weg.erstRang, zeilen: [] };
        g.zeilen.push(p);
        je.set(weg.erst, g);
      }
      return [...je.entries()]
        .sort(([, a], [, b]) => vergleichePlatzRang(a.rang, b.rang))
        .map(([platz, g]) => ({ platz, zeilen: g.zeilen }));
    })();
    // IDA-442: im Vollcheck wird neu verplombt, wenn alles drin ist — also auch hier, nach dem Einräumen.
    const plombenHier = setzen.filter((p) => zielFaecher.has(plombeFach(p)));
    const uebrig = positionen.reduce((z, p) => z + nochOffen(p), 0);
    const ungezaehlt = faecher.filter((f) => !fachAufgedeckt(f)).length;
    const zurueck = () => setHolAnsicht(null);
    return (
      <>
        <div className={s.schirmKopf} ref={kopf} data-rolle="check-einheit">{kopfEinheit} · Holliste</div>
        <button
          className={`${s.knopf} ${s.knopfGeist} ${s.zurueckKnopf}`}
          type="button"
          onClick={zurueck}
          data-rolle="holliste-zurueck"
        >
          ← Zurück zum Check
        </button>
        <div className={`${s.karte} ${s.kartePad}`} data-rolle="holliste-stand">
          <div className={s.zeileName}>
            Stand jetzt: {mehrzahl(holAnsicht.teile, "Teil", "Teile")} für{" "}
            {mehrzahl(zielFaecher.size, "Fach", "Fächer")}.
          </div>
          <p className={s.fussnote} style={{ margin: "4px 0 0" }}>
            Hol alles in einem Gang aus dem {lager.name}, räum es ins angegebene Fach und trag ein, was du
            aufgefüllt hast.
            {ungezaehlt > 0 && (
              <span data-rolle="holliste-ungezaehlt">
                {" "}{ungezaehlt === 1 ? "1 Fach ist" : `${ungezaehlt} Fächer sind`} noch nicht gezählt – was dort
                fehlt, steht hier, sobald du {ungezaehlt === 1 ? "es" : "sie"} gezählt hast.
              </span>
            )}
          </p>
        </div>
        <div className={s.fachraster} data-rolle="holliste">
          {gruppen.map(({ platz, zeilen }) => (
            <div key={platz} data-rolle="hol-fach">
              <div className={s.fachKopf}>{platz}</div>
              <div className={s.karte}>
                {zeilen.map((p) => (
                  <div className={`${s.nfZeile} ${s.nfBand}`} key={p.id} data-rolle="nf-zeile">
                    <div className={s.zeileHaupt}>
                      <div className={s.zeileName}>{p.artikelName}</div>
                      <div className={s.nfAuftrag} data-rolle="nf-fehlt">
                        <b className={s.nfZahl}>{luecke(p)}</b> {luecke(p) === 1 ? "fehlt" : "fehlen"}
                      </div>
                      {Math.min(luecke(p), p.handlagerBestand) === 0 && (
                        <div className={s.nfWoher}><HelferChip ton="rot">Im {lager.name} ist nichts da</HelferChip></div>
                      )}
                      {p.handlagerBestand > 0 && p.handlagerBestand < luecke(p) && (
                        <div className={s.nfWoher} data-rolle="nf-knapp">
                          <HelferChip ton="gelb">Im {lager.name} sind nur {p.handlagerBestand}</HelferChip>
                        </div>
                      )}
                      {p.handlagerBestand > 0 && <NachfuellHinweis rest={holWegVon(p).rest} />}
                      <div className={s.nfWoher} data-rolle="hol-ziel">
                        <span>Einräumen in</span>
                        <span className={s.fach}>{fachVoll(p.fachLabel)}</span>
                        {lageJeFach.get(p.fachLabel) && <span>{lageJeFach.get(p.fachLabel)}</span>}
                      </div>
                    </div>
                    {auffuellZaehler(p)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {plombenHier.length > 0 && (
          <div className={s.karte} data-rolle="hol-plomben">
            {plombenHier.map(plombeSetzenZeile)}
          </div>
        )}
        {knappHinweis}
        {/* Hell wie der Zählstand: die tintige Leiste heißt „Weiter/Abschließen", und das ist dies nicht. */}
        <div className={s.zaehlStand} data-rolle="holliste-leiste">
          <div className={s.zaehlStandText} data-rolle="holliste-rest">
            <b>{uebrig === 0 ? "Alles aufgefüllt" : `Noch ${mehrzahl(uebrig, "Teil", "Teile")} offen`}</b>
            {uebrig > 0 && <div className={s.zaehlStandNotiz}>Was offen bleibt, meldet der Check der Verwaltung</div>}
          </div>
          <button className={`${s.knopf} ${s.knopfTinte}`} type="button" onClick={zurueck} data-rolle="holliste-fertig">
            Zurück zum Check
          </button>
        </div>
      </>
    );
  }

  /** IDA-458: „Holen" auch in den Schritten nach dem Zählen — direkt über „Weiter/Abschließen". */
  const holZeile = holTeile > 0 && <div className={s.holZeile}>{holKnopf(s.knopfGeist)}</div>;

  // ——— Schritt: Zählen und Auffüllen (IDA-442) ———
  if (aktivePhase === "zaehlen") {
    const ablaufend = zaehleAblaufende(
      Object.fromEntries(soll.map((p) => [p.id, verfallWert(p) || null])),
      warn,
      new Date(),
    );

    /*
     * „WEITERZAEHLEN" (bis 2026-12 „Naechste offene") — IDA-233. Bei 210 Positionen war die Frage
     * „welche fehlt noch?" nur durch Scrollen zu beantworten. Seit IDA-442 springt er im offenen Fach
     * zur ersten offenen Zeile — oder, ist dort alles gezählt, zu seinem Knopf — und sonst ins
     * nächste offene Fach. Der Fokus geht ins Zahlenfeld: am Telefon öffnet das die Zifferntastatur.
     * `preventScroll`, weil `scrollIntoView` die Zeile schon mittig gestellt hat.
     */
    const springeZu = (ziel: HTMLElement | null | undefined) => {
      if (!ziel) return;
      ziel.scrollIntoView?.({ block: "center" });
      ziel.focus({ preventScroll: true });
    };
    /** Die Zeilen eines Fachs in der Reihenfolge auf dem Schirm, mit ihrem Sprungschlüssel. */
    const reiheIm = (fach: string) => {
      const f = fachInhalt(fach);
      return [
        // IDA-441: die Plombe des Fachs zuerst, sie wird vor dem Öffnen abgelesen.
        ...f.ablesenImFach.map((p) => ({ key: plombeSchluessel(p.id), offen: !plombeErfasst(p) })),
        ...f.imFach.map((p) => ({ key: p.id, offen: !gezaehlt(p) })),
        // IDA-433: nach dem Material die BZ-Geräte.
        ...f.bzImFach.map((b) => ({ key: bzSchluessel(b.id), offen: bzDa[b.id] === undefined })),
        // IDA-484: zuletzt die Geräte des Fachs.
        ...f.geraeteImFach.map((g) => ({
          key: geraetSchluessel(g.id), offen: !geraetBeantwortet(geraeteState[g.id], g.selbsttest === true),
        })),
      ];
    };
    /** Der Schlüssel des Knopfs am Fachende („Fach gezählt" bzw. „Fach fertig"). */
    const fachKnopfSchluessel = (fach: string) => `fach:${fach}`;
    /** Wohin es in einem Fach geht: zur ersten offenen Zeile, sonst zu seinem Knopf. */
    const zielIm = (fach: string) => reiheIm(fach).find((r) => r.offen)?.key ?? fachKnopfSchluessel(fach);
    const wechsleOrt = (fach: string) => {
      const ziel = ortVon(fach);
      neuerOrt.current = mitAbschnitten && ziel !== offenerOrt;
      setOrtWahl(ziel?.tasche ?? null);
    };
    /** Klappt ein Fach auf und setzt den Fokus darin, sobald es im Baum steht. */
    const oeffne = (fach: string | null) => {
      setOffenesFach(fach);
      if (fach === null) return;
      wechsleOrt(fach);
      if (fach === aktivesFach) springeZu(zaehlFelder.current.get(zielIm(fach)));
      else sprungNachRender.current = zielIm(fach);
    };
    const weiterzaehlen = () => {
      const fach = aktivesFach !== null && !fachErledigt(aktivesFach) ? aktivesFach
        : offenerOrt?.faecher.find((f) => !fachErledigt(f)) ?? faecherOffen[0];
      if (fach !== undefined) oeffne(fach);
    };
    /**
     * Enter im Feld: die nächste Zeile im Fach, nach der letzten der Knopf am Fachende — dort steht
     * „Fach gezählt", sobald nichts mehr offen ist.
     */
    const nachZeile = (key: string) => {
      const fach = aktivesFach;
      if (fach === null) return;
      const reihe = reiheIm(fach);
      const folgende = reihe[reihe.findIndex((r) => r.key === key) + 1];
      if (folgende) springeZu(zaehlFelder.current.get(folgende.key));
      else springeZu(zaehlFelder.current.get(zielIm(fach)));
    };
    const fachKnopfRef = (fach: string) => (el: HTMLButtonElement | null) => {
      if (el) zaehlFelder.current.set(fachKnopfSchluessel(fach), el);
      else zaehlFelder.current.delete(fachKnopfSchluessel(fach));
    };

    /*
     * „FACH GEZÄHLT" — DER RIEGEL GEHÖRT DER FUNKTION, NICHT DEM KNOPF (DRK-304). Der Knopf steht
     * erst da, wenn das Fach gezählt ist; ein zweiter Weg (Enter, ein späteres Kürzel) soll trotzdem
     * nichts aufdecken, was niemand gezählt hat — die Lücke wäre sonst die volle Soll-Menge, und der
     * Abschluss schriebe eine Leerbuchung.
     *
     * Gemerkt wird die Zählung beim ERSTEN Aufdecken. Wer danach korrigiert, darf das (Entscheidung
     * 05.12.2026); was davon abweicht, geht als Vermerk an die Verwaltung.
     */
    const fachAufdecken = (fach: string) => {
      if (fachRest(fach) > 0) return;
      const f = fachInhalt(fach);
      setAufgedeckt((alt) => {
        const neu = { ...alt };
        for (const p of f.imFach) neu[p.id] ??= istWert(p);
        return neu;
      });
      // Nichts aufzudecken (nur Plomben oder BZ-Geräte): das Fach ist damit fertig.
      if (f.imFach.length === 0 && f.setzenImFach.length === 0) fachAbschliessen(fach);
      else setFachStand((v) => ({ ...v, [fach]: "aufgedeckt" }));
    };
    /** „Fach fertig" — danach klappt das nächste offene Fach im Laufweg auf. */
    const fachAbschliessen = (fach: string) => {
      setFehler(null);
      setFachStand((v) => ({ ...v, [fach]: "fertig" }));
      // IDA-540: erst die Tasche fertig, dann weiter zum nächsten Ort.
      const ab = (liste: string[]) => { const i = liste.indexOf(fach); return [...liste.slice(i + 1), ...liste.slice(0, i)]; };
      const reihum = [...ab(ortVon(fach)?.faecher ?? []), ...ab(faecher)];
      const naechstes = reihum.find((f) => f !== fach && !fachErledigt(f));
      if (naechstes === undefined) { setOrtWahl(ortVon(fach)?.tasche ?? null); setOffenesFach(null); return; }
      wechsleOrt(naechstes);
      setOffenesFach(naechstes);
      sprungNachRender.current = zielIm(naechstes);
    };

    /** Was die Helferin aus dem Handlager holt: Handlager-Fach, nur was da ist, knapp. */
    const woher = (p: CheckPos) => {
      const nehmen = Math.min(luecke(p), p.handlagerBestand);
      const weg = holWegVon(p);
      return (
        <>
          <div className={s.nfWoher} data-rolle="nf-woher">
            {nehmen === 0 ? (
              <HelferChip ton="rot">Im {lager.name} ist nichts da</HelferChip>
            ) : weg.erst !== lager.name ? (
              <>
                <span>Holen aus</span>
                <span className={s.fach} data-rolle="nf-handlagerfach">{weg.erst}</span>
              </>
            ) : (
              <span>Aus dem {lager.name} holen</span>
            )}
          </div>
          {nehmen > 0 && <NachfuellHinweis rest={weg.rest} />}
          {nehmen > 0 && nehmen < luecke(p) && (
            <div className={s.nfWoher} data-rolle="nf-knapp">
              <HelferChip ton="gelb">Im {lager.name} sind nur {nehmen}</HelferChip>
            </div>
          )}
        </>
      );
    };
    /*
     * WAS „FACH GEZÄHLT" AUFDECKT — je Position, unter ihrer Zählzeile. Fehlmenge mit Handlager-Fach
     * und Zähler „aufgefüllt", Überschuss mit Box-Zähler ab 0 (IDA-247, Entscheidung 02.12.2026),
     * sonst „stimmt". Die Zählung darüber bleibt änderbar; weicht sie vom Stand beim Aufdecken ab,
     * sagt es der graue Chip — denselben Vermerk sieht die Verwaltung.
     */
    const aufdeckZeile = (p: CheckPos) => {
      const fehlt = luecke(p);
      const mehr = zuViel(p);
      const vorher = aufgedeckt[p.id];
      // IDA-444: aufgefüllt über die Lücke hinaus — bleibt zu viel im Fach, das Gerät merkt es sich.
      const drueber = fehlt > 0 ? ueberschuss(istWert(p) + nfWert(p), p.soll, p.sollMax) : 0;
      const gemerkt = gemerktFuer(p);
      return (
        <div className={`${s.aufdeckZeile} ${s.nfBand}`} data-rolle="aufdeck">
          <div className={s.zeileHaupt}>
            {fehlt > 0 ? (
              <>
                <div className={s.nfAuftrag} data-rolle="nf-fehlt">
                  <b className={s.nfZahl}>{fehlt}</b> {fehlt === 1 ? "fehlt" : "fehlen"}
                </div>
                {woher(p)}
              </>
            ) : mehr > 0 ? (
              <>
                <div className={s.nfAuftrag} data-rolle="box-zuviel">
                  <b className={s.nfZahl}>{mehr}</b> zu viel
                </div>
                <div className={s.nfWoher}>
                  {lager.ueberschussBleibtAnBord
                    // IDA-450: aus dem Bund-Lager versorgt — der Überschuss bleibt, wo er ist.
                    ? <span data-rolle="bleibt-an-bord">Bleibt an Bord</span>
                    : entnahmebox
                    ? <span><b>{mehr}</b> in die {entnahmebox.name} legen</span>
                    : (
                      <span className={s.gateFehler} data-rolle="box-hinweis" role="status">
                        Die Entnahmebox nimmt gerade nichts auf – bitte der Verwaltung melden.
                      </span>
                    )}
                </div>
              </>
            ) : (
              <div className={s.zeileMeta}><HelferChip ton="ok">stimmt</HelferChip></div>
            )}
            <div className={s.zeileMeta}>
              <span data-rolle="aufdeck-soll">
                Soll {p.soll}
                {obergrenze(p.soll, p.sollMax) > p.soll && `, erlaubt bis ${obergrenze(p.soll, p.sollMax)}`}
              </span>
              {vorher !== undefined && vorher !== istWert(p) && (
                <HelferChip ton="grau">
                  <span data-rolle="aufdeck-vermerk">geändert, vorher {vorher}</span>
                </HelferChip>
              )}
              {drueber > 0 && (
                <HelferChip ton="gelb">
                  <span data-rolle="nf-drueber">damit {drueber} zu viel</span>
                </HelferChip>
              )}
            </div>
            {/*
              IDA-444 — WAS DIESES GERÄT VOM LETZTEN CHECK WEISS, erst NACH „Fach gezählt": im
              Zählschritt steht kein Überbestand (IDA-219, blind gezählt), und „vor 5 Stunden lagen
              hier 3 zu viel" verriete die Zahl, auf die man hinzählt.
            */}
            {gemerkt && merkJetzt !== null && (
              <div className={s.fachErinnerung} data-rolle="ueberbestand-fach">{fachSatz(gemerkt, merkJetzt)}</div>
            )}
          </div>
          {fehlt > 0 && auffuellZaehler(p)}
          {fehlt === 0 && mehr > 0 && entnahmebox && (
            <div className={s.nfGeholt}>
              <Stepper
                noText
                wert={boxWert(p)}
                min={0}
                max={mehr}
                beschriftung={`in die Box ${p.artikelName}`}
                setWert={(v) => setBox((z) => ({ ...z, [p.id]: v }))}
              />
              <small>in der Box</small>
            </div>
          )}
        </div>
      );
    };

    const erledigtAnzahl = faecher.length - faecherOffen.length;
    const boxSumme = soll.reduce((z, p) => z + boxWert(p), 0);
    const summeAufgefuellt = soll.reduce((z, p) => z + nfWert(p), 0);
    const summeLuecke = soll.reduce((z, p) => z + luecke(p), 0);
    const nachFach = faecher.map((fach) => ({
      fach,
      lage: lageJeFach.get(fach) ?? null,
      ...fachInhalt(fach),
    }));
    /** Der Stand eines Fachs — rechts im Fachkopf und in der Fachleiste derselbe Text (IDA-446). */
    const standText = (fach: string) => {
      const f = fachInhalt(fach);
      const zeilen = f.ablesenImFach.length + f.imFach.length + f.bzImFach.length + f.geraeteImFach.length;
      // IDA-458: ein fertiges Fach, in dem noch etwas fehlt, sagt es — die Holliste nimmt es mit.
      const fehlen = f.imFach.reduce((z, p) => z + nochOffen(p), 0);
      if (fachErledigt(fach)) return fehlen > 0 ? `${fehlen} ${fehlen === 1 ? "fehlt" : "fehlen"} noch` : "fertig";
      return fachAufgedeckt(fach) ? "auffüllen" : `${zeilen - fachRest(fach)} von ${zeilen}`;
    };
    const standWert = (fach: string) =>
      fachErledigt(fach)
        ? (fachInhalt(fach).imFach.some((p) => nochOffen(p) > 0) ? "fehlt" : "fertig")
        : fachAufgedeckt(fach) ? "aufgedeckt" : "zaehlen";

    /* ——— Die Abschnitte (IDA-540) ——— */
    type CheckOrt = (typeof orte)[number];
    const ortTasche = (ort: CheckOrt) => taschen.find((t) => t.name === ort.tasche) ?? null;
    const ortStand = (ort: CheckOrt) => {
      const fertig = ort.faecher.filter(fachErledigt).length;
      if (fertig < ort.faecher.length) return { text: `${fertig} von ${mehrzahl(ort.faecher.length, "Fach", "Fächern")}`, wert: "zaehlen" };
      const fehlen = soll.reduce((z, p) => z + (ort.faecher.includes(p.fachLabel) ? nochOffen(p) : 0), 0);
      return fehlen > 0 ? { text: `${fehlen} ${fehlen === 1 ? "fehlt" : "fehlen"} noch`, wert: "fehlt" } : { text: "fertig", wert: "fertig" };
    };
    const oeffneOrt = (ort: CheckOrt) => oeffne(ort.faecher.find((f) => !fachErledigt(f)) ?? ort.faecher[0]!);
    const labelZu = new Map(faecher.map((f) => [fachSchluessel(f), f]));
    const mitLabel = <F extends { name: string }>(f: F) => ({ ...f, name: labelZu.get(fachSchluessel(f.name)) ?? f.name });
    /**
     * IDA-484, IDA-529 — DIE SKIZZE ÜBER DEN FÄCHERN: das offene Fach ist markiert, erledigte sind
     * grün, ein Tipp öffnet das Fach. Die Namen des Plans werden auf die Labels der Einheit
     * abgebildet (`fachSchluessel`), damit offen und erledigt zum Zählschritt passen. Am Fahrzeug ist
     * eine Tasche ein Kasten, der ihren Abschnitt öffnet; `null` heißt das Fahrzeug.
     */
    const skizze = (ort: CheckOrt | null, rolle?: string) => {
      if (!grundriss) return null;
      const tasche = ort && ortTasche(ort);
      const liste = tasche ? tasche.faecher.map(mitLabel) : grundriss.faecher.map((f) => {
        const t = taschen.find((x) => x.name === f.name);
        return t ? { ...f, notfalls: UMRISS_LABEL[t.umriss] } : mitLabel(f);
      });
      if (liste.length === 0) return null;
      const hier = tasche ? [] : orte.filter((o) => o.tasche !== null);
      const faecherHier = tasche ? ort.faecher : orte.find((o) => o.tasche === null)?.faecher ?? [];
      return (
        <CheckSkizze
          faecher={liste}
          umriss={tasche?.umriss ?? grundriss.umriss}
          dran={new Set([...faecherHier, ...hier.map((o) => o.tasche!)])}
          aktuell={aktivesFach}
          erledigt={new Set([
            ...faecherHier.filter(fachErledigt), ...hier.filter((o) => o.faecher.every(fachErledigt)).map((o) => o.tasche!),
          ])}
          taschen={new Set(taschen.map((t) => t.name))}
          titel={tasche ? tasche.name : undefined}
          rolle={rolle}
          onWahl={(name) => {
            const o = hier.find((x) => x.tasche === name);
            if (o) oeffneOrt(o);
            else oeffne(name);
          }}
        />
      );
    };
    /** Der Kopf eines Abschnitts: offen mit der Skizze darunter, sonst eine Zeile, die ihn öffnet. */
    const ortKopf = (ort: CheckOrt) => {
      const offen = ort === offenerOrt;
      const t = ortTasche(ort);
      const stand = ortStand(ort);
      const text = (
        <>
          {offen ? null : <KleinerUmriss umriss={t?.umriss ?? grundriss?.umriss ?? "ohne"} className={s.ortBild} />}
          <span className={s.ortName}>
            <span>{ort.tasche ?? fahrzeug.name}</span>
            {t?.ort ? <small>{`steht ${t.ort}`}</small> : null}
          </span>
          <span className={s.ortStand} data-rolle="ort-stand">{stand.text}</span>
        </>
      );
      return offen ? (
        <>
          <div className={s.ortKopf} ref={ortEl} data-rolle="ort" data-ort={ort.tasche ?? ""} data-offen data-stand={stand.wert}>{text}</div>
          <div className={`${s.zaehlKarte} ${s.nurSchmal}`} data-rolle="check-lagekarte">{skizze(ort)}</div>
        </>
      ) : (
        <button
          type="button" className={s.ortKopf} aria-expanded={false} onClick={() => oeffneOrt(ort)}
          data-rolle="ort" data-ort={ort.tasche ?? ""} data-stand={stand.wert}
        >{text}</button>
      );
    };

    return (
      <>
        {schrittKopf("")}
        {/* IDA-452: die Anleitung steht nur beim ersten Check der Einheit; danach kostete sie jedes Mal Zählzeilen. */}
        {letzterCheckText === null && (
          <div className={`${s.karte} ${s.kartePad} ${s.zeileName}`} data-rolle="zaehl-anleitung">
            Zähl Fach für Fach, was wirklich {inDerEinheit(fahrzeug.einheitenart)} liegt. Danach
            siehst du, was fehlt – das holst du aus dem {lager.name} und legst es{" "}
            {inDieEinheit(fahrzeug.einheitenart)}: gleich, oder gesammelt über „Holen“.
          </div>
        )}
        {art === "kurz" && (
          <p className={`${s.fussnote} ${s.heuteZeile}`} data-rolle="stichprobe-hinweis">
            <b>Heute {soll.length + bzImCheck.length + ablesen.length} von {sollAlle.length + bz.length + ablesen.length} Positionen</b>
          </p>
        )}

        {/*
          IDA-446 — DIE BÜHNE DES ZÄHLSCHRITTS. Ab 768 px stehen die Fächer untereinander, links die
          Fachleiste mit allen Fächern im Laufweg und ihrem Stand; ein Tipp darauf klappt das Fach auf
          und springt hin. Der Zählstand („Weiterzählen") steht im selben Kasten wie die Leiste:
          quer gehalten bleibt er dort, hochkant und am Telefon fällt er per CSS als Leiste nach
          unten (`order`, `display: contents` — EIN Knoten, keine zweite Fassung im DOM, damit
          Greifer und Vorlesehilfe genau einen „Weiterzählen"-Knopf finden). Unter 768 px ist die
          Fachleiste ausgeblendet; dort führen die Fachköpfe selbst.
        */}
        <div className={s.zaehlBuehne} data-rolle="zaehl-buehne">
        <div className={s.fachleiste}>
          <nav className={s.fachleisteNav} aria-label="Fächer" data-rolle="fachleiste">
            <div className={s.fachleisteTitel}>Fächer</div>
            <ol className={s.fachleisteListe}>
              {nachFach.map(({ fach, lage }) => (
                <li key={fach}>
                  {mitAbschnitten && ortVon(fach)?.faecher[0] === fach ? (
                    <div className={s.fachleisteOrt} data-rolle="fachleiste-ort">{ortVon(fach)!.tasche ?? fahrzeug.name}</div>
                  ) : null}
                  <button
                    type="button"
                    className={s.fachleisteFach}
                    data-stand={standWert(fach)}
                    aria-current={aktivesFach === fach ? "true" : undefined}
                    onClick={() => oeffne(fach)}
                    data-rolle="fachleiste-fach"
                  >
                    <span className={s.fachleisteName}>{fachTitel(fach)}</span>
                    {lage && <span className={s.fachleisteLage}>{lage}</span>}
                    <span className={s.fachleisteStand}>{standText(fach)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          {/*
            EINE LEISTE, NICHT ZWEI (Ruben, 2026-12-03): solange ein Fach offen ist, steht NUR der Stand
            da, mit der einen Handlung, die dran ist („Weiterzählen"); ist alles erledigt, steht NUR die
            Weiter-Leiste da. Der Stand klebt am unteren Rand (IDA-233), er trägt KEIN „Weiter"
            (DRK-304) und keine Live-Region (eine Ansage je Tipp wäre Lärm). Quer auf dem Tablet steht
            er in der Fachleiste (IDA-446).
          */}
          {faecherOffen.length > 0 ? (
            <div className={s.zaehlStand} data-rolle="zaehl-stand">
              <div className={s.zaehlStandText} data-rolle="zaehl-summe">
                <b>
                  {faecherOffen.length} von {mehrzahl(faecher.length, "Fach", "Fächern")} offen
                </b>
                <div className={s.zaehlStandSpur} aria-hidden="true">
                  <div style={{ width: `${(erledigtAnzahl / faecher.length) * 100}%` }} />
                </div>
                {ablaufend > 0 && <div className={s.zaehlStandNotiz}>{ablaufText(ablaufend)}</div>}
              </div>
              {/* IDA-458: jederzeit zur Holliste — mit allem, was bis jetzt fehlt. */}
              <div className={s.zaehlStandKnoepfe}>
                {holKnopf(s.knopfGeist)}
                <button
                  className={`${s.knopf} ${s.knopfTinte}`}
                  type="button"
                  onClick={weiterzaehlen}
                  data-rolle="naechste-offene"
                >
                  Weiterzählen
                </button>
              </div>
            </div>
          ) : null}
        </div>
        <div className={s.zaehlSpalte}>
        {/* Tablet: jeder Ort mit seinem Umriss nebeneinander; am Telefon steht der offene im Abschnitt selbst. */}
        {mitAbschnitten ? (
          <div className={s.ortReihe} data-rolle="orte">
            {orte.map((ort) => (
              <div key={ort.tasche ?? ""} className={s.ortFeld} data-offen={ort === offenerOrt || undefined}>
                <button type="button" className={s.ortTaste} aria-pressed={ort === offenerOrt} onClick={() => oeffneOrt(ort)}>
                  <b>{ort.tasche ?? fahrzeug.name}</b><span>{ortStand(ort).text}</span>
                </button>
                {skizze(ort, "ort-skizze")}
              </div>
            ))}
          </div>
        ) : grundriss && grundriss.faecher.length > 0 ? (
          <div className={s.zaehlKarte} data-rolle="check-lagekarte">{skizze(null)}</div>
        ) : null}
        <div className={s.fachraster} data-rolle="zaehlliste">
          {nachFach.map(({ fach, lage, ablesenImFach: plombenImFach, imFach, bzImFach, geraeteImFach: geraeteHier, setzenImFach }) => {
            const auf = aktivesFach === fach;
            const rest = fachRest(fach);
            const aufgedecktHier = fachAufgedeckt(fach);
            const offenHier = aufgedecktHier ? imFach.reduce((z, p) => z + nochOffen(p), 0) : 0;
            const ort = ortVon(fach)!;
            const kopfDavor = mitAbschnitten && ort.faecher[0] === fach ? ortKopf(ort) : null;
            if (mitAbschnitten && ort !== offenerOrt) return <Fragment key={fach}>{kopfDavor}</Fragment>;
            return (
              <Fragment key={fach}>
              {kopfDavor}
              <div
                data-rolle="fach"
                data-fach={fach}
                data-stand={standWert(fach)}
                ref={auf ? offenesFachEl : undefined}
              >
                {/*
                  KLEBT BEIM SCROLLEN (IDA-233), innerhalb seines Fachs. Seit IDA-442 ein Knopf: Fächer
                  sind frei wählbar, ein Tipp klappt auf oder zu. Rechts der Stand — gezählt, fertig
                  oder „n fehlen noch" (IDA-458).
                */}
                <button
                  type="button"
                  className={`${s.fachKopf} ${s.fachKopfKnopf}`}
                  aria-expanded={auf}
                  onClick={() => {
                    if (!auf) return oeffne(fach);
                    setOrtWahl(ort.tasche);
                    setOffenesFach(null);
                  }}
                  data-rolle="fach-kopf"
                >
                  <span>
                    {fachTitel(fach)}
                    {/* IDA-441: wo das Fach liegt, aus dem Fachplan der Einheit. */}
                    {lage && <span className={s.fachLage} data-rolle="fach-lage"> · {lage}</span>}
                  </span>
                  <span className={s.fachStand} data-rolle="fach-stand">
                    {standText(fach)}
                  </span>
                </button>
                {auf && (
                  <div className={s.karte}>
                    {/*
                      IDA-441 — DIE PLOMBE IST DIE ERSTE ZEILE IHRES FACHS (Kurzcheck). Wer vor dem
                      Fach steht, liest sie ab. IDA-457: was darunter steht, hat die Stichprobe
                      gezogen — die Plombe sagt nichts über diese Zeilen und zieht keine nach.
                    */}
                {plombenImFach.map((p) => {
                  const eingabe = plombeEingabe(p.id);
                  const fehlt = !!plombeFehlt[p.id];
                  const bekannt = p.erwartet !== null;
                  const passt = bekannt && !fehlt && eingabe !== "" && !plombeOffen(p);
                  const neu = plombeNeu(p);
                  return (
                    <div
                      className={`${s.zeile} ${s.zaehlZeile}`}
                      key={plombeSchluessel(p.id)}
                      style={{ alignItems: "flex-start" }}
                      data-rolle="plombe"
                    >
                      <div className={`${s.pruefKreis} ${passt ? s.pruefKreisOk : plombeOffen(p) ? s.pruefKreisFehl : ""}`} />
                      <div className={s.zeileHaupt}>
                        <div className={s.zeileName}>Plombe {p.bezeichnung}</div>
                        <div className={s.zeileMeta}>
                          {passt && <HelferChip ton="ok">passt</HelferChip>}
                          {plombeOffen(p) && <HelferChip ton="gelb">offen</HelferChip>}
                          {neu && <HelferChip ton="ok">neu</HelferChip>}
                          {!bekannt && fehlt && <HelferChip ton="grau">keine Plombe</HelferChip>}
                          {!plombeErfasst(p) && <HelferChip ton="grau">nicht abgelesen</HelferChip>}
                        </div>
                      </div>
                      <div className={s.verfallZeile}>
                        <input
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          aria-label={`Plombennummer ${p.bezeichnung}`}
                          placeholder="Nummer ablesen"
                          value={plombenWert[p.id] ?? ""}
                          disabled={fehlt}
                          ref={(el) => {
                            if (el) zaehlFelder.current.set(plombeSchluessel(p.id), el);
                            else zaehlFelder.current.delete(plombeSchluessel(p.id));
                          }}
                          onChange={(e) => setPlombenWert((v) => ({ ...v, [p.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); nachZeile(plombeSchluessel(p.id)); }
                          }}
                          data-rolle="plombe-nummer"
                        />
                        <button
                          type="button"
                          className={`${s.knopf} ${s.knopfGeist}`}
                          aria-pressed={fehlt}
                          onClick={() => setPlombeFehlt((v) => ({ ...v, [p.id]: !fehlt }))}
                          data-rolle="plombe-fehlt"
                        >
                          {fehlt ? "Doch da" : bekannt ? "Fehlt" : "Keine Plombe"}
                        </button>
                      </div>
                      {plombeOffen(p) && (
                        <div className={s.grundZeile} data-rolle="plombe-folge">
                          {fehlt ? "Plombe fehlt" : "Andere Nummer als zuletzt eingetragen"}
                        </div>
                      )}
                    </div>
                  );
                })}
                {imFach.map((p) => {
                    const wert = istWert(p);
                    const offen = !gezaehlt(p);
                    const vw = verfallWert(p);
                    const vc = verfallChip(vw);
                    // Mehrfach gefuehrt: Feld und Knopf nennen das Fach mit, sonst
                    // loeste `getByLabel(/^Verfall …/)` auf zwei Elemente auf.
                    const mehrfach = (zeilenJeArtikel.get(p.artikelId) ?? 0) > 1;
                    const benannt = mehrfach ? `${p.artikelName} (${p.fachLabel})` : p.artikelName;
                    const aufgeklappt = verfallAuf[p.id] === true;
                    const zaehler = (
                      <Stepper
                        wert={wert}
                        leer={offen}
                        min={0}
                        max={9999}
                        beschriftung={p.artikelName}
                        einheit={p.einheit || undefined}
                        setWert={(v) => setIst((z) => ({ ...z, [p.id]: v }))}
                        beiEnter={() => nachZeile(p.id)}
                        ref={(el) => {
                          if (el) zaehlFelder.current.set(p.id, el);
                          else zaehlFelder.current.delete(p.id);
                        }}
                      />
                    );
                    const packung = p.packung;
                    const packungPlus = packung && (
                      // IDA-445: legt eine ganze Packung auf den Zähler, gedeckelt wie der Stepper.
                      <button
                        type="button"
                        className={`${s.knopf} ${s.knopfGeist} ${s.packungKnopf}`}
                        data-rolle="packung-plus"
                        aria-label={`${benannt}: eine ${packung.einheit} dazu, ${packung.menge} ${p.einheit}`}
                        onClick={() => {
                          setIst((z) => ({ ...z, [p.id]: Math.min(9999, (z[p.id] ?? 0) + packung.menge) }));
                        }}
                      >
                        +1 {packung.einheit}
                      </button>
                    );
                    return (
                      <div
                        className={`${s.zeile} ${s.zaehlZeile}`}
                        key={p.id}
                        style={{ alignItems: "flex-start" }}
                        data-rolle="zaehlzeile"
                      >
                        {/*
                          DREIWERTIG SEIT DRK-304, und aus demselben Grund wie
                          beim Sauerstoff weiter unten: der nackte
                          `.pruefKreis` ist neutral, und „noch nicht gezaehlt"
                          ist weder ein Fehl- noch ein Ok-Befund. Zweiwertig
                          faerbte die unberuehrte Zeile ROT — jede Zeile beim
                          Betreten des Schritts —, und der Marker, der beim
                          Scrollen ohne Lesen wirkt, saegte damit genau die
                          Aussage ab, die der Riegel daneben macht.
                        */}
                        {/*
                          BLIND GEZAEHLT SEIT IDA-219: der Kreis sagt nur noch
                          „gezaehlt", nie „unter Soll". Ein Rot/Gruen gegen das
                          Soll verriete das Soll durch die Hintertuer — wer bei
                          Gruen aufhoert zu tippen, zaehlt aufs Soll hin statt
                          zu zaehlen.
                        */}
                        <div className={`${s.pruefKreis} ${offen ? "" : s.pruefKreisOk}`} />
                        <div className={s.zeileHaupt}>
                          <div className={s.zeileName}>{p.artikelName}</div>
                          <div className={s.zeileMeta}>
                            {/* ⚠️ KEIN SOLL, KEINE LUECKE, KEIN UEBERBESTAND
                                IM ZAEHLSCHRITT (IDA-219). Gezaehlt wird blind;
                                was fehlt, zeigt erst „Fach gezählt" (IDA-442).
                                Die Einheit steht seit IDA-434 am Stepper, sie
                                sagt, WAS gezaehlt wird (Stueck oder Packung).

                                ⚠️ „nicht gezaehlt" UND NICHT „noch nicht
                                gezaehlt": `.chip` traegt `white-space: nowrap`,
                                und die lange Fassung liess die Zeile am Telefon
                                schon einmal waagerecht ueberlaufen (CI-Lauf
                                34956458586, `lagerbuch-mobil.spec.ts` bei
                                390px, damals neben dem Stepper mit 110px
                                Textbreite). Seit IDA-233 steht der Stepper im
                                Band darunter und der Text hat die volle Breite;
                                der kurze Text bleibt trotzdem der richtige. */}
                            {offen && <HelferChip ton="grau">nicht gezählt</HelferChip>}
                            {/* IDA-445: sagt, was „+1 Dose" auf den Zähler legt. Kein Soll. */}
                            {p.packung && (
                              <span data-rolle="packung-angabe">
                                {packungText(p.packung, p.einheit)}
                              </span>
                            )}
                            {/* Der Chip steht in JEDER Zeile desselben Artikels —
                                deshalb faellt die Hinweiszeile bei Wiederholzeilen
                                ersatzlos weg (§7.7.2 Punkt 3). Getragen wird er
                                vom Verfallsknopf im Band darunter. */}
                          </div>
                        </div>
                        {/*
                          DAS BEDIENBAND — IDA-233. Verfallsknopf und Stepper
                          teilen sich EINE 56er-Zeile unter dem Text. Vorher
                          stand der Stepper neben dem Namen und liess ihm am
                          Telefon rund 110px (drei, vier Umbrueche je Artikel),
                          und das Verfallsfeld belegte in jeder ersten
                          Artikelzeile eine eigene 56er-Zeile darunter.
                        */}
                        {/* IDA-222: der Grund der Stichprobe, als eigene
                            volle Zeile zwischen Text und Bedienband — er ist
                            ein Satz, kein Chip, und `.chip` bricht nicht um. */}
                        {grundFuer(p) && (
                          <div className={s.grundZeile} data-rolle="stichprobe-grund">{grundFuer(p)}</div>
                        )}
                        <div className={s.zaehlBand}>
                          {(
                            /*
                              DAS VERFALLSFELD LIEGT HINTER EINEM KNOPF (IDA-233).
                              Es ist freiwillig und wird selten geaendert, stand
                              aber in jeder ersten Artikelzeile offen da. Eine
                              VORHANDENE Angabe bleibt sichtbar: der Knopf
                              traegt dann ihren Ampelchip statt „Verfall
                              angeben" — derselbe Chip, den §7.7.2 Punkt 3 in
                              jeder Zeile des Artikels verlangt.

                              ⚠️ DER ARTIKELNAME STEHT VORN im aria-label, aus
                              demselben Grund wie beim Leerknopf unten: das Feld
                              heisst `Verfall <Artikel>`, und ein Knopf mit
                              demselben Anfang liesse `getByLabel(/^Verfall …/)`
                              auf zwei Elemente aufloesen.
                            */
                            <button
                              type="button"
                              className={s.verfallKnopf}
                              data-rolle="verfall-knopf"
                              aria-expanded={aufgeklappt}
                              aria-label={
                                vc
                                  ? `${benannt}: Verfall ${vc.text}, ändern`
                                  : `${benannt}: Verfall angeben`
                              }
                              onClick={() => {
                                verfallFokus.current = aufgeklappt ? null : p.id;
                                setVerfallAuf((v) => ({ ...v, [p.id]: !aufgeklappt }));
                              }}
                            >
                              {vc ? (
                                <HelferChip ton={vc.ton}>{vc.text}</HelferChip>
                              ) : (
                                <>
                                  <Ikone name="verfall" groesse={16} />
                                  Verfall angeben
                                </>
                              )}
                            </button>
                          )}
                          {/* max grosszuegig ueber Soll: echter Ueberbestand muss
                              zaehlbar sein, sonst korrigiert der Abgleich real
                              vorhandene Teile STILL heraus (`:293-294`).

                              ⚠️ TIPPBAR SEIT IDA-233 — `leer` STATT `noText`. Ein
                              Tipp ins Feld zaehlt NICHT: erst eine Ziffer (auch
                              „0") oder `−`/`+` macht die Zeile zur Zaehlung, ein
                              ohne Ziffer verlassenes Feld bleibt ungezaehlt
                              (`Stepper.tsx`, Prop `leer`). */}
                          {/*
                            IDA-445 — „+1 DOSE" NEBEN DEM ZÄHLER (Fragebogen 05.12.2026). Volle
                            Packungen zählt man als Packung, angebrochene in Stück; der Knopf legt
                            eine Packung in Stück auf den Zähler. Er macht die Zeile zur Zählung wie
                            `+` am Stepper, auch aus „nicht gezählt" heraus.
                          */}
                          {/*
                            IDA-445 — mit Packung stehen „+1" und Stepper als Gruppe. Am Telefon passt
                            die Gruppe nicht neben den Verfallsknopf und bricht als eigene Zeile
                            rechtsbündig um (gemessen bei 390px: sonst blieben dem Knopf 66 von 131px).
                            Ohne Packung bleibt der Stepper direktes Kind des Bands (`.pruefKreisOk ~`).
                          */}
                          {p.packung ? (
                            <div className={s.zaehlGruppe}>
                              {packungPlus}
                              {zaehler}
                            </div>
                          ) : zaehler}
                        </div>
                        {/*
                          IDA-443 — DIE RÜCKFRAGE BEI GROB FALSCHER ZAHL, sofort beim Tippen und
                          direkt unter dem Feld: „50 Dosen?" statt „5" fällt hier auf, nicht erst
                          als Überschuss nach „Fach gezählt". Der Satz nennt kein Soll (IDA-219).
                          Nach dem Aufdecken nicht mehr: dann sagt die Bilanz es mit Zahl.
                          Sie hält nichts auf; „Stimmt so" nimmt sie für diese Zahl zurück.
                          Gelbe Kante, keine gelbe Fläche: gelb gefüllt ist die Verfalls-Ampel.
                        */}
                        {!offen && !aufgedecktHier && auffaelligHoch(wert, p.soll, p.sollMax)
                          && hochBestaetigt[p.id] !== wert && (
                          <div className={s.zaehlRueckfrage} role="status" data-rolle="zaehl-rueckfrage">
                            <span className={s.zaehlRueckfrageText}>
                              <b>{wert}{p.einheit ? ` ${p.einheit}` : ""}?</b> Das ist viel mehr als erwartet.
                              {" "}Zähl lieber noch einmal nach.
                            </span>
                            <button
                              type="button"
                              className={`${s.knopf} ${s.knopfGeist}`}
                              data-rolle="zaehl-stimmt-so"
                              aria-label={`${benannt}: ${wert} stimmt so`}
                              onClick={() => {
                                setHochBestaetigt((b) => ({ ...b, [p.id]: wert }));
                                nachZeile(p.id);
                              }}
                            >
                              Stimmt so
                            </button>
                          </div>
                        )}
                        {/*
                          GESCHWISTER VON KREIS, TEXT UND BAND. §7.7.2 Punkt 2
                          gibt dem Verfallsfeld „eine eigene, volle Zeile"; mit
                          `flex: 1 0 100%` (shell-seitig in `.verfallZeile`)
                          faellt es unter alle drei und nimmt die volle
                          Kartenbreite ein — seit IDA-233 nur aufgeklappt.
                        */}
                        {aufgeklappt && (
                          <div className={s.verfallZeile}>
                            {/* Natives <input type="month"> — kein antd-DatePicker
                                (§7.7.2 Punkt 4): die Klasse ist ohnehin ohne
                                Bibliothek, die native Monatsauswahl ist mit
                                Handschuhen einhaendig bedienbar, und es entfaellt
                                jede Dayjs-Umrechnung. `pattern` und `inputMode`
                                sind der Rueckfall fuer Browser, die `month` als
                                Textfeld rendern; die STRENGE selbst ist
                                serverseitig (MONAT_REGEX, §4.6).

                                Den Fokus bekommt es NUR nach dem Aufklappen per
                                Knopf (`verfallFokus`), nie per `autoFocus`: beim
                                Zurueckblaettern in diesen Schritt stehen alle
                                offenen Felder neu auf, und die Liste spraenge zum
                                letzten von ihnen. */}
                            <input
                              type="month"
                              inputMode="numeric"
                              pattern="\d{4}-\d{2}"
                              aria-label={`Verfall ${benannt}`}
                              aria-describedby={mehrfach ? `verfall-hinweis-${p.id}` : undefined}
                              value={vw}
                              ref={(el) => {
                                if (el && verfallFokus.current === p.id) {
                                  verfallFokus.current = null;
                                  el.focus();
                                }
                              }}
                              onChange={(e) =>
                                setVerfallState((v) => ({ ...v, [p.id]: e.target.value }))
                              }
                            />
                            {/*
                              DER WEG ZURUECK AUS EINER ANGABE — DRK-306, AK4.

                              ⚠️ ER SCHREIBT `""`, NIEMALS `delete` ODER
                              `undefined`. `verfallWert` loest ueber
                              `verfallState[p.id] ?? verfallVorwert(p)` auf: ein
                              entfernter Schluessel faellt durch die ??-Kette
                              auf den VORBELEGTEN Wert zurueck, und der alte
                              Monat stuende sofort wieder im Feld. Weder
                              `typecheck` noch `build` saehen das, und von Hand
                              faellt es nur auf, wenn ueberhaupt ein Vorwert
                              existiert.

                              ⚠️ ER IST KEIN LOESCHKNOPF FUER DIE HISTORIE.
                              `checkNutzlast` macht aus `""` ein `verfall: null`,
                              der Server loescht damit die Angabe DIESES Fachs
                              (`setzeFachVerfaelle`) und rechnet den Artikel
                              neu — der AKTUELLE Stand des Fahrzeugs. Die
                              `ergebnis`-JSONs frueherer Checks sind eigene
                              Momentaufnahmen und bleiben unberuehrt; der
                              Nachweis DIESES Checks entsteht erst danach aus
                              dem neuen Stand und fuehrt den Artikel dann nicht
                              mehr.

                              ⚠️ NUR BEI VORHANDENER ANGABE. Ein Knopf, der
                              nichts zu loeschen hat, waere in jeder Zeile ein
                              zweites Tippziel neben dem Feld — und weil das
                              Leeren eines leeren Feldes ohnehin NICHTS sendet
                              (der Filter in `zaehlung()` vergleicht gegen den
                              Vorwert), auch folgenlos.

                              ⚠️ NICHT ROT (Falle 3): Rot traegt auf dieser
                              Flaeche die Ampelbedeutung „laeuft ab". Ein rotes
                              Kreuz neben einem gruenen Verfallschip laese sich
                              als Befund lesen statt als Bedienung.
                            */}
                            {vw !== "" && (
                              <button
                                type="button"
                                className={s.verfallLeeren}
                                data-rolle="verfall-leeren"
                                /*
                                  ⚠️ DER ARTIKELNAME STEHT VORN, NICHT „Verfall".
                                  Das Feld daneben heisst `Verfall <Artikel>`;
                                  traegt der Knopf denselben Anfang, loest jeder
                                  Greifer ueber diesen Praefix auf ZWEI Elemente
                                  auf — gemessen an `e2e/lagerbuch-helfer.spec.ts`,
                                  wo ein bestehendes `getByLabel(/^Verfall …/)`
                                  mit „strict mode violation" brach, sobald eine
                                  Vorbelegung den Knopf ueberhaupt erscheinen
                                  liess. Im Seed ohne Vorbelegung bleibt so ein
                                  Test still gruen; kaputt geht er erst auf
                                  echten Daten.
                                */
                                aria-label={`${benannt}: Verfall entfernen`}
                                onClick={() =>
                                  setVerfallState((v) => ({ ...v, [p.id]: "" }))
                                }
                              >
                                <Ikone name="kreuz" groesse={20} />
                              </button>
                            )}
                            {mehrfach && (
                              <span id={`verfall-hinweis-${p.id}`} className={s.verfallHinweis} data-rolle="verfall-hinweis">
                                nur dieses Fach – Datum der Packungen hier
                              </span>
                            )}
                          </div>
                        )}
                        {/* IDA-442: erst nach „Fach gezählt" — vorher wird blind gezählt (IDA-219). */}
                        {aufgedecktHier && aufdeckZeile(p)}
                      </div>
                    );
                  })}
                  {/*
                    IDA-433 — BZ-GERÄTE IM FACH. Wie das Material daneben, nur ohne Zahl: „vorhanden"
                    oder „fehlt". Dieselben Knöpfe wie im Geräteschritt (56er-Tippziel, Haken).
                  */}
                  {bzImFach.map((b) => {
                    const da = bzDa[b.id];
                    const grund = grundZu(bzSchluessel(b.id), false);
                    return (
                      <div
                        className={`${s.zeile} ${s.zaehlZeile}`}
                        key={bzSchluessel(b.id)}
                        style={{ alignItems: "flex-start" }}
                        data-rolle="bz-zeile"
                      >
                        <div className={`${s.pruefKreis} ${da === undefined ? "" : da ? s.pruefKreisOk : s.pruefKreisFehl}`} />
                        <div className={s.zeileHaupt}>
                          <div className={s.zeileName}>{b.name}</div>
                          <div className={s.zeileMeta}>
                            <span>BZ-Gerät</span>
                            {da === undefined && <HelferChip ton="grau">nicht geprüft</HelferChip>}
                          </div>
                        </div>
                        {grund && <div className={s.grundZeile} data-rolle="stichprobe-grund">{grund}</div>}
                        <div className={`${s.wahlReihe} ${s.bzBand}`}>
                          <button
                            type="button"
                            aria-pressed={da === true}
                            aria-label={`${b.name} vorhanden`}
                            data-rolle="bz-vorhanden"
                            className={s.chipKnopf}
                            ref={(el) => {
                              if (el) zaehlFelder.current.set(bzSchluessel(b.id), el);
                              else zaehlFelder.current.delete(bzSchluessel(b.id));
                            }}
                            onClick={() => setBzDa((v) => ({ ...v, [b.id]: true }))}
                          >
                            <HelferChip ton={da === true ? "ok" : "grau"}>
                              {da === true && <Ikone name="haken" groesse={13} />}vorhanden
                            </HelferChip>
                          </button>
                          <button
                            type="button"
                            aria-pressed={da === false}
                            aria-label={`${b.name} fehlt`}
                            data-rolle="bz-fehlt"
                            className={s.chipKnopf}
                            onClick={() => setBzDa((v) => ({ ...v, [b.id]: false }))}
                          >
                            <HelferChip ton={da === false ? "rot" : "grau"}>
                              {da === false && <Ikone name="haken" groesse={13} />}fehlt
                            </HelferChip>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {/* IDA-484 — GERÄTE IM FACH, mit denselben Knöpfen wie im Schritt „Geräte“. */}
                  {geraeteHier.map((g) => geraetZeile(g, true))}
                    {aufgedecktHier && setzenImFach.map(plombeSetzenZeile)}
                    {/*
                      DER KNOPF AM FACHENDE. Solange gezählt wird, steht er erst da, wenn das Fach
                      gezählt ist (DRK-304: kein graues Weiter, das wie eine Aktion aussieht).
                      Aufgedeckt: „Fach fertig" — EIN Knopf (IDA-458). Was dann noch fehlt, steht von
                      selbst auf der Holliste; der Satz daneben sagt es, bevor man tippt.
                    */}
                    <div className={s.fachAktionen} data-rolle="fach-aktionen">
                      {!aufgedecktHier ? (
                        rest > 0 ? (
                          <span className={s.fachRest} data-rolle="fach-rest">
                            Noch {rest} in diesem Fach
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`${s.knopf} ${s.knopfTinte}`}
                            ref={fachKnopfRef(fach)}
                            onClick={() => fachAufdecken(fach)}
                            data-rolle="fach-gezaehlt"
                          >
                            {imFach.length === 0 && setzenImFach.length === 0 ? "Fach fertig" : "Fach gezählt"}
                          </button>
                        )
                      ) : (
                        <>
                          {offenHier > 0 && (
                            <span className={s.fachRest} data-rolle="fach-holhinweis">
                              {offenHier === 1 ? "1 Teil fehlt" : `${offenHier} Teile fehlen`} noch – steht auf der
                              Holliste
                            </span>
                          )}
                          <button
                            type="button"
                            className={`${s.knopf} ${s.knopfTinte}`}
                            ref={fachKnopfRef(fach)}
                            onClick={() => fachAbschliessen(fach)}
                            data-rolle="fach-fertig"
                          >
                            Fach fertig
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
              </Fragment>
            );
          })}
        </div>

        {knappHinweis}
        </div>
        </div>

        {/* IDA-484: ohne Schritt „Geräte“ stehen Scan und Kurzcheck-Satz hier. */}
        {!schrittFolge.includes("geraete") && geraeteImFach.length > 0 && (
          <>
            {geraeteUebrig > 0 && (
              <p className={s.fussnote} data-rolle="geraete-uebrig">
                Heute {geraeteVorgabe.length === 1 ? "ist 1 Gerät" : `sind ${geraeteVorgabe.length} Geräte`} dran.
                {" "}{geraeteUebrig === 1 ? "Das übrige kommt" : `Die übrigen ${geraeteUebrig} kommen`} bei den
                nächsten Kurzchecks an die Reihe.
              </p>
            )}
            {geraeteScan()}
          </>
        )}

        {fehlerBereich}

        {/*
          DIE WEITER-LEISTE SCHWEBT NICHT — DRK-304. Sie steht am ENDE der Liste und erst, wenn jedes
          Fach erledigt ist: ein „Weiter", das über der Liste mitfährt, wäre erreichbar, bevor die
          Liste gelesen wurde. Der Riegel steht zusätzlich in `abschliessen`.
        */}
        {faecherOffen.length === 0 && (
          <div
            className={`${s.abschluss} ${s.abschlussRuhend}`}
            data-rolle="abschlussleiste"
          >
            <div className={s.abschlussInfo} data-rolle="zaehl-summe">
              <b>Alles gezählt</b>
              {summeLuecke > 0 && <div>{summeAufgefuellt} von {summeLuecke} aufgefüllt</div>}
              {boxSumme > 0 && <div>{boxSumme} in die Box gelegt</div>}
              <div>
                {ablaufend > 0
                  ? ablaufText(ablaufend)
                  : istLetzter
                    ? "Bestätigen schließt den Check ab"
                    : `Danach: ${PHASE_LABEL[naechste]}`}
              </div>
            </div>
            {holKnopf(s.knopfAufTinte)}
            <button
              className={s.abschlussGo}
              type="button"
              ref={weiterKnopf}
              disabled={istLetzter && laeuft}
              onClick={() => {
                setFehler(null);
                if (istLetzter) abschliessen();
                else setPhase(naechste);
              }}
              data-rolle={istLetzter ? "abschliessen" : "weiter"}
            >
              {istLetzter ? "Abschließen" : "Weiter"}
            </button>
          </div>
        )}
      </>
    );
  }

  // ——— Schritt: Geraete ———
  if (aktivePhase === "geraete") {
    /*
     * IDA-411 — KEIN „ALLE IN ORDNUNG" MEHR. Der Sammelknopf aus IDA-377 setzte jedes offene Gerät mit
     * einem Tipp auf „vorhanden, In Ordnung"; im ersten echten Vollcheck war der Geräteschritt damit
     * erledigt, ohne dass jemand ein Gerät angesehen hatte. Jetzt bekommt jedes Gerät seine Antwort.
     */
    return (
      <>
        {schrittKopf(" · Geräte")}
        {idx > 0 && (
          <button
            className={`${s.knopf} ${s.knopfGeist} ${s.zurueckKnopf}`}
            type="button"
            onClick={() => setPhase(schrittFolge[idx - 1])}
            data-rolle="zurueck-zaehlen"
          >
            ← Zurück
          </button>
        )}
        <div className={`${s.karte} ${s.kartePad}`}>
          <div className={s.zeileName}>Sind die Geräte da und in Ordnung?</div>
          {/* IDA-447: im Kurzcheck nur die heute gezogenen — und sagen, dass der Rest nicht vergessen ist. */}
          {geraeteUebrig > 0 && (
            <p className={s.fussnote} style={{ margin: "4px 0 0" }} data-rolle="geraete-uebrig">
              Heute {geraeteVorgabe.length === 1 ? "ist 1 Gerät" : `sind ${geraeteVorgabe.length} Geräte`} dran.
              {" "}{geraeteUebrig === 1 ? "Das übrige kommt" : `Die übrigen ${geraeteUebrig} kommen`} bei den
              nächsten Kurzchecks an die Reihe.
            </p>
          )}
        </div>
        {geraeteScan()}
        <div className={s.karte}>
          {geraeteOhneFach.map((g) => geraetZeile(g, false))}
        </div>

        {fehlerBereich}
        {holZeile}

        <div className={s.abschluss} data-rolle="abschlussleiste">
          <div className={s.abschlussInfo}>
            <b>
              {geraeteOffen > 0
                ? `Noch ${geraeteOffen} von ${geraeteOhneFach.length} offen`
                : `${mehrzahl(geraeteOhneFach.length, "Gerät", "Geräte")} geprüft`}
            </b>
            <div>
              {istLetzter ? "Quittieren schließt den Check ab" : `Danach: ${PHASE_LABEL[naechste]}`}
            </div>
          </div>
          {istLetzter ? (
            <button
              className={s.abschlussGo}
              type="button"
              disabled={laeuft || geraeteOffen > 0}
              onClick={abschliessen}
              data-rolle="abschliessen"
            >
              Abschließen
            </button>
          ) : (
            <button
              className={s.abschlussGo}
              type="button"
              disabled={geraeteOffen > 0}
              onClick={() => setPhase(naechste)}
              data-rolle="weiter"
            >
              Weiter
            </button>
          )}
        </div>
      </>
    );
  }

  // ——— Schritt: Sauerstoff ———
  if (aktivePhase === "sauerstoff") {
    // ⚠️ `f.wechselAbProzent` KOMMT ALS PROP HEREIN, nicht aus einem Import
    // (DRK-308). Diese Datei ist eine Client-Insel; ein Wert aus einem
    // Servermodul kaeme hier als Client-Referenz an, nicht als Zahl (Falle 6).
    const zuWechseln = flaschen.filter((f) => {
      const d = druckWert(f);
      return d !== undefined && f.nennfuelldruckBar > 0 && !druckFalsch(f)
        && o2Status(d, f.nennfuelldruckBar, f.wechselAbProzent).wechseln;
    }).length;
    // IDA-448: eine abgelaufene Flasche, die nicht getauscht wurde, meldet der Abschluss als Mangel.
    const abgelaufenOhneTausch = flaschen.filter((f) => !tausch[f.id] && o2VerfallSt(f)?.abgelaufen).length;
    const gesperrt = flaschenOffen > 0 || flaschenFalsch > 0 || tauschOhneVerfall > 0;
    return (
      <>
        {schrittKopf(" · Sauerstoff")}
        {idx > 0 && (
          <button
            className={`${s.knopf} ${s.knopfGeist} ${s.zurueckKnopf}`}
            type="button"
            onClick={() => setPhase(schrittFolge[idx - 1])}
            data-rolle="zurueck-zaehlen"
          >
            ← Zurück
          </button>
        )}
        <div className={`${s.karte} ${s.kartePad}`}>
          <div className={s.zeileName}>Welchen Druck zeigt das Manometer?</div>
        </div>
        <div className={s.karte} data-rolle="o2-liste">
          {flaschen.map((f) => {
            const wert = druckWert(f);
            const zuHoch = druckFalsch(f);
            // Ohne bekannten Nennfuelldruck ist der Fuellstand NICHT BEWERTBAR
            // (§5.12) — `o2Status` gaebe hier „rot / niedrig" zurueck, und die
            // Helferin liefe los, um eine VOLLE Flasche zu tauschen.
            // IDA-377: ohne abgelesenen oder mit unglaubhaftem Druck gibt es ebenfalls keine Bewertung.
            const st = f.nennfuelldruckBar > 0 && wert !== undefined && !zuHoch
              ? o2Status(wert, f.nennfuelldruckBar, f.wechselAbProzent)
              : null;
            // IDA-448: Verfall vom Etikett. `getauscht` — die Zeile spricht ab jetzt von der neuen Flasche.
            const getauscht = tausch[f.id] === true;
            const verfallGilt = o2VerfallGilt(f);
            const vst = o2VerfallSt(f);
            const abgelaufen = !getauscht && vst?.abgelaufen === true;
            const etikettFeld = getauscht || f.verfall == null;
            const etikettWert = o2Verfall[f.id] ?? "";
            return (
              <div className={`${s.zeile} ${s.zaehlZeile}`} key={f.id}>
                {/*
                  ⚠️ DREIWERTIG, NICHT ZWEIWERTIG (Review-Befund 3). `st === null`
                  heisst „nicht bewertbar" (kein Nennfuelldruck hinterlegt) — und
                  ein zweiwertiges `st?.niedrig ? Fehl : Ok` faellt dann auf
                  `.pruefKreisOk`, also auf eine GEFUELLTE GRUENE Flaeche
                  (`helfer.module.css:275`, `background: var(--lb-ampel-ok-text)`).
                  Die Zeile sagte gleichzeitig „geprueft und in Ordnung" (Farbe)
                  und „nicht bewertbar" (Chiptext daneben).

                  `HelferChip.tsx:29-31` haelt die Regel fest: „⚠️ `grau` IST KEIN
                  AMPELWERT … und darf NIE als gruen dargestellt werden." Das ist
                  das Spiegelbild von Befund 30: dort wanderte eine volle Flasche
                  faelschlich als ROT durch, hier eine unbeurteilbare als GRUEN —
                  und der `pruefKreis` ist der einzige Marker, der beim Scrollen
                  ohne Lesen wirkt.

                  Der nackte `.pruefKreis` ist bereits neutral
                  (`background: var(--lb-karte)`, grauer Rand) und damit die
                  richtige dritte Stufe.
                */}
                <div
                  className={`${s.pruefKreis} ${
                    zuHoch || abgelaufen ? s.pruefKreisFehl
                      : st === null ? "" : st.wechseln ? s.pruefKreisFehl : s.pruefKreisOk
                  }`}
                />
                <div className={s.zeileHaupt}>
                  <div className={s.zeileName}>{f.name}</div>
                  {fachAngabe(f.fachLabel)}
                  <div className={s.zeileMeta}>
                    {f.nennfuelldruckBar > 0 ? (
                      <span>Nennfülldruck {f.nennfuelldruckBar} bar</span>
                    ) : (
                      <span>Nennfülldruck nicht hinterlegt</span>
                    )}
                    {/* ⚠️ „noch nicht gemessen" ist eine ANDERE Aussage als
                        „Nennfuelldruck nicht hinterlegt" (keine Messung vs. kein
                        Sollwert). Ohne sie stuende im Null-Fall ein leeres Feld
                        ohne Erklaerung (Uebergabe Teil 3, Punkt 4). */}
                    {f.letzterDruck === null ? (
                      <span>noch nicht gemessen</span>
                    ) : (
                      <span>zuletzt gemessen: {f.letzterDruck} bar</span>
                    )}
                    {zuHoch ? (
                      <HelferChip ton="rot">über {druckHoechstBar(f.nennfuelldruckBar)} bar – bitte prüfen</HelferChip>
                    ) : wert === undefined ? (
                      <HelferChip ton="grau">nicht abgelesen</HelferChip>
                    ) : st ? (
                      <HelferChip ton={ampelTon(st.ampel)}>{st.prozent}%</HelferChip>
                    ) : (
                      <HelferChip ton="grau">nicht bewertbar</HelferChip>
                    )}
                    {/* ⚠️ DER HINWEIS NENNT SEINEN GRENZWERT (DRK-308). Ein
                        nacktes „niedrig" liess offen, ab wann es gilt — und die
                        Schwelle ist ab jetzt je Flasche einstellbar, also nicht
                        mehr aus dem Kopf bekannt. Die bar-Zahl steht dabei VOR
                        der Prozentzahl: am Manometer wird bar abgelesen. */}
                    {st?.wechseln && (
                      <HelferChip ton="rot">
                        wechseln – ab {st.wechselAbBar} bar ({st.wechselAbProzent} %)
                      </HelferChip>
                    )}
                    {/* IDA-448: rot abgelaufen, gelb bald; grau, solange kein Datum erfasst ist. */}
                    {vst && verfallGilt ? (
                      <span data-rolle="o2-verfall">
                        <HelferChip ton={ampelTon(vst.ampel)}>{o2VerfallText(vst, verfallGilt)}</HelferChip>
                      </span>
                    ) : !getauscht && (
                      <span data-rolle="o2-verfall">
                        <HelferChip ton="grau">Verfall nicht erfasst</HelferChip>
                      </span>
                    )}
                  </div>
                </div>
                {/* max grosszuegig ueber Nennfuelldruck: eine ueberfuellte
                    Flasche muss ablesbar bleiben (`:401`). */}
                {/* IDA-377: LEER bis zur ersten Eingabe — der Nennfuelldruck ist keine Ablesung.
                    Eigenes Band wie beim Zaehlen: neben dem Stepper blieben bei 320px rund 50px,
                    der Flaschenname brach je Wort um und die Metazeile lief unter den Stepper. */}
                <div className={s.zaehlBand}>
                  <Stepper
                    wert={wert ?? 0}
                    leer={wert === undefined}
                    min={0}
                    max={9999}
                    beschriftung={getauscht ? `Druck der neuen Flasche ${f.name}` : `Druck ${f.name}`}
                    setWert={(v) => setDruck((z) => ({ ...z, [f.id]: v }))}
                  />
                </div>
                {/*
                  IDA-448 — DAS ETIKETT. Ein Datum wird nur beim Tausch eingetragen (dann Pflicht) und
                  solange keins erfasst ist (dann freiwillig); ein erfasstes steht nur als Chip oben.
                  „Flasche getauscht" gibt es in jeder Zeile: getauscht wird auch bei zu wenig Druck.
                  Der Tausch leert den Druck — abgelesen war die alte Flasche.
                */}
                <div
                  className={`${s.o2Etikett} ${
                    getauscht ? s.o2EtikettGetauscht : abgelaufen ? s.o2EtikettAbgelaufen : ""
                  }`}
                  data-rolle="o2-etikett"
                >
                  {abgelaufen && (
                    <span className={s.o2EtikettText} role="status">
                      <b>Abgelaufen.</b> Gegen eine volle Reserveflasche aus dem Handlager tauschen.
                      {" "}Ohne Tausch meldet der Check sie als Mangel.
                    </span>
                  )}
                  {getauscht && (
                    <span className={s.o2EtikettText}>
                      <b>Getauscht.</b> Trag den Verfall vom Etikett der neuen Flasche ein und lies ihren
                      Druck ab.
                    </span>
                  )}
                  {etikettFeld && (
                    <div className={s.verfallZeile}>
                      <input
                        type="month"
                        inputMode="numeric"
                        pattern="\d{4}-\d{2}"
                        aria-label={getauscht ? `Verfall der neuen Flasche ${f.name}` : `Verfall vom Etikett ${f.name}`}
                        aria-invalid={getauscht && verfallGilt === null ? true : undefined}
                        required={getauscht}
                        value={etikettWert}
                        onChange={(e) => setO2Verfall((z) => ({ ...z, [f.id]: e.target.value }))}
                      />
                      {/* DRK-306: am Telefon hat das Monatsfeld keinen Weg zurück. */}
                      {!getauscht && etikettWert !== "" && (
                        <button
                          type="button"
                          className={s.verfallLeeren}
                          aria-label={`${f.name}: Verfall entfernen`}
                          onClick={() => setO2Verfall((z) => ({ ...z, [f.id]: "" }))}
                        >
                          <Ikone name="kreuz" groesse={20} />
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className={`${s.knopf} ${s.knopfGeist}`}
                    data-rolle="o2-tausch"
                    aria-pressed={getauscht}
                    onClick={() => flascheTauschen(f, !getauscht)}
                  >
                    {getauscht ? "Tausch zurücknehmen" : "Flasche getauscht"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {fehlerBereich}
        {holZeile}

        <div className={s.abschluss} data-rolle="abschlussleiste">
          <div className={s.abschlussInfo}>
            <b>
              {flaschenOffen > 0
                ? `Noch ${flaschenOffen} von ${flaschen.length} abzulesen`
                : flaschenFalsch > 0
                  ? `${flaschenFalsch} Druck zu hoch`
                  : tauschOhneVerfall > 0
                    ? `Verfall der neuen ${tauschOhneVerfall === 1 ? "Flasche" : "Flaschen"} fehlt`
                    : abgelaufenOhneTausch > 0
                      ? `${abgelaufenOhneTausch} abgelaufen`
                      : zuWechseln === 0
                        ? mehrzahl(flaschen.length, "Flasche", "Flaschen")
                        : `${zuWechseln} wechseln`}
            </b>
            <div>
              {istLetzter ? "Bestätigen schließt den Check ab" : `Danach: ${PHASE_LABEL[naechste]}`}
            </div>
          </div>
          {istLetzter ? (
            <button
              className={s.abschlussGo}
              type="button"
              disabled={laeuft || gesperrt}
              onClick={abschliessen}
              data-rolle="abschliessen"
            >
              Abschließen
            </button>
          ) : (
            <button
              className={s.abschlussGo}
              type="button"
              disabled={gesperrt}
              onClick={() => setPhase(naechste)}
              data-rolle="weiter"
            >
              Weiter
            </button>
          )}
        </div>
      </>
    );
  }

  return null;
}
