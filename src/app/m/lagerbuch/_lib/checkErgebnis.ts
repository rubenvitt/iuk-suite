/**
 * EIN Parser fuer die zwei inkompatiblen JSON-Formate in `checks.ergebnis`
 * (§4.10). Kein "use client", kein Datenbankzugriff.
 *
 * WARUM ES DIESE DATEI GIBT. Die Alt-Anwendung parst dasselbe Feld an ZWEI
 * Stellen dupliziert, jeweils mit einem nackten `catch { }` (`queries.ts:382`,
 * `:435 ff.`). Das funktioniert und muss zweimal gepflegt werden — und genau
 * daraus entsteht die Doppelrechnung aus §5.8.3, bei der Uebersicht und Detail
 * fuer DASSELBE JSON verschiedene Summen liefern koennen.
 *
 * ⚠️ FELDNAMEN IM V2-FORMAT SIND NICHT UMBENENNBAR. Sie stehen in
 * Produktionsdaten; wird einer geaendert, wird jede historische Auswertung STUMM
 * 0 — kein Fehler, keine Meldung, nur Nullen (§4.10, 1:1-Pflicht 2).
 *
 * ⚠️ DER V1-ZWEIG WANDERT MIT. Das Altformat ist im Produktionsbestand und NICHT
 * konvertierbar (es traegt die Information schlicht nicht). Faellt der Zweig weg,
 * zeigen alte Checks leere Detaillisten statt der Zusammenfassung — und das ist
 * die einzige Auswertung, die es fuer sie je gab.
 */
import type { FahrzeugRoh } from "./domain/fahrzeugpruefung";
/**
 * Die Art einer Pruefung. `verwaltung` ist der Check der Verwaltung (kein
 * Helfer-Ablauf): er traegt zusaetzlich Bewegungen je Artikel und einen
 * Kommentar. Die Whitelist in `parseCheckErgebnis` und `checkArtUndPlomben`
 * haengt an diesem Typ — ein vierter Wert muss an beiden Stellen auftauchen.
 */
export type CheckArt = "kurz" | "voll" | "verwaltung";

/** V2: eine gezaehlte Position. `sollPositionId` zeigt auf `soll_positionen.id`
 *  und kann auf eine geloeschte Zeile zeigen — `ergebnis` ist freies JSON OHNE
 *  Fremdschluessel. Der Leser ueberbrueckt das tolerant (T49). */
export type CheckPositionRoh = {
  sollPositionId?: string;
  artikelId: string;
  soll?: number;
  ist?: number;
  /** IDA-247: „OK bis" zum Zeitpunkt des Checks, nur wenn gesetzt. */
  sollMax?: number;
  /** IDA-247: von dieser Position in die Entnahmebox gelegt, nur wenn > 0. */
  box?: number;
  /**
   * IDA-442: die Zählung beim Aufdecken des Fachs, nur wenn sie danach geändert wurde (Vermerk für
   * die Verwaltung). Fehlt in jedem älteren Check und bei jeder unveränderten Zählung.
   */
  istAufgedeckt?: number;
};

/** V2: die Aggregation JE ARTIKEL — nicht je Position. Der Fahrzeugbestand ist
 *  pro (Artikel, Lagerort); liegt derselbe Artikel in zwei Faechern, teilen sich
 *  die Positionen EINEN Bestand (§5.7.1). */
export type CheckArtikelRoh = {
  artikelId: string;
  positionen?: number;
  sollSumme?: number;
  istSumme?: number;
  recordedVorher?: number;
  korrektur?: number;
  nachfuellGewuenscht?: number;
  nachfuellGebucht?: number;
  /** IDA-247: in die Entnahmebox umgelagert, nur wenn > 0. */
  boxGebucht?: number;
  /**
   * Verwaltungscheck: aus dem Bestand genommen (Aussondern). Nur wenn > 0; fehlt
   * in jedem aelteren Check und zaehlt dann 0. Erhoeht `offen` (siehe
   * `offenJeArtikel`).
   */
  ausgesondert?: number;
  /** Verwaltungscheck: aus dem Rücklauf zurück in den Bestand gelegt, nur wenn > 0. */
  zurueckgelegt?: number;
  /** Verwaltungscheck: aus dem Lager aufgefüllt, nur wenn > 0. Senkt `offen`. */
  aufgefuellt?: number;
};

