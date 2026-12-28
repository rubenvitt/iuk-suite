/** Akteure für die Tests des Wikis (nur Tests importieren diese Datei). */
import { akteurAusViewer } from "./rechte";
import type { Akteur } from "./typen";

export const ENV = {};
export const person = (gruppen: string[], id = "sub-1", name = "Person Eins"): Akteur => akteurAusViewer({ id, name, groups: gruppen }, ENV);
export const ADMIN = person(["wiki-admin"], "sub-admin", "Admin");
export const NUTZER = person(["wiki-nutzer"], "sub-nutzer", "Nutzerin");
export const IUK = person(["wiki-nutzer", "iuk"], "sub-iuk", "Funkerin");
