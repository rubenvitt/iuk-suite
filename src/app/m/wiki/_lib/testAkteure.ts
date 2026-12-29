/** Akteure für die Tests des Wikis (nur Tests importieren diese Datei). */
import { akteurAusViewer } from "./rechte";
import type { Akteur } from "./typen";

export const ENV = {};
/** Die Testgruppen, die `testDb()` anlegt (WIKI-3). */
export const GRUPPE = { iuk: "1a2b3c4d-0000-4000-8000-000000000001", uav: "1a2b3c4d-0000-4000-8000-000000000002" } as const;
/** `gruppen` sind die Pocket-ID-Gruppen (Modulzugang), `wiki` die Kennungen der Wiki-Gruppen. */
export const person = (gruppen: string[], id = "sub-1", name = "Person Eins", wiki: string[] = []): Akteur =>
  akteurAusViewer({ id, name, groups: gruppen }, ENV, wiki);
export const ADMIN = person(["wiki-admin"], "sub-admin", "Admin");
export const NUTZER = person(["wiki-nutzer"], "sub-nutzer", "Nutzerin");
export const IUK = person(["wiki-nutzer"], "sub-iuk", "Funkerin", [GRUPPE.iuk]);
/** Mitglied von „Test UAV“ — nur als Akteur; `testDb()` trägt es nicht ein. */
export const UAV = person(["wiki-nutzer"], "sub-uav", "Pilotin", [GRUPPE.uav]);