/** V2: die Geraete-Quittierung. ⚠️ `zustand` ist ein FREIER String, weil ein
 *  Altcheck theoretisch einen fremden Wert tragen kann. Beim SCHREIBEN ist er ab
 *  Teil 4 ein Zod-Enum, beim ANZEIGEN bleibt er tolerant (§5.8.2). */
export type CheckGeraetRoh = {
  geraetId: string;
  vorhanden?: boolean;
  zustand?: string | null;
  bemerkung?: string | null;
  /** IDA-411: nur bei Geräten mit Selbsttest-Frage. Fehlt = nicht gefragt (jeder Altcheck). */
  selbsttest?: boolean | null;
  /** IDA-461: das Ablaufdatum („YYYY-MM-DD"), das dieser Check am Erste-Hilfe-Kasten eingetragen hat. */
  ablaufGesetzt?: string | null;
  /** IDA-461: der Kasten war bei diesem Check abgelaufen. Fehlt = nein oder nicht geprüft. */
  abgelaufen?: boolean;
};

/**
 * V2: die Sauerstoff-Messung.
 *
 * ⚠️ `nennfuelldruckBar` ist `number | null | undefined`, und alle DREI Zustaende
 * sind verschieden (§5.12):
 *   - eine Zahl  → der Snapshot zum Check-Zeitpunkt, die richtige Bezugsgroesse;
 *   - `undefined`→ der Snapshot FEHLT (jeder Check vor seiner Einfuehrung);
 *   - `null`     → ausdruecklich „unbekannt" (ab jetzt geschrieben).
 * Ein Parser, der `null` auf `undefined` normalisiert oder auf 200 setzt, nimmt
 * dem Leser die Moeglichkeit, „Nennfuelldruck unbekannt" zu erkennen — und dann
 * ist der `?? 200`-Rueckfall wieder da, nur eine Ebene tiefer.
 */
/** IDA-433: ein BZ-Gerät im Check — geprüft wird nur, ob es da ist. */
export type CheckBzRoh = {
  bzGeraetId: string;
  vorhanden?: boolean;
};

/**
 * IDA-447: ein Gerät einer ANDEREN Einheit, im Check gescannt und als „falsches Gerät“ gemeldet.
 * Name und Ort sind der Stand beim Check — das Gerät kann danach umgesetzt werden.
 */
export type CheckFremdesGeraetRoh = {
  geraetId: string;
  name?: string;
  ort?: string;
};

export type CheckFlascheRoh = {
  flascheId: string;
  druckBar?: number;
  nennfuelldruckBar?: number | null;
  /**
   * IDA-448 — der Verfall der Flasche am Platz NACH diesem Check („YYYY-MM“), `getauscht` beim
   * Tausch gegen eine Reserveflasche, `abgelaufen` als Snapshot: die Flasche blieb abgelaufen an
   * Bord, und der Check hat sie als Mangel gemeldet. Alle drei fehlen in jedem älteren Check;
   * `getauscht` und `abgelaufen` stehen nur, wenn sie wahr sind.
   */
  verfall?: string;
  getauscht?: true;
  abgelaufen?: true;
};

/** V2: der im Fahrzeug gemeldete Verfall. `ampel`/`abgelaufen` sind der Snapshot
 *  von damals; die Leser rechnen die Ampel NEU gegen heute (§5.6.3). */
export type CheckVerfallRoh = {
  artikelId: string;
  verfall: string;
  ampel?: string;
  abgelaufen?: boolean;
};

/** V1 (alt, vor dem Fahrzeugbestand): ein Array ohne Positionsdetails. */
/**
 * IDA-222: eine Plombe im Check. Im Kurzcheck ABGELESEN (`erwartet` gegen
 * `gelesen`, `intakt`), im Vollcheck GESETZT (nur `gesetzt`). Altchecks tragen
 * die Liste nicht.
 */
