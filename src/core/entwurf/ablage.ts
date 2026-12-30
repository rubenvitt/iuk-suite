/**
 * DIE ABLAGE DER ENTWÜRFE AUF DEM GERÄT — IDA-358.
 *
 * Am 04.11.2026 lief ein Rollout, während jemand einen Fahrzeugcheck abschließen
 * wollte: das Absenden scheiterte, und auf dem Gerät war danach nichts mehr. Der
 * ganze Zählstand lag in `useState` — ein Neuladen, ein Versions-Neuladen von
 * Next.js oder ein geschlossener Tab, und die Arbeit war weg. Diese Datei ist der
 * Speicher, der das für jedes Modul verhindert; `useEntwurf.ts` ist der Hook davor.
 *
 * ⚠️ `localStorage`, NICHT IndexedDB — und das ist eine Abwägung, kein Versehen.
 * Der tragende Moment ist das Wegräumen der Seite (`pagehide`, Neuladen durch
 * einen Versionswechsel): dort kommt nur ein SYNCHRONER Schreibzugriff sicher an,
 * eine IndexedDB-Transaktion kann der Browser mitten im Abbau verwerfen. Die
 * Grenze von ~5 MB je Herkunft trägt Formulareingaben um Größenordnungen; Dateien
 * und Fotos gehören nicht hier hinein. Beide Speicher räumt Safari nach sieben
 * Tagen ohne Besuch gleichermaßen (ITP) — IndexedDB wäre da kein Gewinn.
 *
 * ⚠️ `localStorage` KANN WERFEN (privates Fenster, gesperrte Website-Daten, voll).
 * Dann trägt ein Speicher im Arbeitsspeicher weiter: er übersteht kein Neuladen,
 * hält aber wenigstens den Stand für die erneuten Sendeversuche derselben Seite.
 *
 * JEDER EINTRAG GEHÖRT EINER PERSON (IDA-509). Der Server stempelt eine Marke auf `<html data-person>`
 * (`app/_lib/person.ts`): Konto (`k-…`), Zugangskarte (`h-…`) oder leer. Sie steht im Speicherschlüssel, ein
 * Entwurf ist also nur für die Marke da, unter der er entstand. Ist ein anderes KONTO angemeldet, löscht
 * `raeumeAuf` ihn. Läuft nur die Sitzung ab, bleibt er liegen und ist nach der Anmeldung wieder da (IDA-358).
 * ⚠️ `localStorage` gilt je Host: Abmelden räumt den Host, auf dem es geschieht (`abmelden.ts`). Auf den übrigen
 * Modul-Hosts trägt die Bindung an die Person, bis dort das nächste Konto oder der Ablauf räumt.
 *
 * KEIN "use client": nur Funktionen, kein Hook (Falle 6, `CLAUDE.md`).
 */
import dayjs from "dayjs";

export const PRAEFIX = "iuk-entwurf:";

/**
 * Wie lange ein liegen gelassener Entwurf bleibt. Lang genug für „Check am
 * Samstag angefangen, am Dienstag weitergemacht", kurz genug, dass ein geteiltes
 * Gerät nicht wochenalte Eingaben der Vorperson zeigt.
 */
export const HALTBARKEIT_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Wie lange eine liegende Sendung beim nächsten Aufbau VON SELBST rausgeht. Danach
 * bleiben nur die Eingaben stehen, und jemand sendet bewusst: auf einem geteilten
 * Gerät soll eine Ausleihe von vorgestern nicht unter dem alten Namen buchen, wenn
 * jemand anderes die Seite öffnet.
 */
export const SELBST_SENDEN_MS = 24 * 60 * 60 * 1000;

/** So weit darf ein Zeitstempel vorgehen (nachgestellte Geräteuhr). Alles darüber ist kein Eintrag von hier. */
const UHR_SPIEL_MS = 5 * 60 * 1000;

export type Sendung = {
  /** Bleibt über alle Versuche gleich — der Server erkennt daran eine Wiederholung. */
  id: string;
  nutzlast: unknown;
  seit: number;
  versuche: number;
  /** Die Seite wurde für diese Sendung schon einmal neu geladen (`useEntwurf.ts`). */
  neugeladen?: boolean;
};

export type Eintrag<S = unknown> = {
  stand: S;
  /** Letzte echte Änderung am Stand — Wiederherstellen und Sendeversuche verlängern die Haltbarkeit nicht. */
  geaendert: number;
  /** Wo der Entwurf entstand — für eine spätere Übersicht offener Entwürfe. */
  pfad: string;
  sendung: Sendung | null;
  /** Setzt `speichereEntwurf`. Fehlt es, stammt der Eintrag aus der Zeit vor der Bindung (IDA-509). */
  person?: string;
};

/** Die Marke der Person vor dem Gerät; `""` = ohne Anmeldung, `null` = die Seite trägt keine (Tests). */
export function personMarke(): string | null {
  return typeof document === "undefined" ? null : document.documentElement.dataset.person ?? null;
}

