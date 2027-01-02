/**
 * DER HALLENPLAN (IDA-492): Teile, Maße, „passt das Fahrzeug auf den Platz?“ und die Prüfung der Eingabe. Ohne
 * Direktive und ohne Datenbank: Editor, Server Action und Hallentafel lesen dieselben Regeln (Falle 6).
 *
 * Alle Maße in Zentimetern, der Ursprung liegt oben links. `breite` läuft nach rechts, `laenge` nach unten. Es gibt
 * nur Rechtecke, gedreht wird um 90 Grad (Breite und Länge tauschen). Das Zeichnen selbst steht in `zeichnen.ts`.
 */
import { z } from "zod";
import type { TechnikDTO } from "../akte/typen";
import type { EinsatzStand, OffeneMeldung } from "../technik/typen";

/** In Zeichenfolge, von unten nach oben. */
export const TEIL_ARTEN = ["halle", "raum", "saeule", "einrichtung", "platz", "fenster", "tor", "tuer"] as const;
export type TeilArt = (typeof TEIL_ARTEN)[number];
export const TEIL_WORT: Record<TeilArt, string> = {
  halle: "Halle", raum: "Raum", saeule: "Säule", einrichtung: "Einrichtung", platz: "Stellplatz", fenster: "Fenster", tor: "Tor", tuer: "Tür",
};

export const SCHRIFTEN = ["quer", "hoch"] as const;
export type Schrift = (typeof SCHRIFTEN)[number];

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
  /** Nur an der Tür, 0 bis 3: Anschlag und Aufschlag gegenüber dem Üblichen (`tuerStellung` in `zeichnen.ts`). */
  drehung?: number;
  /** Nur am Stellplatz: wie die Schrift läuft. Fehlt es, kippt sie von selbst, sobald der Platz schmal ist (`halle.module.css`). */
  schrift?: Schrift;
}

export interface Flaeche {
  breite: number;
  laenge: number;
}

export interface Hallenplan extends Flaeche {
  id: string;
  standort: string;
  /** Name der Halle, je Standort einmal („Halle 1“). */
  name: string;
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

/** Raster beim Zeichnen und Schritt der Pfeiltasten (mit Umschalt ein Meter). */
export const RASTER = 10;
export const TEIL_MIN = 20;
/** Höchstens zwei Stellen vor dem Komma (`meterAlsCm`). */
export const TEIL_MAX = 9900;
/** So weit reichen alle Teile zusammen höchstens. */
export const FLAECHE_MAX = 20000;
export const TEILE_MAX = 200;
export const NAME_MAX = 40;
export const HOEHE_MAX = 1500;
/** Luft um die Teile, damit Außenwände und Auswahlring sichtbar bleiben. */
export const PLAN_RAND = 60;

export const aufRaster = (cm: number): number => Math.round(cm / RASTER) * RASTER;
/** Tor, Tür und Fenster: sie sitzen auf einer Wand. */
export const istOeffnung = (art: TeilArt): boolean => art === "tor" || art === "tuer" || art === "fenster";

/** Was die Teile zusammen einnehmen, mit Luft darum. Eine Tür, die nach draußen aufschlägt, braucht dort Platz. */
export function grenzen(teile: readonly PlanTeil[]): Flaeche & { x: number; y: number } {
  const kaesten = teile.map((t) => {
    const [quer, hoch] = !((t.drehung ?? 0) & 2) ? [0, 0] : t.breite >= t.laenge ? [0, t.breite] : [t.laenge, 0];
    return { x1: t.x - quer, y1: t.y - hoch, x2: t.x + t.breite + quer, y2: t.y + t.laenge + hoch };
  });
  const [x, y] = [Math.min(...kaesten.map((k) => k.x1)) - PLAN_RAND, Math.min(...kaesten.map((k) => k.y1)) - PLAN_RAND];
  return { x, y, breite: Math.max(...kaesten.map((k) => k.x2)) + PLAN_RAND - x, laenge: Math.max(...kaesten.map((k) => k.y2)) + PLAN_RAND - y };
}

/** Die Fläche folgt den Teilen: alles rückt an den Ursprung, mit etwas Luft darum. Niemand stellt sie ein. */
export function schneideZu(teile: readonly PlanTeil[]): Flaeche & { teile: PlanTeil[] } {
  if (teile.length === 0) return { breite: 0, laenge: 0, teile: [] };
  const { x, y, breite, laenge } = grenzen(teile);
  return { breite, laenge, teile: teile.map((t) => ({ ...t, x: t.x - x, y: t.y - y })) };
}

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

/** Ein Stellplatz für die Auswahl in der Fahrzeugakte. */
export interface StellplatzWahl {
  planId: string;
  halle: string;
  platzId: string;
  name: string;
  /** „RTW 11-83-1“, wenn dort ein anderes Fahrzeug steht. */
  belegt: string | null;
  hier: boolean;
  zuGross: string[];
}

/** Eine Halle heißt nach ihrem Standort; erst ab der zweiten steht ihr eigener Name dabei. */
export const hallenTitel = (p: Pick<Hallenplan, "standort" | "name">, anzahlAmStandort: number): string =>
  anzahlAmStandort > 1 ? `${p.standort} · ${p.name}` : `Halle ${p.standort}`;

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
  x: cm(-FLAECHE_MAX, FLAECHE_MAX), y: cm(-FLAECHE_MAX, FLAECHE_MAX), breite: cm(TEIL_MIN, TEIL_MAX), laenge: cm(TEIL_MIN, TEIL_MAX),
  hoehe: cm(TEIL_MIN, HOEHE_MAX).nullable(),
  fahrzeugId: z.string().min(1).max(64).nullable(),
  drehung: z.number().int().min(0).max(3).optional(),
  schrift: z.enum(SCHRIFTEN).optional(),
});