export type CheckPlombeRoh = {
  plombeId: string;
  bezeichnung?: string;
  erwartet?: string | null;
  gelesen?: string | null;
  intakt?: boolean;
  gesetzt?: string;
};

export type CheckErgebnisV1 = {
  version: 1;
  eintraege: { fehlt?: number; gebucht?: number }[];
};

/** V2 (heute): ein Objekt mit fuenf Schluesseln (`check.ts:167`). */
export type CheckErgebnisV2 = {
  version: 2;
  positionen: CheckPositionRoh[];
  artikel: CheckArtikelRoh[];
  geraete: CheckGeraetRoh[];
  flaschen: CheckFlascheRoh[];
  verfall: CheckVerfallRoh[];
  /**
   * IDA-222: Kurz- oder Vollcheck. ⚠️ ADDITIV UND OPTIONAL: jeder Check vor
   * IDA-222 traegt das Feld nicht und war ein Vollcheck — Leser fragen
   * `art === "kurz"`, nie `art === "voll"`. ⚠️ `"verwaltung"` ist KEIN Vollcheck:
   * er darf ein Teil sein (nur ein Fach, nur Geraete, Spec 6.12.6). Wer daraus
   * „vollständig" ableitet, fragt deshalb nach beiden (`checks/page.tsx`).
   */
  art?: CheckArt;
  /** Verwaltungscheck: Freitext der Verwaltung zum Check. Fehlt = keiner. */
  kommentar?: string;
  /** IDA-222: abgelesene bzw. gesetzte Plomben; fehlt bei Altchecks. */
  plomben?: CheckPlombeRoh[];
  /** IDA-433: die geprüften BZ-Geräte; fehlt in jedem älteren Check. */
  bzGeraete?: CheckBzRoh[];
  /** IDA-447: gescannte Geräte anderer Einheiten; fehlt, wo es keine gab. */
  fremdeGeraete?: CheckFremdesGeraetRoh[];
  /**
   * IDA-449: der Schritt „Fahrzeug" (WOLKE). Fehlt in jedem älteren Check, in jeder Tasche und im
   * Verwaltungscheck. Beim Anzeigen tolerant wie `zustand` an den Geräten: nur `art` und `punkte` müssen
   * die Form haben.
   */
  fahrzeug?: FahrzeugRoh;
  /**
   * §11.5, Zustand 27: der Rohwert war NICHT lesbar — kein JSON, oder JSON in
   * einer Form, die kein Ergebnis sein kann. Die Listen sind dann leer, aber
   * NICHT WEIL nichts zu melden war.
   *
   * ⚠️ ADDITIV UND OPTIONAL, und das ist keine Bequemlichkeit: `undefined` ist
   * der Vorgabewert „lesbar". Jede bestehende Aufrufstelle und jede bestehende
   * Zusicherung ueber ein gutes Ergebnis bleibt damit woertlich gueltig — nur
   * die drei Fehlerwege tragen das Feld ueberhaupt.
   *
   * ⚠️ NUR `true`, nie `false`. Ein geschriebenes `unlesbar: false` staende in
   * jedem guten Ergebnis und machte aus dem Ausnahmefall ein Regelfeld; die
   * Leser fragen `=== true` bzw. truthy.
   *
   * ⚠️ NICHT DASSELBE WIE `altFormat` (§11.5, Zustand 26). Das Altformat ist
   * LESBAR, es traegt nur keine Positionsdetails — es bleibt V1 und behaelt sein
   * eigenes Signal. Werden beide zusammengelegt, verliert der Leser genau die
   * Unterscheidung „alt" gegen „kaputt", die ueber Datenrettung entscheidet.
   */
  unlesbar?: true;
};

export type CheckErgebnis = CheckErgebnisV1 | CheckErgebnisV2;

