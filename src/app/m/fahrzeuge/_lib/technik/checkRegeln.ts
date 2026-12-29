/**
 * DIE PRÜFREGELN DES TECHNISCHEN CHECKS (IDA-490, Etappe 2) — ohne Datenbank, ohne Uhr. Das Telefon prüft damit
 * vor dem Senden, der Server beim Speichern (`check.ts`) noch einmal: beide sagen dasselbe. Kein `"use client"`.
 */
import { FUELLSTUFEN, type CheckEingabe, type KmHinweis, type MangelEintrag, type VorlageKategorie } from "./typen";
import { MAX_FOTOS_JE_MANGEL } from "./grenzen";

export interface CheckFehler {
  /** `name`, `km`, `punkt.<schlüssel>`, `mangel.<schlüssel>` … — das Feld, an dem der Fehler steht. */
  feld: string;
  fehler: string;
}

/** Der Kilometerstand liegt unter dem der Akte und ist noch nicht bestätigt. */
export const KM_NIEDRIGER = "Der Kilometerstand ist niedriger als zuletzt erfasst.";

/** Höchstwert eines Kilometerstands (wie in der Akte). */
export const KM_GRENZE = 9_999_999;

/** Was der Check mit dem Kilometerstand macht: übernehmen, behalten, niedriger (mit Bestätigung), Anhänger. */
export function kmHinweisFuer(anhaenger: boolean, km: number | null, kmAkte: number | null): KmHinweis | null {
  if (anhaenger) return "anhaenger";
  if (km === null) return null;
  if (kmAkte === null || km > kmAkte) return "uebernommen";
  if (km === kmAkte) return "gleich";
  return "niedriger";
}

function pruefeMangel(m: MangelEintrag): CheckFehler | null {
  const feld = `mangel.${m.schluessel}`;
  if (m.art === "neu") {
    if (!m.beschreibung.trim()) return { feld: `${feld}.beschreibung`, fehler: "Beschreibung fehlt." };
    if (m.fotos > MAX_FOTOS_JE_MANGEL) return { feld, fehler: `Höchstens ${MAX_FOTOS_JE_MANGEL} Fotos je Mangel.` };
  } else if (m.art === "bekannt") {
    if (!m.meldungId) return { feld, fehler: "Wähl die Meldung." };
    if (m.fotos > MAX_FOTOS_JE_MANGEL) return { feld, fehler: `Höchstens ${MAX_FOTOS_JE_MANGEL} Fotos je Mangel.` };
  }
  return null;
}

/**
 * Prüft eine Sendung gegen die Prüfpunkte dieses Fahrzeugs. Liefert den ersten Fehler oder `null`. Jeder Punkt
 * der Vorlage braucht genau ein Ergebnis; „nicht geprüft“ eine Begründung; ein Punkt mit Füllstand die Stufe
 * (außer bei „nicht geprüft“ und „nicht vorhanden“); „Mangel“ mindestens einen Mangel. Beim Fahrzeug ist der
 * Kilometerstand Pflicht, ein niedrigerer braucht die Bestätigung.
 */
export function pruefeCheckEingabe(
  e: Pick<CheckEingabe, "name" | "km" | "kmNiedrigerBestaetigt" | "punkte" | "frei">,
  kontext: { vorlage: readonly VorlageKategorie[]; anhaenger: boolean; kmAkte: number | null },
): CheckFehler | null {
  if (!e.name.trim()) return { feld: "name", fehler: "Name fehlt." };
  if (!kontext.anhaenger) {
    if (e.km === null || !Number.isInteger(e.km) || e.km < 0 || e.km > KM_GRENZE) return { feld: "km", fehler: "Kilometerstand fehlt." };
    if (kmHinweisFuer(false, e.km, kontext.kmAkte) === "niedriger" && !e.kmNiedrigerBestaetigt) return { feld: "km", fehler: KM_NIEDRIGER };
  }
  const jePunkt = new Map<string, CheckEingabe["punkte"][number]>();
  for (const p of e.punkte) {
    if (jePunkt.has(p.punkt)) return { feld: `punkt.${p.punkt}`, fehler: "Ein Prüfpunkt steht doppelt in der Sendung." };
    jePunkt.set(p.punkt, p);
  }
  const bekannteMeldungen = new Set<string>();
  const schluessel = new Set<string>();
  const alle = [...e.punkte.flatMap((p) => p.maengel), ...e.frei];
  for (const m of alle) {
    if (schluessel.has(m.schluessel)) return { feld: `mangel.${m.schluessel}`, fehler: "Ein Mangel steht doppelt in der Sendung." };
    schluessel.add(m.schluessel);
    if (m.art !== "neu") {
      if (bekannteMeldungen.has(m.meldungId)) return { feld: `mangel.${m.schluessel}`, fehler: "Diese Meldung ist schon gewählt." };
      bekannteMeldungen.add(m.meldungId);
    }
  }
  const sichtbar = new Set(kontext.vorlage.flatMap((k) => k.punkte.map((p) => p.schluessel)));
  for (const p of e.punkte) if (!sichtbar.has(p.punkt)) return { feld: `punkt.${p.punkt}`, fehler: "Diesen Prüfpunkt gibt es bei diesem Fahrzeug nicht." };
  for (const k of kontext.vorlage) {
    for (const v of k.punkte) {
      const p = jePunkt.get(v.schluessel);
      const feld = `punkt.${v.schluessel}`;
      if (!p) return { feld, fehler: `${v.titel}: Ergebnis fehlt.` };
      if (p.ergebnis === "nicht_geprueft" && !p.begruendung?.trim()) return { feld: `${feld}.begruendung`, fehler: `${v.titel}: Begründung fehlt.` };
      if (v.stufe && p.ergebnis !== "nicht_geprueft" && p.ergebnis !== "fehlt" && !(FUELLSTUFEN as readonly unknown[]).includes(p.stufe)) {
        return { feld: `${feld}.stufe`, fehler: `${v.titel}: Füllstand fehlt.` };
      }
      if (p.ergebnis === "mangel" && p.maengel.length === 0) return { feld, fehler: `${v.titel}: Mangel fehlt.` };
      if (p.ergebnis !== "mangel" && p.maengel.length > 0) return { feld, fehler: `${v.titel}: Ein Mangel gehört nur zu „Mangel“.` };
    }
  }
  for (const m of alle) {
    const f = pruefeMangel(m);
    if (f) return f;
  }
  return null;
}
