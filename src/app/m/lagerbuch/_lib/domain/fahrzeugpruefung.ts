/**
 * IDA-449 — DER SCHRITT „FAHRZEUG" IM CHECK (WOLKE: Wasser, Öl, Licht, Kraftstoff, Elektrik und
 * Erste Hilfe, dazu Reifen und der Kilometerstand). Kein `"use client"`, kein Datenbankzugriff: die
 * Insel zeigt mit derselben Liste, mit der der Abschluss prüft und das Ergebnis liest (Falle 6).
 *
 * ⚠️ EINE FESTE LISTE FÜR ALLE (Entscheidung 05.12.2026), beim Anhänger kürzer. Nicht pflegbar: wer
 * einen Punkt ergänzt, ergänzt ihn hier, und ein alter Check liest sich weiter, weil das Ergebnis den
 * Schlüssel speichert und `punktTitel` einen unbekannten tolerant zeigt.
 *
 * ⚠️ DIE SCHLÜSSEL STEHEN IN PRODUKTIONSDATEN (`checks.ergebnis.fahrzeug`) und sind nicht umbenennbar.
 */

export type FahrzeugArt = "fahrzeug" | "anhaenger";

export const PUNKTE = ["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen", "kupplung"] as const;
export type Punkt = (typeof PUNKTE)[number];

export const ANTWORTEN = ["ok", "nachgefuellt", "mangel"] as const;
export type Antwort = (typeof ANTWORTEN)[number];

/**
 * Die Tankanzeige. `viertel` heißt „¼ oder weniger".
 *
 * ⚠️ `getankt` WIRD NICHT MEHR ANGEBOTEN (IDA-460: beim Rundgang wird nicht getankt), bleibt aber
 * lesbar: der Schlüssel steht in gespeicherten Checks, und ein Entwurf von vorher (IDA-358) kann ihn
 * noch senden. Was der Schritt zur Wahl stellt, ist `STUFEN_WAHL`.
 */
export const STUFEN = ["voll", "dreiviertel", "halb", "viertel", "getankt"] as const;
export type Stufe = (typeof STUFEN)[number];
/** Die Stufen, die der Schritt „Fahrzeug" anbietet — was die Tankanzeige zeigen kann. */
export const STUFEN_WAHL = ["voll", "dreiviertel", "halb", "viertel"] as const satisfies readonly Stufe[];

export type PunktInfo = {
  titel: string;
  /** Was man ansieht — der Satz unter dem Titel. */
  was: string;
  /** Das Wort für „nachgefüllt" an diesem Punkt; ohne Wort gibt es die Antwort hier nicht. */
  nachgefuellt?: string;
};

const INFO: Record<Punkt, PunktInfo> = {
  wasser: { titel: "Wasser", was: "Kühlwasser und Scheibenwaschwasser", nachgefuellt: "nachgefüllt" },
  oel: { titel: "Öl", was: "Motoröl am Messstab", nachgefuellt: "nachgefüllt" },
  licht: { titel: "Licht", was: "Fahrlicht, Blinker, Bremslicht, Blaulicht und Martinshorn" },
  kraftstoff: { titel: "Kraftstoff", was: "Was zeigt die Tankanzeige?" },
  elektrik: { titel: "Elektrik", was: "Springt an, keine Warnleuchte im Armaturenbrett" },
  erstehilfe: {
    titel: "Erste Hilfe", was: "Erste-Hilfe-Kasten, Warndreieck und Warnwesten", nachgefuellt: "ergänzt",
  },
  reifen: { titel: "Reifen", was: "Profil, keine Schäden, sichtbar genug Luft", nachgefuellt: "Luft aufgefüllt" },
  kupplung: { titel: "Kupplung", was: "Kupplung eingerastet, Abreißseil und Stecker dran" },
};

/** Licht für den Anhänger: kein Blaulicht, dafür der Stecker. */
const ANHAENGER_LICHT = "Stecker, Rücklicht, Blinker und Bremslicht";

