/**
 * Fahrzeuge, Soll-Listen und Vorlagen. Kein "use client", kein Icon-Import.
 *
 * DIE ZENTRALE ASYMMETRIE DES MODELLS (§5.7.1), aus der jede Aggregation folgt:
 *
 *   Das SOLL ist pro (Fahrzeug, Fach, Artikel).
 *   Der BESTAND ist pro (Fahrzeug, Artikel).
 *
 * Derselbe Artikel darf in mehreren Faechern stehen — und teilt sich dann EINEN
 * Fahrzeugbestand. Deshalb wird das Soll JE ARTIKEL summiert, BEVOR es gegen den
 * Fahrzeugbestand verglichen wird (`queries.ts:290-291`). Wer je POSITION
 * vergleicht, zaehlt Artikel in zwei Faechern doppelt unter Soll.
 *
 * GRABSTEINE (`entfernt = true`) heissen „diese Vorlagen-Position ist auf diesem
 * Fahrzeug bewusst nicht vorhanden". Ein Grabstein ist KEIN Soll und wird aus der
 * Uebersicht, dem Check und der Vorlagen-Erzeugung herausgefiltert — aber
 * `sollFuerFahrzeug` gibt ihn MIT zurueck, damit der Editor ihn zeigen und
 * wiederherstellen kann. VERBINDLICH: jede neue Ansicht, die „das Soll" braucht,
 * filtert `entfernt` SELBST heraus.
 *
 * ⚠️ Die drei Vorlagen-Lesepfade liegen hier (Festlegung H4): §5.7 ist EIN
 * Abschnitt, und sie lesen dieselben Tabellen wie `fahrzeugUebersicht`.
 */
import { eq } from "drizzle-orm";
import { artikel, checks, fahrzeugTemplates, lagerorte, sollPositionen, templatePositionen } from "../../_db/schema";
import { laufwegPositionsFolge, positionsFolge } from "../positionen";
import { lagenFuerEinheit } from "./fachplaene";
import type { Einheitenart } from "../konstanten";
import { sollMaxNorm } from "../domain/sollBereich";
import { packungVon, type Packung } from "../packung";
import { bestandJeArtikelUndLagerort, type Leser } from "./bestand";
import { lagerOrte } from "./orte";
import { holPlaetzeImLager, lagerArtikelDaten, lagerArtikelVon, versorgungslager } from "./lager";
import type { HolPlaetze } from "../domain/lagerplatz";
import { lagerortVerfallListe } from "./verfall";

/**
 * DIE EINE FRAGE „taugt dieser Lagerort als Buchungsziel?" — DRK-300.
 *
 * Beide Entnahmewege und die Zielwahl stellen sie, und alle drei brauchen
 * dieselbe Antwort. Ohne sie entschiede der Fremdschlüssel, und der meldet
 * „FOREIGN KEY constraint failed" — ein Satz, der der Verwaltenden nichts sagt
 * und der Helferin am Regal noch weniger.
 *
 * ⚠️ DREI ZUSTÄNDE FALLEN DURCH, NICHT EINER: ein unbekannter Lagerort, ein
 * STILLGELEGTES Fahrzeug und ein zweites LAGER. Die beiden letzten existieren
 * — eine Prüfung, die nur auf „unbekannt" testet, lässt sie durch, und dann
 * wandert Material vom Handlager ins Handlager.
 *
 * ⚠️ SIE WIRFT NICHT. Der Verwaltungsweg macht aus dem `false` seinen Wurf (sein
 * `catch` verwandelt ihn in einen Rückgabewert), der Helfer-Weg ein `return` —
 * der hat bewusst KEIN try/catch (Global Constraint 12), und ein Wurf landete
 * dort als englischer Satz mit `digest` auf der Fehlerseite.
 */
export function istAktivesFahrzeug(db: Leser, id: string): boolean {
  const ziel = db.select().from(lagerorte).where(eq(lagerorte.id, id)).get();
  return Boolean(ziel && ziel.typ === "fahrzeug" && ziel.aktiv);
}

export function fahrzeugListe(db: Leser) {
  return db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all()
    .map((f) => ({ id: f.id, name: f.name, kennung: f.kennung,
                   aktiv: f.aktiv, templateId: f.templateId,
                   einheitenart: f.einheitenart }));
}

