/**
 * IDA-449 — DER FRÜHERE SCHRITT „FAHRZEUG" IM CHECK (WOLKE: Wasser, Öl, Licht, Kraftstoff, Elektrik
 * und Erste Hilfe, dazu Reifen und der Kilometerstand). Seit IDA-490 prüft die Fahrzeugverwaltung das
 * Fahrzeug selbst (Technischer Check); hier bleibt nur, was gespeicherte Checks lesbar hält, und die
 * Erkennung des Erste-Hilfe-Kastens. Kein `"use client"`, kein Datenbankzugriff (Falle 6).
 *
 * ⚠️ DIE SCHLÜSSEL STEHEN IN PRODUKTIONSDATEN (`checks.ergebnis.fahrzeug`) und sind nicht umbenennbar.
 */

export type FahrzeugArt = "fahrzeug" | "anhaenger";

export const PUNKTE = ["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen", "kupplung"] as const;
export type Punkt = (typeof PUNKTE)[number];

export const ANTWORTEN = ["ok", "nachgefuellt", "mangel"] as const;
export type Antwort = (typeof ANTWORTEN)[number];

/** Die Tankanzeige. `viertel` heißt „¼ oder weniger"; `getankt` steht noch in alten Checks. */
export const STUFEN = ["voll", "dreiviertel", "halb", "viertel", "getankt"] as const;
export type Stufe = (typeof STUFEN)[number];

type PunktInfo = {
  titel: string;
  /** Das Wort für „nachgefüllt" an diesem Punkt. */
  nachgefuellt?: string;
};

const INFO: Record<Punkt, PunktInfo> = {
  wasser: { titel: "Wasser", nachgefuellt: "nachgefüllt" },
  oel: { titel: "Öl", nachgefuellt: "nachgefüllt" },
  licht: { titel: "Licht" },
  kraftstoff: { titel: "Kraftstoff" },
  elektrik: { titel: "Elektrik" },
  erstehilfe: { titel: "Erste Hilfe", nachgefuellt: "ergänzt" },
  reifen: { titel: "Reifen", nachgefuellt: "Luft aufgefüllt" },
  kupplung: { titel: "Kupplung" },
};

/** Tolerant für einen Schlüssel, den es nicht mehr gibt: er erscheint, wie er gespeichert ist. */
export function punktTitel(p: string): string {
  return (INFO as Record<string, PunktInfo | undefined>)[p]?.titel ?? p;
}

/**
 * IDA-449 — IST DAS EIN ERSTE-HILFE-KASTEN? Ein Gerät dieses Namens wird bei jedem Check eines
 * Fahrzeugs geprüft, mit seinem Ablaufmonat (IDA-461; seit IDA-490 im Schritt „Geräte"). Erkannt am Namen, weil die Geräteverwaltung keine Markierung
 * dafür hat; der Name ist auch das, was die Helferin am Fahrzeug liest.
 */
export function istErsteHilfeKasten(name: string): boolean {
  return /erste[\s-]*hilfe|verband(s)?kasten/i.test(name);
}

const STUFE_TEXT: Record<Stufe, string> = {
  voll: "voll", dreiviertel: "¾", halb: "½", viertel: "¼ oder weniger", getankt: "getankt",
};
export const stufeText = (s: Stufe): string => STUFE_TEXT[s];

/** Was im Ergebnis eines Checks steht (`checks.ergebnis.fahrzeug`). */
export type FahrzeugPunktRoh = { punkt: string; antwort: Antwort; stufe?: Stufe; bemerkung?: string };
/**
 * `kmAkte`: wie der Kilometerstand in der Fahrzeugakte ankam. `ohneVerknuepfung`: die Einheit ist mit
 * keinem Fahrzeug der Fahrzeugverwaltung verknüpft. `fehler`: die Fahrzeugverwaltung war nicht erreichbar.
 */
export type KmAkte = "uebernommen" | "niedriger" | "ohneVerknuepfung" | "fehler";
export type FahrzeugRoh = {
  art: FahrzeugArt;
  punkte: FahrzeugPunktRoh[];
  km?: number;
  kmAkte?: KmAkte;
};

/** „84.210 km" — Tausenderpunkt wie auf dem Tacho. */
export function kmText(km: number): string {
  return `${new Intl.NumberFormat("de-DE").format(km)} km`;
}

/**
 * Die Zeile auf der Check-Detailseite der Verwaltung: „in Ordnung", „Luft aufgefüllt", „Tank ½",
 * „Mangel: Blinker hinten links". Tolerant wie `punktTitel`: ein gespeicherter Wert, den es nicht mehr
 * gibt, steht so da, wie er gespeichert ist.
 */
export function punktErgebnisText(p: FahrzeugPunktRoh): string {
  const stufe = p.stufe && p.stufe in STUFE_TEXT ? STUFE_TEXT[p.stufe] : undefined;
  const info = (INFO as Record<string, PunktInfo | undefined>)[p.punkt];
  const kern = p.punkt === "kraftstoff" && stufe
    ? (p.stufe === "getankt" ? "getankt" : `Tank ${stufe}`)
    : p.antwort === "ok" ? "in Ordnung"
      : p.antwort === "nachgefuellt" ? (info?.nachgefuellt ?? "nachgefüllt")
        : p.antwort === "mangel" ? "Mangel"
          : String(p.antwort ?? "nicht erfasst");
  const mangelZusatz = p.antwort === "mangel" && p.punkt === "kraftstoff" ? " (Mangel)" : "";
  return `${kern}${mangelZusatz}${p.bemerkung ? `: ${p.bemerkung}` : ""}`;
}

/** Wohin der Kilometerstand ging — für die Detailseite. `undefined`: nicht erfasst (Anhänger). */
export function kmAkteText(km: number | undefined, akte: KmAkte | undefined): string | null {
  if (km === undefined) return null;
  const zahl = kmText(km);
  switch (akte) {
    case "uebernommen": return `${zahl}, in die Fahrzeugakte übernommen`;
    case "niedriger": return `${zahl}, niedriger als in der Fahrzeugakte, dort nicht übernommen`;
    case "ohneVerknuepfung": return `${zahl}, die Einheit ist mit keinem Fahrzeug der Fahrzeugverwaltung verknüpft`;
    case "fehler": return `${zahl}, die Fahrzeugverwaltung war nicht erreichbar, nicht übernommen`;
    default: return zahl;
  }
}