/**
 * Der LEERE, aber gueltige V2-Wert: ein Check, der wirklich nichts zu melden
 * hatte.
 *
 * ⚠️ Seit T176a1 ist er NICHT MEHR der Wert jedes Lesefehlers. Ein Leseabbruch
 * traegt zusaetzlich `unlesbar: true` (§11.5, Zustand 27) — ohne diesen
 * Unterschied ist „0 Positionen" von „Ergebnis kaputt" nicht trennbar, und die
 * Detailseite zeigt fuer einen zerstoerten Datensatz eine ruhige Null.
 *
 * ⚠️ Er wird NIE direkt zurueckgegeben — `parseCheckErgebnis` baut jedes Mal eine
 * frische Kopie. Sonst teilten sich zwei Aufrufer dieselben Arrays, und ein
 * `.sort()` im Leser (T49 sortiert alle vier Detaillisten) veraenderte die Ausgabe
 * des anderen. Uebersicht und Detail rufen denselben Parser.
 *
 * ⚠️ Review-Fix T37: EINGEFROREN — nicht nur die Konstante selbst, auch jede der
 * fuenf Listen darin. Ein `Object.freeze` allein auf dem Objekt liesse `push` auf
 * `.positionen` weiterhin zu; erst das Einfrieren der Arrays verhindert, dass ein
 * kuenftiger Aufrufer (T40, T49) versehentlich DIREKT auf dieser Konstante statt
 * auf dem Rueckgabewert von `parseCheckErgebnis` mutiert und sie damit fuer den
 * Rest der Prozesslaufzeit verfaelscht — der Typ bleibt dabei unveraendert
 * (mutierbare Arrays), nur der Laufzeitwert ist geschuetzt.
 */
export const LEERES_ERGEBNIS: CheckErgebnisV2 = {
  version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [],
};
Object.freeze(LEERES_ERGEBNIS.positionen);
Object.freeze(LEERES_ERGEBNIS.artikel);
Object.freeze(LEERES_ERGEBNIS.geraete);
Object.freeze(LEERES_ERGEBNIS.flaschen);
Object.freeze(LEERES_ERGEBNIS.verfall);
Object.freeze(LEERES_ERGEBNIS);

/** Frische, leere V2-Struktur — nie die geteilte Konstante. */
function leer(): CheckErgebnisV2 {
  return { version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [] };
}

/**
 * Dieselbe leere Struktur, aber mit dem Grund dabei: hier ist nichts drin, WEIL
 * der Rohwert nicht lesbar war (§11.5, Zustand 27).
 *
 * ⚠️ `if (!roh)` GEHOERT NICHT HIERHER, obwohl es der dritte `leer()`-Weg ist.
 * `checks.ergebnis` ist nullable (`schema.ts:232`), und ein OFFENER Check hat
 * planmaessig keins: `seedLokal.ts:523-526` legt genau diese Bauform an
 * (`completedAt: null, ergebnis: null`), das Schema sieht sie ausdruecklich vor
 * (`completed_at IS NULL`, §4.4). „Noch nicht geschrieben" ist kein Lesefehler —
 * wer es dazuzaehlt, meldet „Ergebnis unlesbar" fuer einen Check, an dem
 * niemand fertig war. Ein LEERER STRING dagegen ist ein geschriebener Wert, der
 * nichts traegt, und zaehlt mit.
 */
function unlesbar(): CheckErgebnisV2 {
  return { ...leer(), unlesbar: true };
}

/** Nimmt eine Liste nur an, wenn sie wirklich ein Array ist. */
function liste<T>(wert: unknown): T[] {
  return Array.isArray(wert) ? (wert as T[]) : [];
}

/**
 * Parst `checks.ergebnis`.
 *
 * DER DISKRIMINATOR IST `version`, nicht `Array.isArray` am Aufrufort. Beide
 * Leser bekommen ein Objekt, dessen Form TypeScript unterscheiden kann; wer
 * weiterhin `Array.isArray(raw)` schreibt, hat den Parser gebaut und nicht
 * benutzt.
 *
 * ⚠️ `"[]"` BLEIBT V1. Es ist der Vorgabewert des Alt-Lesers
 * (`JSON.parse(c.ergebnis ?? "[]")`, `queries.ts:366`); kippte es in den
 * V2-Zweig, waere `altFormat` fuer einen Altcheck ohne Eintraege falsch.
 */