const MARKE = /^([kh]-[0-9a-f]+)\|/;
const istKonto = (person: string) => person.startsWith("k-");

function voll(schluessel: string): string {
  const p = personMarke();
  return PRAEFIX + (p ? `${p}|` : "") + schluessel;
}

/** Zerlegt einen vollen Schlüssel in Marke und Schlüssel des Formulars. */
function zerlege(k: string): { person: string; schluessel: string } {
  const rest = k.slice(PRAEFIX.length);
  const person = MARKE.exec(rest)?.[1] ?? "";
  return { person, schluessel: person ? rest.slice(person.length + 1) : rest };
}

/*
 * dayjs-Werte (antd `DatePicker`/`TimePicker`) überleben `JSON.stringify` nur als
 * Zeichenkette und kämen als solche in ein Formular zurück, das ein dayjs-Objekt
 * erwartet. Sie bekommen eine Marke und werden beim Lesen wieder belebt.
 *
 * ⚠️ `toJSON` läuft VOR dem Replacer: der Replacer sieht für einen dayjs-Wert
 * schon die Zeichenkette. Deshalb wird am Elternobjekt (`this[schluessel]`)
 * geprüft, nicht am übergebenen Wert.
 */
const DAYJS = "$dayjs";

export function serialisiere(wert: unknown): string {
  return JSON.stringify(wert, function (this: Record<string, unknown>, schluessel, w) {
    const roh = this[schluessel];
    if (dayjs.isDayjs(roh)) return { [DAYJS]: roh.toISOString() };
    if (roh instanceof Date) return { [DAYJS]: roh.toISOString(), datum: true };
    return w;
  });
}

export function deserialisiere<T>(text: string): T {
  return JSON.parse(text, (_s, w) => {
    if (w && typeof w === "object" && typeof (w as Record<string, unknown>)[DAYJS] === "string") {
      const iso = (w as Record<string, string>)[DAYJS];
      return (w as { datum?: boolean }).datum ? new Date(iso) : dayjs(iso);
    }
    return w;
  }) as T;
}

const fluechtig = new Map<string, string>();
/** Zuletzt gelesener oder geschriebener Stand je vollem Schlüssel: daran zeigt sich, ob sich etwas geändert hat. */
const zuletzt = new Map<string, { stand: string; geaendert: number }>();