export type FahrzeugUebersichtZeile = {
  id: string; name: string; kennung: string | null; aktiv: boolean;
  /**
   * DRK-309 — Fahrzeug oder Tasche, `null` heisst „noch nicht zugeordnet".
   *
   * ⚠️ `null` IST KEIN FEHLER UND KEINE DRITTE ART. Es ist der ausdruecklich
   * erlaubte Zwischenstand aus Migration 0010, die bewusst nicht backfillt;
   * die Begruendung steht an der Spalte (`_db/schema.ts`). Wer ihn auf
   * „Fahrzeug" abbildet, weil das der haeufigere Fall ist, macht aus einer
   * offenen Frage still eine Antwort — und niemand sieht der Liste danach
   * noch an, was zugeordnet wurde und was geraten ist.
   */
  einheitenart: Einheitenart | null;
  positionen: number; faecher: number;
  /** Artikel, deren Fahrzeugbestand die SOLL-SUMME unterschreitet. */
  artikelUnterSoll: number;
  /**
   * DREI ANGABEN, WO FRUEHER EINE ZAHL STAND (DRK-298).
   *
   * `verfallAuffaellig` warf rot und gelb zusammen, und die Fahrzeugliste
   * zeigte die Summe als GELBEN Chip: ein Fahrzeug mit drei abgelaufenen
   * Artikeln sah aus wie eins, bei dem in drei Monaten etwas faellig wird.
   * Genau die Unterscheidung, nach der das Ticket heisst, fehlte damit auf der
   * Flaeche, auf die man zuerst schaut.
   *
   * ⚠️ DIE BEIDEN ZAHLEN UEBERSCHNEIDEN SICH NICHT. `abgelaufen` und
   * `ampel === "rot"` sind NICHT dasselbe (`domain/verfall.ts`) — eine
   * abgelaufene Meldung ist immer rot, eine rote nicht immer abgelaufen. Wer
   * `verfallWarnend` als `ampel !== "gruen"` rechnet, zaehlt jede abgelaufene
   * Meldung in BEIDEN Zahlen, und ihre Summe ist stillschweigend zu gross.
   *
   * ⚠️ `verfallAuffaellig` GIBT ES HIER NICHT MEHR — die Summe steht in der
   * Anzeige. Eine Summe NEBEN ihren Teilen ist eine zweite Wahrheit, die
   * auseinanderlaufen kann. Die gleichnamige Zahl in der CHECK-Auswertung
   * (`_actions/check.ts`, `lesepfade/checks.ts`) ist etwas anderes und bleibt.
   */
  verfallAbgelaufen: number;
  /** Gemeldete Verfaelle im Warnbereich, die NOCH NICHT abgelaufen sind. */
  verfallWarnend: number;
  /**
   * WIE WEIT IST DIESES FAHRZEUG UEBERHAUPT ANGESEHEN? — `verfallErfasst` von
   * `verfallSollArtikel` Artikeln des AKTIVEN SOLLS tragen eine Angabe, GRUENE
   * EINGESCHLOSSEN.
   *
   * ⚠️ EIN BOOLESCHES „ist gepflegt" WAERE HIER FALSCH, und der Reviewbefund zu
   * DRK-298 sagt auch, warum: der Check gibt das Verfallsdatum AUSDRUECKLICH
   * FREIWILLIG ab („nur aendern, wenn auf der Packung ein anderes Datum steht",
   * `_ui/CheckFlow.tsx`), und ein nicht geaendertes Feld wird nicht
   * uebermittelt. TEILWEISE gepflegte Fahrzeuge sind damit der NORMALFALL.
   * Wer aus EINER vorhandenen Zeile auf „gepflegt" schliesst, erklaert ein
   * Fahrzeug mit acht Soll-Artikeln und einer gruenen Angabe zum gruenen
   * Bereich — genau die falsche Entwarnung, gegen die diese Felder gebaut sind.
   *
   * ⚠️ GEZAEHLT WIRD DAS AKTIVE SOLL, NICHT DIE MELDUNGEN. Eine Meldung zu
   * einem Artikel, der nicht (mehr) im Soll steht, zaehlt NICHT mit — sonst
   * koennte ein Fahrzeug „3 von 2 erfasst" melden. Grabsteine sind kein Soll.
   *
   * ⚠️ `verfallSollArtikel === 0` HEISST „nichts zu erfassen", nicht
   * „vollstaendig": ein Fahrzeug ohne Soll hat keine Aussage, und die Anzeige
   * darf ihm keine Entwarnung ausstellen.
   */
  verfallErfasst: number;
  verfallSollArtikel: number;
  letzterCheck: Date | null;
  templateName: string | null;
};

