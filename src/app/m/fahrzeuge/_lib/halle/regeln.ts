/**
 * DER HALLENPLAN (IDA-492): Teile, Maße, „passt das Fahrzeug auf den Platz?“ und die Prüfung der Eingabe. Ohne
 * Direktive und ohne Datenbank: Editor, Server Action und Hallentafel lesen dieselben Regeln (Falle 6).
 *
 * Alle Maße in Zentimetern, der Ursprung liegt oben links. `breite` läuft nach rechts, `laenge` nach unten. Es gibt
 * nur Rechtecke, gedreht wird um 90 Grad (Breite und Länge tauschen).
 */
import { z } from "zod";
import type { TechnikDTO } from "../akte/typen";
import type { EinsatzStand, OffeneMeldung } from "../technik/typen";

export const TEIL_ARTEN = ["halle", "raum", "tor", "platz"] as const;
export type TeilArt = (typeof TEIL_ARTEN)[number];
export const TEIL_WORT: Record<TeilArt, string> = { halle: "Hallenteil", raum: "Raum", tor: "Tor", platz: "Stellplatz" };

export interface PlanTeil {
  id: string;
  art: TeilArt;
  name: string;
  x: number;
  y: number;
  breite: number;
  laenge: number;
  /** Lichte Höhe, nur am Stellplatz; `null` = nicht erfasst, dann vergleicht `passt` die Höhe nicht. */
  hoehe: number | null;
  /** `stammfahrzeug.id`, nur am Stellplatz. */
  fahrzeugId: string | null;
}

export interface Flaeche {
  breite: number;
  laenge: number;
}

export interface Hallenplan extends Flaeche {
  standort: string;
  /** Zählt mit jedem Speichern hoch; 0 = noch kein Grundriss. */
  stand: number;
  teile: PlanTeil[];
}

export type Masse = Pick<TechnikDTO, "laengeCm" | "breiteCm" | "hoeheCm">;

/** Was der Plan von einem Fahrzeug zeigt; nur serialisierbare Werte. */
export interface HallenFahrzeug {
  id: string;
  titel: string;
  aktiv: boolean;
  masse: Masse;
  einsatz: EinsatzStand;
  meldungen: OffeneMeldung[];
}

/** Raster beim Ziehen und mit den Pfeiltasten: ein halber Meter. */
export const RASTER = 50;
export const TEIL_MIN = 20;
export const FLAECHE_MIN = 500;
/** Höchstens zwei Stellen vor dem Komma (`meterAlsCm`). */
export const FLAECHE_MAX = 9900;
export const TEILE_MAX = 120;
export const NAME_MAX = 40;
export const HOEHE_MAX = 1500;
export const NEUE_FLAECHE: Flaeche = { breite: 2700, laenge: 1800 };

const START: Record<TeilArt, Flaeche> = {
  halle: { breite: 1000, laenge: 800 }, raum: { breite: 500, laenge: 400 }, tor: { breite: 400, laenge: 50 }, platz: { breite: 400, laenge: 700 },
};

const zwischen = (wert: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(wert)));
export const aufRaster = (cm: number): number => Math.round(cm / RASTER) * RASTER;

/** Hält ein Teil in seiner Größe und ganz auf der Fläche. */
export function klemme(t: PlanTeil, f: Flaeche): PlanTeil {
  const breite = zwischen(t.breite, TEIL_MIN, f.breite);
  const laenge = zwischen(t.laenge, TEIL_MIN, f.laenge);
  return { ...t, breite, laenge, x: zwischen(t.x, 0, f.breite - breite), y: zwischen(t.y, 0, f.laenge - laenge) };
}

export const drehe = (t: PlanTeil, f: Flaeche): PlanTeil => klemme({ ...t, breite: t.laenge, laenge: t.breite }, f);

/** Die kleinste Fläche, auf der alle Teile noch ganz liegen. */
export const mindestFlaeche = (teile: readonly PlanTeil[]): Flaeche => ({
  breite: Math.max(FLAECHE_MIN, ...teile.map((t) => t.x + t.breite)), laenge: Math.max(FLAECHE_MIN, ...teile.map((t) => t.y + t.laenge)),
});

/** Ein neues Teil in der Mitte der Fläche; der Name zählt weiter („Platz 6“), ohne einen vergebenen zu treffen. */
export function neuesTeil(id: string, art: TeilArt, teile: readonly PlanTeil[], f: Flaeche): PlanTeil {
  const wort = art === "platz" ? "Platz" : art === "halle" ? "Halle" : TEIL_WORT[art];
  const vergeben = new Set(teile.map((t) => t.name));
  let n = teile.filter((t) => t.art === art).length + 1;
  while (vergeben.has(`${wort} ${n}`)) n++;
  const { breite, laenge } = START[art];
  return klemme({
    id, art, name: `${wort} ${n}`, breite, laenge, x: aufRaster((f.breite - breite) / 2), y: aufRaster((f.laenge - laenge) / 2),
    hoehe: null, fahrzeugId: null,
  }, f);
}

/** Zeichenfolge: Hallenteile unten, dann Räume, Tore und Stellplätze. */
export const inZeichenfolge = (teile: readonly PlanTeil[]): PlanTeil[] =>
  teile.map((t, i) => ({ t, i })).sort((a, b) => TEIL_ARTEN.indexOf(a.t.art) - TEIL_ARTEN.indexOf(b.t.art) || a.i - b.i).map((x) => x.t);

