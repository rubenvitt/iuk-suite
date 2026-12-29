/**
 * Links für die Hallentafel ohne Anmeldung (IDA-409): ein Bildschirm in der Fahrzeughalle öffnet
 * `/hallentafel?k=<schluessel>` und sieht die Tafel, bis der Link widerrufen ist (`linkSpeicher.ts`).
 *
 * Der Schlüssel steht in der Abfrage, nicht hinter `#` wie beim Lagemonitor: die Tafel wird auf dem Server
 * gerechnet und braucht ihn bei jedem Abruf. Die Daten sind Prüftermine, keine Personaldaten; den Referrer
 * und Caches hält `VERTRAULICHE_ANSICHTEN` (`core/registry.ts`) heraus.
 */
import type { FahrzeugeDb } from "../_db/client";
import { hallenlink } from "../_db/schema";
import { linkSpeicher, type LinkDTO } from "./linkSpeicher";

export type HallenlinkDTO = LinkDTO;

const speicher = linkSpeicher(hallenlink);

export const listeHallenlinks = speicher.liste;
export const legeHallenlinkAn = speicher.legeAn;
/** Widerruft einen Link; der Bildschirm sieht beim nächsten Neuladen (etwa eine Minute) „nicht gefunden“. */
export const widerrufeHallenlink = speicher.widerrufe;
export const hallenlinkGueltig = (db: FahrzeugeDb, schluessel: unknown, jetzt = new Date()): boolean => speicher.pruefe(db, schluessel, jetzt) !== null;
