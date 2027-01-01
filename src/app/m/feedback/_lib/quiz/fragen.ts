// Fragenmodell des Live-Quiz und seine Prüfung. Reine Funktionen, kein "use client"
// (Server Components lesen diese Werte, Falle 6, `CLAUDE.md`).

export type QuizModus = "lagebild" | "wettbewerb";

export type QuizFrage = {
  text: string;
  typ: "einfach" | "mehrfach" | "wahrfalsch";
  optionen: string[];
  /** Indizes in `optionen`. */
  richtig: number[];
  /** Antwortzeit in Sekunden; fehlt sie, bleibt die Frage bis zur Auflösung offen. */
  zeit_s?: number;
  erklaerung?: string;
};

export const MAX_FRAGEN = 50;
/** Zeichen je Fragetext, Option und Erklärung. Der Beamer passt seine Schrift daran an (`beamer/[secret]/groessen.ts`). */
export const MAX_FRAGE = 300;
export const MAX_OPTION = 120;
export const ERKLAERUNG_MAX = 400;
const WAHR_FALSCH = ["Wahr", "Falsch"];

export type FragenPruefung =
  | { ok: true; fragen: QuizFrage[] }
  | { ok: false; fehler: string[] };

function istZeichenkette(x: unknown, min: number, max: number): x is string {
  return typeof x === "string" && x.length >= min && x.length <= max;
}

/** Prüft eine Frage; Fehler tragen die Fragenummer (ab 1). */
function pruefeFrage(roh: unknown, nr: number, fehler: string[]): QuizFrage | null {
  const vor = `Frage ${nr}: `;
  if (typeof roh !== "object" || roh === null) {
    fehler.push(vor + "Diese Frage ließ sich nicht lesen. Lade die Seite neu.");
    return null;
  }
  const r = roh as Record<string, unknown>;
  const start = fehler.length;

  if (!istZeichenkette(r.text, 1, MAX_FRAGE)) fehler.push(vor + `Gib den Fragetext an. Er darf höchstens ${MAX_FRAGE} Zeichen lang sein.`);
  const typ = r.typ;
  if (typ !== "einfach" && typ !== "mehrfach" && typ !== "wahrfalsch") {
    fehler.push(vor + "Wähl eine Antwortart.");
  }

  let optionen: string[] = [];
  if (!Array.isArray(r.optionen) || r.optionen.length < 2 || r.optionen.length > 6) {
    fehler.push(vor + "Es müssen 2 bis 6 Antworten zur Wahl stehen.");
  } else if (!r.optionen.every((o) => istZeichenkette(o, 1, MAX_OPTION))) {
    fehler.push(vor + `Jede Antwort braucht einen Text mit höchstens ${MAX_OPTION} Zeichen.`);
  } else {
    optionen = r.optionen as string[];
    if (typ === "wahrfalsch" && (optionen.length !== 2 || optionen[0] !== WAHR_FALSCH[0] || optionen[1] !== WAHR_FALSCH[1])) {
      fehler.push(vor + "Bei dieser Antwortart stehen genau Wahr und Falsch zur Wahl.");
    }
  }

  let richtig: number[] = [];
  if (!Array.isArray(r.richtig) || r.richtig.length === 0) {
    fehler.push(vor + "Kreuz mindestens eine richtige Antwort an.");
  } else if (
    // Ohne gültige Antworten (oben schon gemeldet) ließe sich das nicht beurteilen.
    optionen.length > 0 &&
    (!r.richtig.every((i) => Number.isInteger(i) && i >= 0 && i < optionen.length) ||
      new Set(r.richtig).size !== r.richtig.length)
  ) {
    fehler.push(vor + "Die richtigen Antworten passen nicht mehr. Kreuz sie neu an.");
  } else {
    richtig = r.richtig as number[];
    if ((typ === "einfach" || typ === "wahrfalsch") && richtig.length !== 1) {
      fehler.push(vor + "Kreuz genau eine richtige Antwort an.");
    }
  }

  if (r.zeit_s !== undefined && !(typeof r.zeit_s === "number" && Number.isInteger(r.zeit_s) && r.zeit_s >= 5 && r.zeit_s <= 300)) {
    fehler.push(vor + "Die Zeit muss zwischen 5 und 300 Sekunden liegen.");
  }
  if (r.erklaerung !== undefined && typeof r.erklaerung !== "string") {
    fehler.push(vor + "Die Erklärung ließ sich nicht lesen. Lade die Seite neu.");
  } else if (typeof r.erklaerung === "string" && r.erklaerung.length > ERKLAERUNG_MAX) {
    fehler.push(vor + `Die Erklärung darf höchstens ${ERKLAERUNG_MAX} Zeichen lang sein.`);
  }

  if (fehler.length > start) return null;
  const frage: QuizFrage = { text: r.text as string, typ: typ as QuizFrage["typ"], optionen, richtig };
  if (r.zeit_s !== undefined) frage.zeit_s = r.zeit_s as number;
  if (typeof r.erklaerung === "string") frage.erklaerung = r.erklaerung;
  return frage;
}

export function pruefeFragen(roh: unknown): FragenPruefung {
  if (!Array.isArray(roh) || roh.length < 1 || roh.length > MAX_FRAGEN) {
    return { ok: false, fehler: [`Ein Quiz hat 1 bis ${MAX_FRAGEN} Fragen.`] };
  }
  const fehler: string[] = [];
  const fragen: QuizFrage[] = [];
  roh.forEach((f, i) => {
    const g = pruefeFrage(f, i + 1, fehler);
    if (g) fragen.push(g);
  });
  return fehler.length > 0 ? { ok: false, fehler } : { ok: true, fragen };
}