/**
 * Verdichtete Uebersicht — je Fahrzeug nur Kennzahlen, damit die Seite bei vielen
 * Fahrzeugen scanbar bleibt.
 *
 * ⚠️ EINE Bestandsabfrage fuer ALLE Fahrzeuge (`bestandJeArtikelUndLagerort`)
 * statt der heutigen Vollladung mit Filter je Artikel je Fahrzeug — der teuerste
 * der vier quadratischen Terme, O(N_Fahrzeug · N_ArtikelImSoll · N_Buchungen)
 * (§5.2.3 b).
 */
export function fahrzeugUebersicht(db: Leser, now: Date = new Date()): FahrzeugUebersichtZeile[] {
  const fahrzeuge = db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all();
  const bestand = bestandJeArtikelUndLagerort(db);
  // Grabsteine zaehlen NIRGENDS als Soll.
  const allSoll = db.select().from(sollPositionen).all().filter((s) => !s.entfernt);
  const templateNamen = new Map(
    db.select().from(fahrzeugTemplates).all().map((t) => [t.id, t.name]));

  /**
   * ⚠️ OHNE `nurWarnend` GELESEN — und das ist der Grund, warum diese Schleife
   * nicht kuerzer sein kann. `nurWarnend: true` wirft gruene Zeilen weg, und
   * genau sie beantworten „ist hier ueberhaupt etwas gepflegt?". Mit dem Filter
   * waere `verfallGepflegt` fuer ein sauber gepflegtes, unauffaelliges Fahrzeug
   * `false` — die Luecke, gegen die das Feld gebaut ist, waere wieder da,
   * obwohl der Name das Gegenteil behauptet.
   */
  const verfallProFzg = new Map<string,
    { abgelaufen: number; warnend: number; artikel: Set<string> }>();
  for (const z of lagerortVerfallListe(db, {}, now)) {
    const stand = verfallProFzg.get(z.lagerortId)
      ?? { abgelaufen: 0, warnend: 0, artikel: new Set<string>() };
    // SICH AUSSCHLIESSEND: eine abgelaufene Meldung ist rot, zaehlt aber NUR
    // links — sonst stuende sie in beiden Zahlen und ihre Summe waere zu gross.
    if (z.abgelaufen) stand.abgelaufen += 1;
    else if (z.ampel !== "gruen") stand.warnend += 1;
    // Die Artikelmenge traegt AUCH die gruenen — sie beantwortet „angesehen?",
    // nicht „auffaellig?".
    stand.artikel.add(z.artikelId);
    verfallProFzg.set(z.lagerortId, stand);
  }

  const letzterProFzg = new Map<string, Date>();
  for (const c of db.select().from(checks).all()) {
    if (!c.completedAt) continue;
    const prev = letzterProFzg.get(c.fahrzeugId);
    if (!prev || c.completedAt > prev) letzterProFzg.set(c.fahrzeugId, c.completedAt);
  }

  return fahrzeuge
    .map((f) => {
      const soll = allSoll.filter((s) => s.fahrzeugId === f.id);
      const faecher = new Set(soll.map((s) => s.fachLabel));
      // SOLL JE ARTIKEL SUMMIEREN, DANN vergleichen (§5.7.1).
      const sollProArtikel = new Map<string, number>();
      for (const s of soll) {
        sollProArtikel.set(s.artikelId, (sollProArtikel.get(s.artikelId) ?? 0) + s.soll);
      }
      const imFahrzeug = bestand.get(f.id);
      let artikelUnterSoll = 0;
      for (const [artikelId, sollSumme] of sollProArtikel) {
        if ((imFahrzeug?.get(artikelId) ?? 0) < sollSumme) artikelUnterSoll += 1;
      }
      const verfall = verfallProFzg.get(f.id);
      // ⚠️ UEBER `sollProArtikel` und nicht ueber die Meldungen — die Schleife
      // laeuft damit ueber das SOLL und kann die Quote nicht ueberschreiten.
      let verfallErfasst = 0;
      for (const artikelId of sollProArtikel.keys()) {
        if (verfall?.artikel.has(artikelId)) verfallErfasst += 1;
      }
      return {
        id: f.id, name: f.name, kennung: f.kennung, aktiv: f.aktiv,
        einheitenart: f.einheitenart,
        positionen: soll.length, faecher: faecher.size, artikelUnterSoll,
        verfallAbgelaufen: verfall?.abgelaufen ?? 0,
        verfallWarnend: verfall?.warnend ?? 0,
        verfallErfasst,
        verfallSollArtikel: sollProArtikel.size,
        letzterCheck: letzterProFzg.get(f.id) ?? null,
        templateName: f.templateId ? (templateNamen.get(f.templateId) ?? null) : null,
      };
    })
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name));
}

