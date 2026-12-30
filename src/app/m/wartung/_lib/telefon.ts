/**
 * Was die Telefonseiten am Gerät lesen: das Gerät (aktiv), die Schritte, die dran sind (bei einer Materialkiste ihre
 * Inhaltsliste, IDA-335), offene Mängel und Unterlagen — ohne Gruppenfilter, denn warten darf jeder Angemeldete.
 *
 * In `pruefung` steht die gewünschte bzw. fällige Wartung (IDA-520), in `checkliste` nur, was mit diesem Termin dran ist.
 */
import type { WartungDb } from "../_db/client";
import { unterwegsStand, type Unterwegs } from "./unterwegs";
import { ladeGeraet, ladeInhalt, ladeMaengel, ladeUnterlagen } from "./daten";
import type { FristStand } from "./fristen";
import { jeText, wartungAmGeraet } from "./wartungsplan";
import type { CheckpunktDTO, GeraetZeile, MangelDTO, UnterlageDTO } from "./typen";

export interface AmGeraet {
  g: GeraetZeile;
  /** Die Wartung, die läuft; `null`, wenn es keine gibt (oder die gewünschte hier nicht gilt). */
  pruefung: FristStand | null;
  checkliste: CheckpunktDTO[];
  /** Je Wartung am Gerät die Zahl ihrer Schritte. */
  punkteJe: Record<string, number>;
  /** Ohne Meldenden und Foto: das steht auch öffentlich am Steckbrief (IDA-381). Neueste zuerst. */
  offen: Pick<MangelDTO, "id" | "text" | "einsatzbereit" | "gemeldetAm">[];
  unterlagen: UnterlageDTO[];
  /** Was gerade aus der Kiste unterwegs ist (IDA-372). */
  unterwegs: Unterwegs;
}

export function ladeAmGeraet(db: Pick<WartungDb, "select">, id: string, heute: string, art?: string | null): AmGeraet | null {
  const g = ladeGeraet(db, id, heute);
  if (!g || !g.aktiv) return null;
  const pruefung = wartungAmGeraet(g.staende, art);
  const selbst = g.staende.filter((f) => f.vorlage.wer === "intern");
  // Eine Materialkiste zählt ihre Inhaltsliste durch (IDA-335); die Bemerkung steht, wo sonst „So geht’s“ steht.
  const kiste = g.kiste ? ladeInhalt(db, id).map((p): CheckpunktDTO => ({ id: p.id, text: p.text, hinweis: p.bemerkung, soll: p.soll })) : null;
  const checkliste = kiste ?? g.schritte.filter((s) => pruefung?.schritte.includes(s.id)).sort((a, b) => (a.monate ?? 999) - (b.monate ?? 999))
    .map((s): CheckpunktDTO => ({
      id: s.id, text: s.text, hinweis: s.hinweis, takt: s.anlass ? undefined : s.monate ? jeText(s.monate) : `Alle ${s.stunden} Betriebsstunden`,
    }));
  const punkteJe = Object.fromEntries(selbst.map((f) => [f.vorlage.id, kiste?.length ?? f.schritte.length]));
  const offen = ladeMaengel(db, { gruppen: null, geraetId: id, offen: true }).map((m) => ({
    id: m.id, text: m.text, einsatzbereit: m.einsatzbereit, gemeldetAm: m.gemeldetAm,
  }));
  return { g, pruefung, checkliste, punkteJe, offen, unterlagen: ladeUnterlagen(db, id), unterwegs: unterwegsStand(db, id) };
}

export const MANGEL_KURZ_MAX = 80;

/**
 * Der Mangel als Kurztext für den Steckbrief (IDA-381): eine Zeile, höchstens `MANGEL_KURZ_MAX` Zeichen, gekürzt an
 * einer Wortgrenze mit „…“. Wer am Gerät steht, soll sehen, ob das schon gemeldet ist — nicht den ganzen Bericht.
 */
export function mangelKurz(text: string, max = MANGEL_KURZ_MAX): string {
  const zeile = text.replace(/\s+/g, " ").trim();
  if (zeile.length <= max) return zeile;
  const schnitt = zeile.slice(0, max - 1);
  const wort = schnitt.lastIndexOf(" ");
  return `${(wort > max / 2 ? schnitt.slice(0, wort) : schnitt).replace(/[\s,.;:–-]+$/, "")}…`;
}