/* ---------- Passt das Fahrzeug? ---------- */

export interface Passung {
  /** „0,4 m zu lang“, „0,1 m zu breit“. */
  zuGross: string[];
  /** Ein Maß, das zum Vergleich nötig ist, fehlt in der Fahrzeugakte. */
  fehlt: boolean;
}

/** 42 → „0,5 m“: aufgerundet, damit aus einem knappen Überstand nie „0,0 m“ wird. */
const ueberstand = (cm: number): string => `${(Math.ceil(cm / 10) / 10).toFixed(1).replace(".", ",")} m`;

/** Das Fahrzeug steht längs zur langen Seite des Platzes, egal wie er gedreht ist. */
export function passt(platz: Pick<PlanTeil, "breite" | "laenge" | "hoehe">, m: Masse): Passung {
  const vergleiche: [number | null, number | null, string][] = [
    [m.laengeCm, Math.max(platz.breite, platz.laenge), "zu lang"],
    [m.breiteCm, Math.min(platz.breite, platz.laenge), "zu breit"],
    [m.hoeheCm, platz.hoehe, "zu hoch"],
  ];
  return {
    zuGross: vergleiche.flatMap(([ist, platzMass, wort]) => (ist !== null && platzMass !== null && ist > platzMass ? [`${ueberstand(ist - platzMass)} ${wort}`] : [])),
    fehlt: vergleiche.some(([ist, platzMass]) => ist === null && platzMass !== null),
  };
}

export interface Auswahlgruppe {
  titel: "Passt" | "Passt nicht" | "Maße fehlen";
  fahrzeuge: { id: string; text: string }[];
}

/** Die Fahrzeugauswahl an einem Platz: was nicht passt, steht gesondert und mit Grund. Leere Gruppen entfallen. */
export function auswahlgruppen(platz: Pick<PlanTeil, "breite" | "laenge" | "hoehe">, fahrzeuge: readonly HallenFahrzeug[]): Auswahlgruppe[] {
  const gruppen: Auswahlgruppe[] = [{ titel: "Passt", fahrzeuge: [] }, { titel: "Passt nicht", fahrzeuge: [] }, { titel: "Maße fehlen", fahrzeuge: [] }];
  for (const f of fahrzeuge) {
    const p = passt(platz, f.masse);
    const ziel = p.zuGross.length > 0 ? 1 : p.fehlt ? 2 : 0;
    gruppen[ziel].fahrzeuge.push({ id: f.id, text: [f.titel, ...p.zuGross].join(" · ") });
  }
  return gruppen.filter((g) => g.fahrzeuge.length > 0);
}

/** Setzt das Fahrzeug auf den Platz und nimmt es von einem anderen herunter: es steht höchstens einmal im Plan. */
export function stelleAb(teile: readonly PlanTeil[], platzId: string, fahrzeugId: string | null): PlanTeil[] {
  return teile.map((t) => (t.id === platzId ? { ...t, fahrzeugId } : fahrzeugId !== null && t.fahrzeugId === fahrzeugId ? { ...t, fahrzeugId: null } : t));
}

/* ---------- Eingabe ---------- */

const MASS = "Gib das Maß in Metern an, zum Beispiel 5,30.";
const cm = (min: number, max: number) => z.number({ error: MASS }).int(MASS).min(min, MASS).max(max, MASS);

const teilEingabe = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  art: z.enum(TEIL_ARTEN),
  name: z.string().trim().max(NAME_MAX, `Kürz den Namen auf höchstens ${NAME_MAX} Zeichen.`),
  x: cm(0, FLAECHE_MAX), y: cm(0, FLAECHE_MAX), breite: cm(TEIL_MIN, FLAECHE_MAX), laenge: cm(TEIL_MIN, FLAECHE_MAX),
  hoehe: cm(TEIL_MIN, HOEHE_MAX).nullable(),
  fahrzeugId: z.string().min(1).max(64).nullable(),
});

export const planEingabe = z.object({
  /** Der Stand, auf dem bearbeitet wurde (`Hallenplan.stand`). */
  stand: z.number().int().min(0),
  breite: cm(FLAECHE_MIN, FLAECHE_MAX), laenge: cm(FLAECHE_MIN, FLAECHE_MAX),
  teile: z.array(teilEingabe).max(TEILE_MAX, `Ein Grundriss hat höchstens ${TEILE_MAX} Teile.`),
}).superRefine((p, ctx) => {
  const doppelt = (werte: string[]) => new Set(werte).size !== werte.length;
  if (doppelt(p.teile.map((t) => t.id))) ctx.addIssue({ code: "custom", path: ["teile"], message: "Ein Teil steht doppelt im Grundriss." });
  if (doppelt(p.teile.flatMap((t) => t.fahrzeugId ?? []))) ctx.addIssue({ code: "custom", path: ["teile"], message: "Ein Fahrzeug steht auf zwei Stellplätzen." });
  if (p.teile.some((t) => t.x + t.breite > p.breite || t.y + t.laenge > p.laenge)) ctx.addIssue({ code: "custom", path: ["teile"], message: "Ein Teil liegt außerhalb der Fläche." });
}).transform((p) => ({
  // Höhe und Fahrzeug gibt es nur am Stellplatz.
  ...p, teile: p.teile.map((t): PlanTeil => (t.art === "platz" ? t : { ...t, hoehe: null, fahrzeugId: null })),
}));
export type PlanEingabe = z.output<typeof planEingabe>;