const teileEingabe = z.array(teilEingabe).max(TEILE_MAX, `Ein Grundriss hat höchstens ${TEILE_MAX} Teile.`).superRefine((teile, ctx) => {
  const doppelt = (werte: string[]) => new Set(werte).size !== werte.length;
  if (doppelt(teile.map((t) => t.id))) ctx.addIssue({ code: "custom", message: "Ein Teil steht doppelt im Grundriss." });
  if (doppelt(teile.flatMap((t) => t.fahrzeugId ?? []))) ctx.addIssue({ code: "custom", message: "Ein Fahrzeug steht auf zwei Stellplätzen." });
  const f = schneideZu(teile);
  if (Math.max(f.breite, f.laenge) > FLAECHE_MAX) ctx.addIssue({ code: "custom", message: "Der Grundriss ist zu groß. Rück die Teile näher zusammen." });
  // Höhe, Fahrzeug und Schriftlauf gibt es nur am Stellplatz, die Drehung nur an der Tür.
}).transform((teile) => teile.map(({ drehung, schrift, ...t }): PlanTeil =>
  (t.art === "platz" ? { ...t, ...(schrift ? { schrift } : {}) } : { ...t, hoehe: null, fahrzeugId: null, ...(t.art === "tuer" && drehung ? { drehung } : {}) })));

/** Die Spalte `teile`; `null` = von Hand geändert und unlesbar. */
export const leseTeile = (roh: unknown): PlanTeil[] | null => teileEingabe.safeParse(roh).data ?? null;

export const planEingabe = z.object({
  standort: z.string().min(1).max(200),
  name: z.string().trim().min(1, "Gib der Halle einen Namen.").max(NAME_MAX, `Kürz den Namen auf höchstens ${NAME_MAX} Zeichen.`),
  /** Der Stand, auf dem bearbeitet wurde (`Hallenplan.stand`). */
  stand: z.number().int().min(0),
  teile: teileEingabe,
});
export type PlanEingabe = z.output<typeof planEingabe>;

/** Was ein Bildschirm zeigt (`hallenlink.anzeige`): die Termine oder ein Grundriss nach seiner Kennung. */
export const TERMINE = "termine";
export const anzeigeSchema = z.array(z.string().min(1).max(64)).min(1).max(20).refine((x) => new Set(x).size === x.length);

/** Wohin ein Fahrzeug kommt; `null` = von seinem Stellplatz herunter. */
export const stellplatzEingabe = z.object({ planId: z.string().min(1).max(64), platzId: z.string().min(1).max(64) }).nullable();
export type StellplatzZiel = z.output<typeof stellplatzEingabe>;
