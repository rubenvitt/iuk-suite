/**
 * DIE PRÜFPUNKTE DES TECHNISCHEN CHECKS (IDA-490), fest im Code. Eingeblendet wird nach Art, Antrieb und
 * Besonderheiten der Akte (`punkteFuer`). Kein `"use client"` (Falle 6).
 *
 * ⚠️ DIE SCHLÜSSEL STEHEN IN PRODUKTIONSDATEN (`fahrzeugmeldung.kategorie`/`punkt`, `technikcheck.vorlage`
 * und `ergebnisse`) UND SIND NICHT UMBENENNBAR. Ein Titel darf sich ändern — alte Checks tragen ihre Fassung
 * selbst. Ein Punkt, der wegfällt, wird gelöscht, nicht umbenannt; ein neuer bekommt einen neuen Schlüssel.
 * `katalog.test.ts` hält die Schlüssel fest.
 */
import type { AkteDTO } from "../akte/typen";
import type { VorlageKategorie, VorlagePunkt } from "./typen";

/** `fahrzeug` = nur Fahrzeug (F), `anhaenger` = nur Anhänger (A); ohne Angabe beide. */
type Nur = "fahrzeug" | "anhaenger";

interface Punkt {
  schluessel: string;
  titel: string;
  nur?: Nur;
  /** Nur mit dieser Besonderheit der Akte (`[X]`). */
  besonderheit?: string;
  /** Nicht bei Antrieb Elektro (`¬E`). */
  ohneElektro?: boolean;
  /** Nur bei Antrieb Elektro und Hybrid. */
  nurElektrisch?: boolean;
  /** Mit Füllstand (`voll` · `dreiviertel` · `halb` · `viertel`). */
  stufe?: boolean;
}

interface Kategorie {
  schluessel: string;
  titel: string;
  nur?: Nur;
  besonderheit?: string;
  punkte: readonly Punkt[];
}

export const KATALOG: readonly Kategorie[] = [
  {
    schluessel: "energie", titel: "Kraftstoff und Energie", punkte: [
      { schluessel: "tank", titel: "Tankfüllstand", stufe: true, nur: "fahrzeug", ohneElektro: true },
      { schluessel: "ladezustand", titel: "Ladezustand", stufe: true, nur: "fahrzeug", nurElektrisch: true },
      { schluessel: "adblue", titel: "AdBlue-Anzeige", besonderheit: "AdBlue" },
    ],
  },
  {
    schluessel: "karosserie", titel: "Karosserie und Verglasung", punkte: [
      { schluessel: "rundgang", titel: "Dellen, Kratzer, Risse, lose Teile" },
      { schluessel: "scheiben", titel: "Scheiben" },
      { schluessel: "kennzeichen", titel: "Kennzeichen" },
    ],
  },
  {
    schluessel: "tueren", titel: "Türen und Aufbauten", punkte: [
      { schluessel: "tueren", titel: "Türen, Klappen, Schlösser" },
      { schluessel: "trittstufen", titel: "Trittstufen", nur: "fahrzeug" },
      { schluessel: "aufbau", titel: "Aufbauten sicher befestigt" },
    ],
  },
  {
    schluessel: "reifen", titel: "Reifen und Räder", punkte: [
      { schluessel: "reifen", titel: "Schäden und Profil" },
      { schluessel: "reifendruck", titel: "Reifendruck nach Vorgabe" },
      { schluessel: "raeder", titel: "Räder und Radmuttern" },
    ],
  },
  {
    schluessel: "betrieb", titel: "Betriebsstoffe und Dichtheit", punkte: [
      { schluessel: "motoroel", titel: "Motoröl", nur: "fahrzeug", ohneElektro: true },
      { schluessel: "kuehlmittel", titel: "Kühlmittel", nur: "fahrzeug" },
      { schluessel: "waschwasser", titel: "Scheibenwaschflüssigkeit", nur: "fahrzeug" },
      { schluessel: "dichtheit", titel: "Keine Flüssigkeitsspuren am und unter dem Fahrzeug" },
    ],
  },
  {
    schluessel: "licht", titel: "Beleuchtung", punkte: [
      { schluessel: "fahrlicht", titel: "Stand-, Abblend- und Fernlicht", nur: "fahrzeug" },
      { schluessel: "bremslicht", titel: "Bremslicht" },
      { schluessel: "blinker", titel: "Blinker und Warnblinkanlage" },
      { schluessel: "rueckfahrlicht", titel: "Rückfahrlicht", nur: "fahrzeug" },
      { schluessel: "kennzeichenlicht", titel: "Kennzeichenlicht" },
      { schluessel: "ruecklicht", titel: "Rücklicht", nur: "anhaenger" },
      { schluessel: "stecker", titel: "Stecker und Kabel", nur: "anhaenger" },
      { schluessel: "umfeldlicht", titel: "Arbeits- und Umfeldbeleuchtung", nur: "fahrzeug" },
    ],
  },
  {
    schluessel: "signal", titel: "Sondersignalanlage", besonderheit: "Sondersignal", punkte: [
      { schluessel: "optisch", titel: "Blaulicht und Frontblitzer" },
      { schluessel: "akustisch", titel: "Martinshorn" },
      { schluessel: "bedienteil", titel: "Bedienteil" },
    ],
  },
  {
    schluessel: "sicht", titel: "Sicht", punkte: [
      { schluessel: "wischer", titel: "Scheibenwischer", nur: "fahrzeug" },
      { schluessel: "waschanlage", titel: "Waschanlage", nur: "fahrzeug" },
      { schluessel: "spiegel", titel: "Spiegel", nur: "fahrzeug" },
      { schluessel: "kamera", titel: "Kameras", besonderheit: "Rückfahrkamera" },
      { schluessel: "freiesicht", titel: "Freie Sicht", nur: "fahrzeug" },
    ],
  },
  {
    schluessel: "fahrerplatz", titel: "Fahrerplatz", nur: "fahrzeug", punkte: [
      { schluessel: "start", titel: "Motorstart oder Fahrbereitschaft" },
      { schluessel: "warnanzeigen", titel: "Keine Warnanzeigen" },
      { schluessel: "geraeusche", titel: "Keine auffälligen Geräusche" },
      { schluessel: "hupe", titel: "Hupe" },
      { schluessel: "gurte", titel: "Sicherheitsgurte" },
      { schluessel: "sitze", titel: "Sitzverstellung" },
    ],
  },
  {
    schluessel: "bremsen", titel: "Bremsen und Lenkung", punkte: [
      { schluessel: "betriebsbremse", titel: "Betriebsbremse", nur: "fahrzeug" },
      { schluessel: "feststellbremse", titel: "Feststellbremse" },
      { schluessel: "lenkung", titel: "Lenkung", nur: "fahrzeug" },
      { schluessel: "kupplung", titel: "Zugöse, Abreißseil und Stützrad", nur: "anhaenger" },
    ],
  },
  {
    schluessel: "sonder", titel: "Sonderausstattung", punkte: [
      { schluessel: "ladebordwand", titel: "Ladebordwand", besonderheit: "Ladebordwand" },
      { schluessel: "rampe", titel: "Rampe", besonderheit: "Rampe" },
      { schluessel: "etrittstufe", titel: "Elektrische Trittstufe", besonderheit: "Elektrische Trittstufe" },
      { schluessel: "ahk", titel: "Anhängerkupplung", besonderheit: "Anhängerkupplung" },
      { schluessel: "landstrom", titel: "Externe Stromversorgung", besonderheit: "Landstrom" },
    ],
  },
];

