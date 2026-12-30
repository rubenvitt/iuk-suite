/**
 * DIE LÖSCHFRIST FÜR MÄNGELFOTOS (IDA-523, IDA-525) — gemeinsam für `lagerbuch`, `fahrzeuge` und `wartung`: wann ein Foto weg darf und
 * wie oft nachgesehen wird. Was ein erledigter Mangel ist und wo seine Fotos liegen, weiß nur das Modul selbst.
 *
 * ⚠️ OHNE `MANGELFOTOS_LOESCHEN_NACH_MONATEN` WIRD NICHTS GELÖSCHT, ebenso bei einem unlesbaren Wert: ein gelöschtes
 * Foto kommt nicht zurück, also braucht das Löschen eine ausdrückliche Zahl.
 */
import { imHintergrund } from "@/core/telemetrie/spur";
import { zeitFormat } from "@/core/zeit";

const TAKT_MS = 6 * 60 * 60_000;
/** Der erste Lauf fällt nicht mit dem Deploy zusammen. */
const ERSTLAUF_MS = 10 * 60_000;

/** `null`: nicht (lesbar) gesetzt, es wird nicht gelöscht. */
export function fristMonate(roh = process.env.MANGELFOTOS_LOESCHEN_NACH_MONATEN): number | null {
  const wert = roh?.trim();
  if (!wert) return null;
  if (/^[1-9]\d{0,2}$/.test(wert)) return Number(wert);
  console.error(`[mangelfotos] MANGELFOTOS_LOESCHEN_NACH_MONATEN="${wert}" ist keine ganze Zahl ab 1; es wird nichts gelöscht.`);
  return null;
}

/** Kalendertag `JJJJ-MM-TT` in der Suite-Zone. */
export function tagVon(zeitpunkt: Date): string {
  return zeitFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" }).format(zeitpunkt);
}

/** Der letzte Tag, dessen Fotos heute gelöscht werden; ein fehlender Monatstag wird zum Monatsletzten. */
export function loeschGrenze(jetzt: Date, monate: number): string {
  const [j, m, t] = tagVon(jetzt).split("-").map(Number) as [number, number, number];
  const letzter = new Date(Date.UTC(j, m - monate, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 - monate, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/** Ein Lauf: `loesche` bekommt die Grenze und nennt die Zahl der geleerten Einträge. Wirft nie. */
export function mangelfotoLauf(modul: string, loesche: (grenze: string) => number, jetzt = new Date()): number {
  try {
    const monate = fristMonate();
    if (monate === null) return 0;
    const anzahl = loesche(loeschGrenze(jetzt, monate));
    if (anzahl > 0) console.info(`[${modul}][mangelfotos] Fotos von ${anzahl} Einträgen nach ${monate} Monaten gelöscht.`);
    return anzahl;
  } catch (fehler) {
    console.error(`[${modul}][mangelfotos] Löschfrist nicht angewandt:`, fehler instanceof Error ? fehler.message : fehler);
    return 0;
  }
}

/** Zehn Minuten nach dem Start, dann alle sechs Stunden. Synchron, `unref`, wirft nie; je Modul nur einmal. */
const gestartet = new Set<string>();
export function starteMangelfotoTakt(modul: string, loesche: (grenze: string) => number): void {
  if (gestartet.has(modul)) return;
  gestartet.add(modul);
  const takt = () => imHintergrund(`${modul} mangelfotos`, () => { mangelfotoLauf(modul, loesche); });
  setTimeout(() => {
    takt();
    setInterval(takt, TAKT_MS).unref?.();
  }, ERSTLAUF_MS).unref?.();
}
