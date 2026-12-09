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
import { ARTEN_MIT_OPTIONEN, type Frage, type FrageArt } from "./fragen";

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

export const MIT_OPTIONEN = ARTEN_MIT_OPTIONEN;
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

const leer = (t: string) => t.trim() === "";

/**
 * Was von einer OFFENEN Umfrage schon hinaus darf. Leeres hält nur sich selbst zurück, nicht den ganzen Stand:
 * eine leere neue Frage oder Option fehlt im gespeicherten Stand, ein geleerter Text einer gespeicherten Frage
 * oder Option behält seinen gespeicherten Text (`basis`). Das Ergebnis besteht `bereitZumOeffnen`, sobald die
 * Basis es tut; das Leere bleibt im Baukasten stehen, bis es Text hat.
 */
export function speicherbarOffen(fragen: readonly Frage[], basis: readonly Frage[]): Frage[] {
  const gespeichert = new Map(basis.map((f) => [f.id, f]));
  const aus: Frage[] = [];
  for (const f of fragen) {
    const b = gespeichert.get(f.id);
    if (leer(f.titel) && !b) continue;
    const neu: Frage = leer(f.titel) && b ? { ...f, titel: b.titel } : { ...f };
    if (ARTEN_MIT_OPTIONEN.has(f.art) && f.optionen) {
      const alt = new Map((b?.optionen ?? []).map((o) => [o.id, o]));
      const optionen = f.optionen.flatMap((o) => {
        if (!leer(o.text)) return [o];
        const bo = alt.get(o.id);
        return bo && !leer(bo.text) ? [{ ...o, text: bo.text }] : [];
      });
      if (optionen.length === 0) {
        // Keine Option mit Text: eine neue Frage wartet ganz, eine gespeicherte bleibt, wie sie war.
        if (b) aus.push(b);
        continue;
      }
      neu.optionen = optionen;
    }
    aus.push(neu);
  }
  return aus;
}

/**
 * „Strukturänderungen verwerfen“: die Struktur des Servers (`server` — Fragen, Arten, Optionen, Grenzen), darin
 * die Texte und die Pflicht aus dem Baukasten, zugeordnet über Frage- und Options-ID. Reihenfolge wie im
 * Baukasten; Fragen, die dort fehlen, kommen ans Ende. Was es im Server-Stand nicht gibt, fällt weg.
 */
export function aufStrukturZurueck(lokal: readonly Frage[], server: readonly Frage[]): Frage[] {
  const hier = new Map(lokal.map((f) => [f.id, f]));
  const vomServer = new Map(server.map((s) => [s.id, s]));
  const reihenfolge = [
    ...lokal.filter((f) => vomServer.has(f.id)).map((f) => f.id),
    ...server.filter((s) => !hier.has(s.id)).map((s) => s.id),
  ];
  return reihenfolge.map((id) => {
    const s = vomServer.get(id)!;
    const l = hier.get(id);
    if (!l) return s;
    const neu: Frage = { ...s, titel: l.titel, pflicht: s.art === "abschnitt" ? false : l.pflicht };
    if (l.hilfe !== undefined) neu.hilfe = l.hilfe;
    else delete neu.hilfe;
    if (s.optionen) {
      const texte = new Map((l.optionen ?? []).map((o) => [o.id, o.text]));
      neu.optionen = s.optionen.map((o) => ({ id: o.id, text: texte.get(o.id) ?? o.text }));
    }
    if (s.skala && l.skala) {
      neu.skala = { bis: s.skala.bis };
      if (l.skala.links !== undefined) neu.skala.links = l.skala.links;
      if (l.skala.rechts !== undefined) neu.skala.rechts = l.skala.rechts;
    }
    return neu;
  });
}

/**
 * Hält `speicherbarOffen` mehr zurück als Leeres? Etwa der neue Titel einer Frage, deren Optionen alle leer sind,
 * oder eine neue Frage mit Titel, aber ohne Option mit Text. Dann ist „Gespeichert“ nicht wahr.
 */
export function zurueckgehaltenerInhalt(fragen: readonly Frage[], basis: readonly Frage[]): boolean {
  const aus = new Map(speicherbarOffen(fragen, basis).map((f) => [f.id, f]));
  const gespeichert = new Map(basis.map((f) => [f.id, f]));
  return fragen.some((f) => {
    const r = aus.get(f.id);
    if (!r) return !leer(f.titel) || !leer(f.hilfe ?? "") || (f.optionen ?? []).some((o) => !leer(o.text));
    // Blieb keine Option mit Text (auch keine gespeicherte), nahm `speicherbarOffen` die gespeicherte Frage ganz.
    const alteTexte = new Map((gespeichert.get(f.id)?.optionen ?? []).map((o) => [o.id, o.text]));
    const ganzErsetzt = ARTEN_MIT_OPTIONEN.has(f.art) && (f.optionen ?? []).every((o) => leer(o.text) && leer(alteTexte.get(o.id) ?? ""));
    if (!ganzErsetzt) return false;
    // Hier steht die gespeicherte Fassung für die ganze Frage: was außer den Optionen anders ist, wartet mit.
    return (!leer(f.titel) && f.titel !== r.titel) || (f.hilfe ?? "") !== (r.hilfe ?? "") || f.pflicht !== r.pflicht
      || f.art !== r.art || Boolean(f.sonstiges) !== Boolean(r.sonstiges) || f.min !== r.min || f.max !== r.max;
  });
}

const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

/** In Worten, was „Strukturänderungen verwerfen“ (`aufStrukturZurueck`) wegnimmt oder zurückholt. */
export function strukturVerlust(lokal: readonly Frage[], server: readonly Frage[]): string {
  const vomServer = new Map(server.map((s) => [s.id, s]));
  const hier = new Set(lokal.map((f) => f.id));
  let neueFragen = 0;
  let neueOptionen = 0;
  let arten = 0;
  let zurueckOptionen = 0;
  for (const f of lokal) {
    const s = vomServer.get(f.id);
    if (!s) { neueFragen++; continue; }
    if (f.art !== s.art) arten++;
    const alt = new Set((s.optionen ?? []).map((o) => o.id));
    if (s.optionen) {
      neueOptionen += (f.optionen ?? []).filter((o) => !alt.has(o.id)).length;
      const da = new Set((f.optionen ?? []).map((o) => o.id));
      zurueckOptionen += s.optionen.filter((o) => !da.has(o.id)).length;
    }
  }
  const zurueck = server.filter((s) => !hier.has(s.id)).length;
  const saetze: string[] = [];
  const weg = [
    neueFragen ? anzahl(neueFragen, "neue Frage", "neue Fragen") : "",
    neueOptionen ? anzahl(neueOptionen, "neue Option", "neue Optionen") : "",
  ].filter(Boolean);
  const eines = neueFragen + neueOptionen === 1;
  if (weg.length) saetze.push(`${weg.join(" und ")} ${eines ? "fällt" : "fallen"} weg, samt ${eines ? "ihrem Text" : "ihren Texten"}.`);
  if (arten) saetze.push(`${anzahl(arten, "Frage bekommt", "Fragen bekommen")} ihre gespeicherte Art zurück.`);
  if (zurueckOptionen) saetze.push(`${anzahl(zurueckOptionen, "gelöschte Option kommt", "gelöschte Optionen kommen")} zurück.`);
  if (zurueck) saetze.push(`${anzahl(zurueck, "gelöschte Frage kommt", "gelöschte Fragen kommen")} zurück.`);
  return saetze.length ? saetze.join(" ") : "Grenzen und Einstellungen gehen auf den gespeicherten Stand zurück.";
}