function speicher(): Storage | null {
  try {
    const s = globalThis.localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

/*
 * Der flüchtige Stand zuerst: innerhalb einer Seite ist er immer der neueste. Ein
 * `setItem`, das am vollen Speicher scheitert, ließe in `localStorage` sonst einen
 * älteren Stand stehen, den ein zweites Lesen (Dialog erneut geöffnet) zurückholte.
 * Nach dem Neuladen ist der flüchtige Stand leer, dann gilt `localStorage`.
 */
function roh(k: string): string | null {
  const neu = fluechtig.get(k);
  if (neu != null) return neu;
  try {
    const s = speicher();
    const w = s?.getItem(k);
    if (w != null) return w;
  } catch {
    /* kein Speicher */
  }
  return null;
}

function entferne(k: string): void {
  fluechtig.delete(k);
  zuletzt.delete(k);
  try {
    speicher()?.removeItem(k);
  } catch {
    /* nichts zu tun */
  }
}

/** Wechselt die Marke in einer offenen Seite (andere Zugangskarte), zieht der Eintrag um statt doppelt zu liegen. */
function entferneUnterAndererMarke(k: string): void {
  const { schluessel } = zerlege(k);
  for (const alt of [...fluechtig.keys()]) {
    if (alt !== k && zerlege(alt).schluessel === schluessel) entferne(alt);
  }
}

/**
 * Ein Zeitstempel in der Zukunft machte aus beiden Fristen (`HALTBARKEIT_MS`, `SELBST_SENDEN_MS`) keine: ein
 * untergeschobener Eintrag ginge dann noch nach Monaten von selbst raus.
 */
const zeitGilt = (z: unknown, jetzt: number) =>
  typeof z === "number" && Number.isFinite(z) && z <= jetzt + UHR_SPIEL_MS;

/** Der Eintrag, wenn er lesbar ist und noch gilt, sonst `null`. */
function gueltig<S>(k: string, text: string, jetzt: number): Eintrag<S> | null {
  let e: Eintrag<S>;
  try {
    e = deserialisiere<Eintrag<S>>(text);
  } catch {
    return null;
  }
  if (!e || typeof e !== "object" || !("stand" in e)) return null;
  // Auch eine offene Sendung verfällt: nach `SELBST_SENDEN_MS` geht sie ohnehin nicht
  // mehr von selbst raus, und zwei Wochen später gehört sie nicht mehr auf das Gerät.
  if (!zeitGilt(e.geaendert, jetzt) || jetzt - e.geaendert > HALTBARKEIT_MS) return null;
  if (e.sendung && !zeitGilt(e.sendung.seit, jetzt)) return null;
  // Von wem ein Eintrag aus der Zeit vor der Bindung ist, weiß niemand. Damit das Update keine angefangene
  // Arbeit kostet, gilt er noch einen Tag, aber nur als Eingabe: gesendet wird bewusst.
  if (e.person === undefined) {
    return jetzt - e.geaendert > SELBST_SENDEN_MS ? null : { ...e, sendung: null };
  }
  return e.person === zerlege(k).person ? e : null;
}

export function ladeEntwurf<S>(schluessel: string, jetzt = Date.now()): Eintrag<S> | null {
  const k = voll(schluessel);
  const text = roh(k);
  if (text != null) {
    const e = gueltig<S>(k, text, jetzt);
    if (e) zuletzt.set(k, { stand: serialisiere(e.stand), geaendert: e.geaendert });
    else entferne(k);
    return e;
  }
  // Aus der Zeit vor der Bindung: einmal übernehmen, der alte Schlüssel verschwindet.
  const altK = PRAEFIX + schluessel;
  const altText = altK === k ? null : roh(altK);
  const alt = altText == null ? null : gueltig<S>(altK, altText, jetzt);
  if (!alt || alt.person !== undefined) return null;
  speichereEntwurf(schluessel, alt);
  entferne(altK);
  return alt;
}

/** Gibt `false` zurück, wenn nur noch der flüchtige Speicher trägt. */
export function speichereEntwurf<S>(schluessel: string, eintrag: Eintrag<S>): boolean {
  const k = voll(schluessel);
  const stand = serialisiere(eintrag.stand);
  const vorher = zuletzt.get(k);
  const geaendert = vorher?.stand === stand ? vorher.geaendert : eintrag.geaendert;
  zuletzt.set(k, { stand, geaendert });
  const text = serialisiere({ ...eintrag, geaendert, person: personMarke() ?? "" });
  fluechtig.set(k, text);
  entferneUnterAndererMarke(k);
  try {
    const s = speicher();
    if (!s) return false;
    s.setItem(k, text);
    return true;
  } catch {
    return false;
  }
}

export function loescheEntwurf(schluessel: string): void {
  const k = voll(schluessel);
  entferne(k);
  entferneUnterAndererMarke(k);
}

/**
 * Kurzer Fingerabdruck eines Serverstands, für den Schlüssel eines Entwurfs, der
 * einen BESTEHENDEN Datensatz bearbeitet:
 *
 *   `radio:geraet:${id}:${fingerabdruck(geraet)}`
 *
 * ⚠️ OHNE IHN ÜBERSCHRIEBE EIN ALTER ENTWURF NEUERE WERTE. Der Entwurf ist ein ganzer
 * Formularstand; hat inzwischen jemand anderes den Datensatz geändert, schickte das
 * nächste Speichern die alten Werte der unberührten Felder mit zurück. Mit dem
 * Fingerabdruck im Schlüssel findet sich ein Entwurf nur, solange der Serverstand
 * derselbe ist, gegen den getippt wurde; sonst verfällt er nach `HALTBARKEIT_MS`.
 *
 * FNV-1a über die Serialisierung — kein Sicherheitsmerkmal, nur ein Vergleich.
 */
export function fingerabdruck(stand: unknown): string {
  const text = serialisiere(stand) ?? "";
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Alle vollen Schlüssel auf diesem Gerät, gleich welcher Person. */
function alleSchluessel(): string[] {
  const aus = new Set<string>(fluechtig.keys());
  try {
    const s = speicher();
    if (s) {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k?.startsWith(PRAEFIX)) aus.add(k);
      }
    }
  } catch {
    /* nur der flüchtige Stand */
  }
  return [...aus];
}

/** Die Schlüssel (ohne Präfix und Marke) mit Entwurf der Person vor dem Gerät. */
export function entwurfSchluessel(): string[] {
  const p = personMarke() ?? "";
  return alleSchluessel().map(zerlege).filter((z) => z.person === p).map((z) => z.schluessel);
}

/**
 * Räumt bei jedem Seitenaufruf (`EntwurfWache`): Abgelaufenes und Unlesbares, und was einem anderen Konto
 * gehört, sobald eines angemeldet ist. Entwürfe unter einer Zugangskarte bleiben: dieselbe Person scannt am
 * nächsten Fahrzeug eine andere Karte.
 */
export function raeumeAuf(jetzt = Date.now()): void {
  const p = personMarke() ?? "";
  for (const k of alleSchluessel()) {
    const { person } = zerlege(k);
    const fremd = istKonto(p) && istKonto(person) && person !== p;
    const text = roh(k);
    if (fremd || text == null || !gueltig(k, text, jetzt)) entferne(k);
  }
}

/** Beim Abmelden: alles auf diesem Host, gleich von wem. */
export function loescheAlleEntwuerfe(): void {
  for (const k of alleSchluessel()) entferne(k);
}

/** Nur für Tests: den flüchtigen Speicher leeren. */
export function vergissFluechtig(): void {
  fluechtig.clear();
  zuletzt.clear();
}