export type SollHerkunft = "manuell" | "vorlage" | "ueberschrieben";

export type SollZeile = {
  id: string; fachLabel: string; sort: number; artikelId: string; artikelName: string;
  /**
   * IDA-450: das Fach im VERSORGUNGSLAGER der Einheit — Handlager oder Bund-Lager. Der Name ist
   * älter als das Bund-Lager und bleibt, weil Check, Checkliste und Vorlagen ihn lesen.
   */
  einheit: string; handlagerFach: string; soll: number;
  /** IDA-445 — die Packung des Artikels („+1 Dose" beim Zählen), `null` = keine. */
  packung: Packung | null;
  /** recorded Bestand AUF dem Fahrzeug — Ausgangspunkt des Abgleichs. */
  fahrzeugBestand: number;
  /** IDA-450: im Versorgungslager der Einheit verfuegbar zum Nachfuellen (Name wie `handlagerFach`). */
  handlagerBestand: number;
  herkunft: SollHerkunft;
  /** GRABSTEIN: zaehlt nicht als Soll. Diese Funktion filtert ihn NICHT heraus. */
  entfernt: boolean;
  /** IDA-223: kommt in jeden Kurzcheck. */
  immerZaehlen: boolean;
  /** IDA-247: „OK bis", `null` = kein Bereich (`_lib/domain/sollBereich.ts`). */
  sollMax: number | null;
  /** IDA-476: Stammplatz und Nachfüllplatz im Versorgungslager, als Wörter für den Check. */
  plaetze: HolPlaetze;
};

export function sollFuerFahrzeug(db: Leser, fahrzeugId: string): SollZeile[] {
  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  const bestand = bestandJeArtikelUndLagerort(db);
  const imFahrzeug = bestand.get(fahrzeugId);
  // K1 (DRK-297, Gesamtpruefung): `handlagerBestand` muss ueber DENSELBEN
  // Bereich summieren, ueber den `check.ts:223` bucht (`vonOrten:
  // handlagerOrte(tx)`) — die Wurzel UND ihre Schraenke. Ein Griff auf
  // `bestand.get(HANDLAGER_ID)` allein sah nur die Wurzel: sobald Bestand in
  // einem Schrank lag und die Wurzel leer war, zeigte der Fahrzeug-Check "im
  // Handlager 0", obwohl der Server denselben Bestand anstandslos aus dem
  // Schrank gebucht haette (greedy Vorschlag, Knappheitswarnung und Anzeige
  // haengen alle an dieser einen Zahl).
  //
  // IDA-450: derselbe Bereich heißt seither „das Versorgungslager der Einheit" — der Check bucht
  // aus `lagerOrte(tx, versorgungslager(…))`, und genau darüber summiert diese Zahl.
  //
  // ⚠️ NICHT mit `imFahrzeug` verwechseln: ein Fahrzeug ist ein einzelner
  // Ort, kein Bereich — dort bleibt `bestand.get(fahrzeugId)` richtig.
  const lager = versorgungslager(db, fahrzeugId);
  const lagerDaten = lagerArtikelDaten(db, lager.id);
  const lagerBereich = lagerOrte(db, lager.id);
  const plaetzeVon = holPlaetzeImLager(db, lager, lagerDaten, bestand);
  const lagerBestandJeArtikel = new Map<string, number>();
  for (const ortId of lagerBereich) {
    const imOrt = bestand.get(ortId);
    if (!imOrt) continue;
    for (const [artikelId, menge] of imOrt) {
      lagerBestandJeArtikel.set(
        artikelId, (lagerBestandJeArtikel.get(artikelId) ?? 0) + menge);
    }
  }
  return db.select().from(sollPositionen)
    .where(eq(sollPositionen.fahrzeugId, fahrzeugId)).all()
    .map((p) => {
      const a = arts.get(p.artikelId);
      // `queries.ts:330` — die Herkunft ist abgeleitet, keine eigene Spalte.
      const herkunft: SollHerkunft = !p.templatePositionId
        ? "manuell"
        : p.ueberschrieben ? "ueberschrieben" : "vorlage";
      return {
        id: p.id, fachLabel: p.fachLabel, sort: p.sort, artikelId: p.artikelId,
        // Tolerant gegen Waisen: `ergebnis`-JSONs und Importe koennen auf
        // geloeschte Zeilen zeigen, und eine Seite darf daran nicht abstuerzen.
        artikelName: a?.name ?? "–", einheit: a?.einheit ?? "",
        packung: a ? packungVon(a) : null,
        handlagerFach: lagerArtikelVon(lagerDaten, p.artikelId).fach, soll: p.soll,
        fahrzeugBestand: imFahrzeug?.get(p.artikelId) ?? 0,
        handlagerBestand: lagerBestandJeArtikel.get(p.artikelId) ?? 0,
        herkunft, entfernt: p.entfernt, immerZaehlen: p.immerZaehlen,
        sollMax: sollMaxNorm(p.soll, p.sollMax),
        plaetze: plaetzeVon(p.artikelId),
      };
    })
    // IDA-441: im Laufweg des Fachplans; ohne Plan ist das die natürliche Fachfolge.
    .sort(laufwegPositionsFolge(lagenFuerEinheit(db, fahrzeugId)));
}

