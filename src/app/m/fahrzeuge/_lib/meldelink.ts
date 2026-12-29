/**
 * MELDELINKS (IDA-490, Etappe 3): `/melden?k=<schluessel>` als QR-Code in der Halle. Damit meldet jeder ohne
 * Anmeldung einen Mangel an einem Fahrzeug im Dienst, bis der Link widerrufen ist (`linkSpeicher.ts`). Schreiben
 * geht hinter Turnstile und Notbremse (`melden/senden/route.ts`).
 */
import { meldelink } from "../_db/schema";
import { linkSpeicher, type LinkDTO } from "./linkSpeicher";

export type MeldelinkDTO = LinkDTO;

const speicher = linkSpeicher(meldelink);

export const listeMeldelinks = speicher.liste;
export const legeMeldelinkAn = speicher.legeAn;
export const widerrufeMeldelink = speicher.widerrufe;
/** Der Link hinter einem Schlüssel; `null`, wenn er falsch oder widerrufen ist. */
export const pruefeMeldelink = speicher.pruefe;
