/**
 * Was der Rahmen der App (Seitenleiste, Suchpalette, Bereich-Flyin) vom Server bekommt — gelesen über die Vorgänge,
 * also nur, was die Person lesen darf. Ohne `"use client"` (Falle 6); nur aus Server Components aufrufen.
 */
import { adminGroupsFor } from "@/core/groups";
import { getModule, requiredGroupsFor } from "@/core/registry";
import type { WikiDb } from "../_db/client";
import type { PersonAkteur } from "./zugang";
import type { BereichDTO, BereichVerwaltungDTO, SeitenKnoten } from "./typen";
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
  /** Vorschläge für die Gruppenwahl im Flyin: Gruppen des Wikis, der Person und aller Bereiche. */
  gruppen: string[];
}

export function rahmenDaten(db: WikiDb, akteur: PersonAkteur): RahmenDaten {
  const bereiche = bereicheLesen(db, akteur).map((b) => ({ ...b, baum: seitenbaum(db, akteur, b.id) }));
  const verwaltung = akteur.admin ? bereicheVerwalten(db, akteur) : [];
  const modul = getModule("wiki");
  const gruppen = akteur.admin
    ? [...new Set([...requiredGroupsFor(modul), ...adminGroupsFor(modul), ...akteur.gruppen, ...verwaltung.flatMap((b) => [...b.lesen, ...b.schreiben])])]
        .filter((g) => g.trim() !== "")
        .sort((a, b) => a.localeCompare(b, "de"))
    : [];
  return { bereiche, admin: akteur.admin, schreibt: bereiche.some((b) => b.darfSchreiben), verwaltung, gruppen };
}