/** Die Punkte in Bildschirmreihenfolge. Ein Anhänger hat Licht, Kupplung und Reifen. */
export function punkteFuer(art: FahrzeugArt): Punkt[] {
  return art === "anhaenger"
    ? ["licht", "kupplung", "reifen"]
    : ["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen"];
}

export function punktInfo(p: Punkt, art: FahrzeugArt): PunktInfo {
  return p === "licht" && art === "anhaenger" ? { ...INFO.licht, was: ANHAENGER_LICHT } : INFO[p];
}

/**
 * Der Satz am Punkt „Erste Hilfe", wenn der Kasten als Gerät angelegt ist: dann steht das Gerät in
 * diesem Schritt mit seinen eigenen Knöpfen, und der Punkt fragt nur noch den Rest.
 */
export const ERSTE_HILFE_OHNE_KASTEN = "Warndreieck und Warnwesten";

/** Tolerant für einen Schlüssel, den es nicht mehr gibt: er erscheint, wie er gespeichert ist. */
export function punktTitel(p: string): string {
  return (INFO as Record<string, PunktInfo | undefined>)[p]?.titel ?? p;
}

/** Ein Kilometerstand mit Luft nach oben; mehr hat kein Fahrzeug der Bereitschaft. */
export const KM_MAX = 2_000_000;

/**
 * IDA-449 — IST DAS EIN ERSTE-HILFE-KASTEN? Ein Gerät dieses Namens steht im Schritt „Fahrzeug"
 * statt im Schritt „Geräte" (Entscheidung 07.12.2026: „als Punkt in der Liste oder es wandert in den
 * Schritt, je nachdem, was zutrifft"). Erkannt am Namen, weil die Geräteverwaltung keine Markierung
 * dafür hat; der Name ist auch das, was die Helferin am Fahrzeug liest.
 */
export function istErsteHilfeKasten(name: string): boolean {
  return /erste[\s-]*hilfe|verband(s)?kasten/i.test(name);
}

const STUFE_TEXT: Record<Stufe, string> = {
  voll: "voll", dreiviertel: "¾", halb: "½", viertel: "¼ oder weniger", getankt: "getankt",
};
export const stufeText = (s: Stufe): string => STUFE_TEXT[s];

/** Was eine Tankstufe als Antwort bedeutet: ¼ oder weniger ist ein Mangel, getankt nachgefüllt. */
export function antwortAusStufe(s: Stufe): Antwort {
  return s === "viertel" ? "mangel" : s === "getankt" ? "nachgefuellt" : "ok";
}

/** Gelb, aber kein Mangel: halb voll. */
export const stufeGelb = (s: Stufe | undefined): boolean => s === "halb";

/** Die Antwort zu einem Punkt, wie sie auf dem Gerät liegt und gesendet wird. */
export type PunktAntwort = { antwort?: Antwort; stufe?: Stufe; bemerkung?: string };

/** Beantwortet: eine Antwort — beim Kraftstoff eine Stufe. */
export function punktBeantwortet(p: Punkt, a: PunktAntwort | undefined): boolean {
  if (!a) return false;
  return p === "kraftstoff" ? a.stufe !== undefined : a.antwort !== undefined;
}

/** Die wirksame Antwort; beim Kraftstoff aus der Stufe. */
export function wirksameAntwort(p: Punkt, a: PunktAntwort | undefined): Antwort | undefined {
  if (!a) return undefined;
  return p === "kraftstoff" ? (a.stufe ? antwortAusStufe(a.stufe) : undefined) : a.antwort;
}

/**
 * Was an einer gesendeten Prüfung nicht stimmt — `null`, wenn sie vollständig ist. Die Oberfläche
 * lässt so etwas nicht abschließen; hier steht die Regel für jeden anderen Weg, einmal für die Action
 * (Rückgabewert) und den Schreibpfad (Wurf).
 */
