/**
 * Links für die Hallentafel ohne Anmeldung (IDA-409): ein Bildschirm in der Fahrzeughalle öffnet
 * `/hallentafel?k=<schluessel>` und sieht die Tafel, bis der Link widerrufen ist (`linkSpeicher.ts`).
 *
 * Der Schlüssel steht in der Abfrage, nicht hinter `#` wie beim Lagemonitor: die Tafel wird auf dem Server
 * gerechnet und braucht ihn bei jedem Abruf. Die Daten sind Prüftermine, keine Personaldaten; den Referrer
 * und Caches hält `VERTRAULICHE_ANSICHTEN` (`core/registry.ts`) heraus.
 */
import { eq } from "drizzle-orm";
import type { FahrzeugeDb } from "../_db/client";
import { hallenlink } from "../_db/schema";
import { anzeigeSchema, TERMINE } from "./halle/regeln";
import { linkSpeicher, type LinkDTO } from "./linkSpeicher";

export interface HallenlinkDTO extends LinkDTO {
  /** „termine“ und Kennungen von Grundrissen; `null` = nie eingestellt, die Adresse am Bildschirm entscheidet. */
  anzeige: string[] | null;
}

const speicher = linkSpeicher(hallenlink);
const leseAnzeige = (roh: unknown): string[] | null => anzeigeSchema.safeParse(roh).data ?? null;

export function listeHallenlinks(db: FahrzeugeDb): HallenlinkDTO[] {
  const je = new Map(db.select({ id: hallenlink.id, anzeige: hallenlink.anzeige }).from(hallenlink).all().map((x) => [x.id, leseAnzeige(x.anzeige)]));
  return speicher.liste(db).map((l) => ({ ...l, anzeige: je.get(l.id) ?? null }));
}
export const legeHallenlinkAn = (db: FahrzeugeDb, bezeichnung: string, von: string, jetzt = new Date()) => speicher.legeAn(db, bezeichnung, von, jetzt, { anzeige: [TERMINE] });
export const setzeHallenlinkAnzeige = (db: FahrzeugeDb, id: string, anzeige: string[]): boolean =>
  db.update(hallenlink).set({ anzeige }).where(eq(hallenlink.id, id)).run().changes > 0;
/** Widerruft einen Link; der Bildschirm sieht nach zwei Takten (etwa zwei Minuten) „nicht gefunden“. */
export const widerrufeHallenlink = speicher.widerrufe;

/** Prüft den Schlüssel und sagt, was der Bildschirm zeigt; `null` = der Link öffnet nichts. */
export function oeffneHallenlink(db: FahrzeugeDb, schluessel: unknown, jetzt = new Date()): { anzeige: string[] | null } | null {
  const link = speicher.pruefe(db, schluessel, jetzt);
  return link && { anzeige: leseAnzeige(db.select({ anzeige: hallenlink.anzeige }).from(hallenlink).where(eq(hallenlink.id, link.id)).get()?.anzeige) };
}