/** Was `punkteFuer` von der Akte braucht. */
export type AkteFuerKatalog = { fahrzeug: Pick<AkteDTO["fahrzeug"], "art">; technik: Pick<AkteDTO["technik"], "motorArt" | "besonderheiten"> };

/**
 * Die Prüfpunkte eines Fahrzeugs in der Reihenfolge des Katalogs. Eine Kategorie ohne sichtbaren Punkt
 * entfällt. Antrieb nicht erfasst (`motorArt === null`): kein Elektro, also Tank und Motoröl, kein Ladezustand.
 * Besonderheiten werden ohne Groß- und Kleinschreibung verglichen (eigene Einträge sind in der Akte erlaubt).
 */
export function punkteFuer(akte: AkteFuerKatalog): VorlageKategorie[] {
  const art: Nur = akte.fahrzeug.art === "anhaenger" ? "anhaenger" : "fahrzeug";
  const motor = akte.technik.motorArt;
  const elektro = motor === "elektro";
  const elektrisch = elektro || motor === "diesel-hybrid" || motor === "benzin-hybrid";
  const hat = new Set(akte.technik.besonderheiten.map((b) => b.trim().toLocaleLowerCase("de")));
  const sichtbar = (x: { nur?: Nur; besonderheit?: string }) =>
    (!x.nur || x.nur === art) && (!x.besonderheit || hat.has(x.besonderheit.toLocaleLowerCase("de")));
  return KATALOG.filter(sichtbar).map((k) => ({
    schluessel: k.schluessel,
    titel: k.titel,
    punkte: k.punkte
      .filter((p) => sichtbar(p) && !(p.ohneElektro && elektro) && !(p.nurElektrisch && !elektrisch))
      .map((p): VorlagePunkt => ({ schluessel: p.schluessel, titel: p.titel, stufe: p.stufe === true })),
  })).filter((k) => k.punkte.length > 0);
}

/** Titel eines Punkts im Katalog; `null`, wenn es ihn (in dieser Kategorie) nicht gibt. */
export function punktTitel(kategorie: string | null, punkt: string | null): string | null {
  if (!kategorie || !punkt) return null;
  return KATALOG.find((k) => k.schluessel === kategorie)?.punkte.find((p) => p.schluessel === punkt)?.titel ?? null;
}

/** Titel einer Kategorie im Katalog; `null`, wenn es sie nicht gibt. */
export const kategorieTitel = (kategorie: string | null): string | null =>
  (kategorie ? KATALOG.find((k) => k.schluessel === kategorie)?.titel : null) ?? null;