export function fahrzeugEingabeFehler(
  art: FahrzeugArt,
  eingabe: { punkte: ({ punkt: string } & PunktAntwort)[]; km?: number | null },
): string | null {
  const liste = punkteFuer(art);
  const gesehen = new Set<string>();
  for (const e of eingabe.punkte) {
    const p = liste.find((x) => x === e.punkt);
    if (!p) return "Prüfpunkt gehört nicht zu diesem Fahrzeug";
    if (gesehen.has(p)) return "Prüfpunkt wurde doppelt beantwortet";
    gesehen.add(p);
    if (!punktBeantwortet(p, e)) return "Ein Prüfpunkt ist nicht beantwortet";
    if (p !== "kraftstoff" && e.antwort === "nachgefuellt" && !punktInfo(p, art).nachgefuellt) {
      return "Dieser Prüfpunkt kennt kein Nachfüllen";
    }
  }
  if (liste.some((p) => !gesehen.has(p))) return "Ein Prüfpunkt ist nicht beantwortet";
  // Ein Fahrzeug liest seinen Tacho ab; ein Anhänger hat keinen.
  if (art === "fahrzeug" && (eingabe.km === undefined || eingabe.km === null)) return "Der Kilometerstand fehlt";
  return null;
}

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

/** Der Mängel-Satz zu einem Punkt, wie er in der Meldung steht: „Fahrzeug-Check, Öl: tropft". */
export function mangelSatz(titel: string, detail: string | undefined): string {
  return `Fahrzeug-Check, ${titel}${detail ? `: ${detail}` : ""}`;
}

/** Die Kurzfassung für den Fertig-Schirm: „Öl nachgefüllt", „getankt", „Reifen Luft aufgefüllt". */
export function nachgefuelltText(p: FahrzeugPunktRoh): string {
  if (p.punkt === "kraftstoff") return "getankt";
  const info = (INFO as Record<string, PunktInfo | undefined>)[p.punkt];
  return `${punktTitel(p.punkt)} ${info?.nachgefuellt ?? "nachgefüllt"}`;
}

/**
 * Der Stand des Schritts auf dem Gerät (im Entwurf, IDA-358). `kmBestaetigt`: die Zahl unter dem Stand
 * der Akte, zu der die Helferin „Stimmt so" gesagt hat — eine andere Zahl fragt neu.
 */
export type FahrzeugStand = {
  punkte: Partial<Record<Punkt, PunktAntwort>>;
  km?: number;
  kmBestaetigt?: number;
};

export const LEERER_FAHRZEUGSTAND: FahrzeugStand = { punkte: {} };

/** Liegt der Kilometerstand unter dem der Akte und ist noch nicht bestätigt? */
export function kmFragtNach(stand: FahrzeugStand, kmAkte: number | null): boolean {
  return stand.km !== undefined && kmAkte !== null && stand.km < kmAkte && stand.kmBestaetigt !== stand.km;
}

/** Wie viel im Schritt noch offen ist: unbeantwortete Punkte, der fehlende oder unbestätigte Kilometerstand. */
export function fahrzeugOffen(art: FahrzeugArt, stand: FahrzeugStand, kmAkte: number | null): number {
  const punkte = punkteFuer(art).filter((p) => !punktBeantwortet(p, stand.punkte[p])).length;
  if (art === "anhaenger") return punkte;
  return punkte + (stand.km === undefined || kmFragtNach(stand, kmAkte) ? 1 : 0);
}

/** Die Nutzlast des Schritts für den Abschluss. Gesendet wird nur, was zum Punkt gehört. */
export function fahrzeugNutzlast(art: FahrzeugArt, stand: FahrzeugStand): {
  punkte: ({ punkt: Punkt } & PunktAntwort)[]; km: number | null;
} {
  return {
    punkte: punkteFuer(art).flatMap((p) => {
      const a = stand.punkte[p];
      if (!a || !punktBeantwortet(p, a)) return [];
      const bemerkung = a.bemerkung?.trim();
      return [{
        punkt: p,
        ...(p === "kraftstoff" ? { stufe: a.stufe } : { antwort: a.antwort }),
        ...(bemerkung && wirksameAntwort(p, a) === "mangel" ? { bemerkung } : {}),
      }];
    }),
    km: art === "fahrzeug" ? stand.km ?? null : null,
  };
}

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
