/**
 * Reine Bausteine des Umfrage-Baukastens: was eine Art heißt und wie sie aussieht, und die Umformungen der
 * Fragenliste (anfügen, Art wechseln, verschieben, duplizieren, entfernen, Optionen). Kein `"use client"`
 * (Falle 6), keine Serverabhängigkeit — der Baukasten (Client) und die Tests lesen dasselbe.
 *
 * Alle Funktionen geben neue Objekte zurück und lassen die Eingabe stehen (React-Zustand). Die IDs kommen
 * über `neueId`, damit Tests sie festlegen können.
 */
import type { Icons8Name } from "@/core/ikonen/Icons8Ikone";
import { randomId } from "@/core/zufallsId";
import type { Frage, FrageArt } from "./fragen";

export type ArtInfo = { titel: string; satz: string; ikone: Icons8Name };

/** Titel, ein Satz und das Zeichen je Art — für die Kacheln der Artwahl und den Kopf jeder Karte. */
export const ART_INFO: Record<FrageArt, ArtInfo> = {
  einfach: { titel: "Einfachauswahl", satz: "Eine Antwort aus mehreren Optionen.", ikone: "radio-button" },
  mehrfach: { titel: "Mehrfachauswahl", satz: "Mehrere Optionen ankreuzen, auf Wunsch mit Grenzen.", ikone: "checked-checkbox" },
  liste: { titel: "Auswahlliste", satz: "Eine Antwort aus einer aufklappbaren Liste, gut bei vielen Optionen.", ikone: "dropdown" },
  janein: { titel: "Ja/Nein", satz: "Eine schnelle Entscheidung.", ikone: "ok" },
  skala: { titel: "Skala", satz: "Von 1 bis 5 oder 1 bis 10, mit beschrifteten Enden.", ikone: "sliders" },
  kurztext: { titel: "Kurzer Text", satz: "Eine Zeile, etwa ein Stichwort oder ein Name.", ikone: "text" },
  langtext: { titel: "Langer Text", satz: "Platz für ausführliche Rückmeldungen.", ikone: "text-block" },
  zahl: { titel: "Zahl", satz: "Eine Zahl, auf Wunsch mit kleinstem und größtem Wert.", ikone: "hashtag" },
  datum: { titel: "Datum", satz: "Ein Kalendertag.", ikone: "calendar" },
  abschnitt: { titel: "Zwischenüberschrift", satz: "Gliedert die Umfrage; hier wird nichts beantwortet.", ikone: "heading" },
};

/** Die Arten in der Reihenfolge der Artwahl. */
export const ARTEN_REIHENFOLGE: readonly FrageArt[] = [
  "einfach", "mehrfach", "liste", "janein", "skala", "kurztext", "langtext", "zahl", "datum", "abschnitt",
];

export const MIT_OPTIONEN: ReadonlySet<FrageArt> = new Set(["einfach", "mehrfach", "liste"]);
/** „Sonstiges: ___“ gibt es bei Einfachauswahl und Auswahlliste (`pruefeAntworten`). */
export const MIT_SONSTIGES: ReadonlySet<FrageArt> = new Set(["einfach", "liste"]);
/** `min`/`max` heißen bei der Mehrfachauswahl „Anzahl“, bei der Zahl „Wert“ — beim Wechsel fallen sie weg. */
export const MIT_GRENZEN: ReadonlySet<FrageArt> = new Set(["mehrfach", "zahl"]);

type NeueId = () => string;

export function neueFrage(art: FrageArt, neueId: NeueId = randomId): Frage {
  return artWechseln({ id: neueId(), art: "kurztext", titel: "", pflicht: false }, art, neueId);
}

/** Wechselt die Art: ID, Texte und Pflicht bleiben; was die neue Art nicht kennt, fällt weg, was sie braucht, kommt dazu. */
export function artWechseln(f: Frage, art: FrageArt, neueId: NeueId = randomId): Frage {
  const neu: Frage = { id: f.id, art, titel: f.titel, pflicht: art === "abschnitt" ? false : f.pflicht };
  if (f.hilfe !== undefined) neu.hilfe = f.hilfe;
  if (MIT_OPTIONEN.has(art)) neu.optionen = f.optionen?.length ? f.optionen.map((o) => ({ ...o })) : [{ id: neueId(), text: "" }];
  if (MIT_SONSTIGES.has(art) && f.sonstiges) neu.sonstiges = true;
  if (art === f.art && MIT_GRENZEN.has(art)) {
    if (f.min !== undefined) neu.min = f.min;
    if (f.max !== undefined) neu.max = f.max;
  }
  if (art === "skala") neu.skala = f.skala ? { ...f.skala } : { bis: 5 };
  return neu;
}

/** Tauscht die Frage an `index` mit ihrer Nachbarin (`delta` −1 oder +1); am Rand bleibt die Liste, wie sie ist. */
export function verschiebe<T>(liste: readonly T[], index: number, delta: -1 | 1): T[] {
  const ziel = index + delta;
  if (index < 0 || index >= liste.length || ziel < 0 || ziel >= liste.length) return liste as T[];
  const neu = [...liste];
  [neu[index], neu[ziel]] = [neu[ziel], neu[index]];
  return neu;
}

/** Kopie der Frage an `index` mit neuen IDs (Frage und Optionen), direkt dahinter. */
export function dupliziere(fragen: readonly Frage[], index: number, neueId: NeueId = randomId): Frage[] {
  const f = fragen[index];
  if (!f) return [...fragen];
  const kopie: Frage = {
    ...structuredClone(f),
    id: neueId(),
    ...(f.optionen ? { optionen: f.optionen.map((o) => ({ id: neueId(), text: o.text })) } : {}),
  };
  return [...fragen.slice(0, index + 1), kopie, ...fragen.slice(index + 1)];
}

export function entferne(fragen: readonly Frage[], index: number): Frage[] {
  return fragen.filter((_, i) => i !== index);
}

/** Eine leere Option hinter `nach` (Index), ohne `nach` ans Ende. */
export function optionAnfuegen(f: Frage, nach: number | undefined, neueId: NeueId = randomId): { frage: Frage; neueId: string } {
  const id = neueId();
  const alt = f.optionen ?? [];
  const stelle = nach === undefined ? alt.length : nach + 1;
  return { frage: { ...f, optionen: [...alt.slice(0, stelle), { id, text: "" }, ...alt.slice(stelle)] }, neueId: id };
}

/** Entfernt eine Option; die letzte bleibt (eine Auswahlfrage braucht mindestens eine). */
export function optionEntfernen(f: Frage, optionId: string): Frage {
  const alt = f.optionen ?? [];
  if (alt.length <= 1) return f;
  return { ...f, optionen: alt.filter((o) => o.id !== optionId) };
}

/** Laufende Nummer je Frage, `null` für Zwischenüberschriften — wie `bereitZumOeffnen` zählt. */
export function fragenNummern(fragen: readonly Frage[]): (number | null)[] {
  let n = 0;
  return fragen.map((f) => (f.art === "abschnitt" ? null : ++n));
}

/** Für die Vorschau: leere Texte bekommen Platzhalter, damit nichts als leere Fläche erscheint. */
export function vorschauFragen(fragen: readonly Frage[]): Frage[] {
  return fragen.map((f) => ({
    ...f,
    titel: f.titel.trim() || (f.art === "abschnitt" ? "Zwischenüberschrift ohne Text" : "Frage ohne Text"),
    ...(f.optionen ? { optionen: f.optionen.map((o, i) => ({ ...o, text: o.text.trim() || `Option ${i + 1}` })) } : {}),
  }));
}