export type TemplateUebersichtZeile = {
  id: string; name: string; aktiv: boolean;
  positionen: number; faecher: number; fahrzeuge: number;
};

export function templateUebersicht(db: Leser): TemplateUebersichtZeile[] {
  const templates = db.select().from(fahrzeugTemplates).all();
  const allPos = db.select().from(templatePositionen).all();
  const fahrzeuge = db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all();
  return templates
    .map((t) => {
      const pos = allPos.filter((p) => p.templateId === t.id);
      return {
        id: t.id, name: t.name, aktiv: t.aktiv,
        positionen: pos.length,
        faecher: new Set(pos.map((p) => p.fachLabel)).size,
        fahrzeuge: fahrzeuge.filter((f) => f.templateId === t.id).length,
      };
    })
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name));
}

export type TemplatePositionZeile = {
  id: string; fachLabel: string; sort: number; artikelId: string; artikelName: string;
  einheit: string; handlagerFach: string; soll: number;
  /** IDA-223: kommt in jeden Kurzcheck der verknuepften Einheiten. */
  immerZaehlen: boolean;
  /** IDA-247: „OK bis", `null` = kein Bereich. */
  sollMax: number | null;
};

export type TemplateDetail = {
  id: string; name: string; aktiv: boolean;
  positionen: TemplatePositionZeile[];
  /**
   * ⚠️ MIT `einheitenart` (DRK-309, Reviewrunde 4). Eine Vorlage ist nicht
   * mehr zwangslaeufig eine Fahrzeugvorlage: dieselbe Soll-Liste kann an
   * einem RTW und an drei Sanitaetstaschen haengen. Wer hier liest, wer diese
   * Vorlage nutzt, und nur Namen sieht, muss die Art aus dem Namen raten —
   * und genau das darf er seit dieser Aenderung nicht mehr (eine „Tasche"
   * heisst nicht zwangslaeufig so, s. `konstanten.ts`).
   */
  fahrzeuge: {
    id: string; name: string; kennung: string | null; aktiv: boolean;
    einheitenart: Einheitenart | null;
  }[];
};

export function templateDetail(db: Leser, id: string): TemplateDetail | null {
  const t = db.select().from(fahrzeugTemplates)
    .where(eq(fahrzeugTemplates.id, id)).get();
  if (!t) return null;
  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  const positionen = db.select().from(templatePositionen)
    .where(eq(templatePositionen.templateId, id)).all()
    .map((p) => {
      const a = arts.get(p.artikelId);
      return {
        id: p.id, fachLabel: p.fachLabel, sort: p.sort, artikelId: p.artikelId,
        artikelName: a?.name ?? "–", einheit: a?.einheit ?? "",
        handlagerFach: a?.fach ?? "", soll: p.soll, immerZaehlen: p.immerZaehlen,
        sollMax: sollMaxNorm(p.soll, p.sollMax),
      };
    })
    .sort(positionsFolge);
  const fahrzeuge = db.select().from(lagerorte).where(eq(lagerorte.templateId, id)).all()
    .map((f) => ({
      id: f.id, name: f.name, kennung: f.kennung, aktiv: f.aktiv,
      einheitenart: f.einheitenart,
    }))
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name));
  return { id: t.id, name: t.name, aktiv: t.aktiv, positionen, fahrzeuge };
}

export function templateListeAktiv(db: Leser) {
  return db.select().from(fahrzeugTemplates).where(eq(fahrzeugTemplates.aktiv, true)).all()
    .map((t) => ({ id: t.id, name: t.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
