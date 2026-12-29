/**
 * Was der Rahmen der App (Seitenleiste, Suchpalette, Bereich-Flyin) vom Server bekommt — gelesen über die Vorgänge,
 * also nur, was die Person lesen darf. Ohne `"use client"` (Falle 6); nur aus Server Components aufrufen.
 */
import type { WikiDb } from "../_db/client";
import { gruppenKurz } from "./gruppen";
import type { PersonAkteur } from "./zugang";
import type { BereichDTO, BereichVerwaltungDTO, GruppeKurzDTO, SeitenKnoten } from "./typen";
import { bereicheLesen, bereicheVerwalten, seitenbaum } from "./vorgaenge";

export interface BereichMitBaum extends BereichDTO {
  baum: SeitenKnoten[];
}

export interface RahmenDaten {
  bereiche: BereichMitBaum[];
  admin: boolean;
  /** Ob die Person in irgendeinem Bereich schreiben darf (Papierkorb in der Navigation). */
  schreibt: boolean;
  /** Nur für Modul-Admins: Zugriff und Freigabelink je Bereich. */
  verwaltung: BereichVerwaltungDTO[];
  /** Nur für Modul-Admins: die Gruppen des Wikis für die Wahl im Flyin (WIKI-3). */
  gruppen: GruppeKurzDTO[];
}

export function rahmenDaten(db: WikiDb, akteur: PersonAkteur): RahmenDaten {
  const bereiche = bereicheLesen(db, akteur).map((b) => ({ ...b, baum: seitenbaum(db, akteur, b.id) }));
  const verwaltung = akteur.admin ? bereicheVerwalten(db, akteur) : [];
  const gruppen = akteur.admin ? gruppenKurz(db) : [];
  return { bereiche, admin: akteur.admin, schreibt: bereiche.some((b) => b.darfSchreiben), verwaltung, gruppen };
}