export function parseCheckErgebnis(roh: string | null): CheckErgebnis {
  // `null` = noch kein Ergebnis geschrieben (offener Check, §4.4) → LESBAR leer.
  // `""` = ein geschriebener Wert, der nichts traegt → unlesbar. Siehe `unlesbar()`.
  //
  // ⚠️ `undefined` GEHOERT AUSDRUECKLICH DAZU, obwohl die Signatur es heute
  // ausschliesst. Vor T176a1 fing `if (!roh)` es mit ab; liesse man es hier
  // durch, landete es in `JSON.parse(undefined)` → `catch` → „unlesbar", und
  // eine kuenftige Signaturerweiterung produzierte still eine Warnung fuer einen
  // Datensatz, an dem nichts kaputt ist.
  if (roh === null || roh === undefined) return leer();
  if (roh === "") return unlesbar();
  let daten: unknown;
  try {
    daten = JSON.parse(roh);
  } catch {
    return unlesbar();
  }
  if (Array.isArray(daten)) {
    return { version: 1, eintraege: daten as CheckErgebnisV1["eintraege"] };
  }
  // `typeof null === "object"` — deshalb die Null-Pruefung. Ein Skalar
  // (`5`, `"text"`, `true`) parst erfolgreich und ist trotzdem kein Ergebnis.
  if (daten === null || typeof daten !== "object") return unlesbar();
  const o = daten as Record<string, unknown>;
  return {
    version: 2,
    positionen: liste<CheckPositionRoh>(o.positionen),
    artikel: liste<CheckArtikelRoh>(o.artikel),
    geraete: liste<CheckGeraetRoh>(o.geraete),
    flaschen: liste<CheckFlascheRoh>(o.flaschen),
    verfall: liste<CheckVerfallRoh>(o.verfall),
    ...(o.art === "kurz" || o.art === "voll" || o.art === "verwaltung" ? { art: o.art } : {}),
    ...(typeof o.kommentar === "string" && o.kommentar !== "" ? { kommentar: o.kommentar } : {}),
    ...(Array.isArray(o.plomben) ? { plomben: o.plomben as CheckPlombeRoh[] } : {}),
    ...(Array.isArray(o.bzGeraete) ? { bzGeraete: o.bzGeraete as CheckBzRoh[] } : {}),
    ...(Array.isArray(o.fremdeGeraete) ? { fremdeGeraete: o.fremdeGeraete as CheckFremdesGeraetRoh[] } : {}),
    ...(fahrzeugAus(o.fahrzeug) ? { fahrzeug: o.fahrzeug as FahrzeugRoh } : {}),
  };
}

function fahrzeugAus(wert: unknown): boolean {
  if (wert === null || typeof wert !== "object") return false;
  const f = wert as Record<string, unknown>;
  return (f.art === "fahrzeug" || f.art === "anhaenger") && Array.isArray(f.punkte);
}

/**
 * IDA-222: Art und Plomben eines Checks — fuer Verlauf und Detailseite.
 *
 * Eigene Funktion statt weiterer Felder in `CheckSummen`: die Summen sind
 * Zahlen ueber den Bestand, diese hier sind die Art der Pruefung. Altchecks
 * und unlesbare Ergebnisse sind Vollchecks ohne Plomben.
 */
export function checkArtUndPlomben(roh: string | null): {
  art: CheckArt;
  plomben: CheckPlombeRoh[];
  plombenOffen: number;
} {
  const e = parseCheckErgebnis(roh);
  if (e.version !== 2) return { art: "voll", plomben: [], plombenOffen: 0 };
  const plomben = e.plomben ?? [];
  return {
    // Unbekannte Werte bleiben „voll" (Altchecks, fremde Schreiber).
    art: e.art === "kurz" || e.art === "verwaltung" ? e.art : "voll",
    plomben,
    plombenOffen: plomben.filter((p) => p.intakt === false).length,
  };
}
