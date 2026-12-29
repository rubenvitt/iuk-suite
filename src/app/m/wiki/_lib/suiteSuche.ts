/**
 * Die Treffer des Wikis für die suiteweite Suche (Vertrag in `core/suche`). Zugang wie die Seiten des Moduls
 * (`rechte.ts`): ohne Modulzugang `null`, sonst nur Seiten aus Bereichen, die die Person lesen darf — dieselbe
 * Volltextsuche wie im Wiki (`suchen`), mit den Wiki-Gruppen der Person aus der Datenbank.
 */
import type { Session } from "next-auth";
import { kappe, merkmale, TREFFER_JE_MODUL, type SuchAntwort } from "@/core/suche";
import { getDb, type WikiDb } from "../_db/client";
import { seitePfad } from "./pfade";
import { gruppenVon } from "./gruppen";
import { akteurAusViewer } from "./rechte";
import { suchen } from "./vorgaenge";

export function suiteSuche(begriff: string, sitzung: Session | null, db?: WikiDb): SuchAntwort | null {
  if (!sitzung?.user) return null;
  const ohne = akteurAusViewer(sitzung.user);
  if (ohne.art !== "person" || !ohne.zugang) return null;
  const d = db ?? getDb();
  const akteur = akteurAusViewer(sitzung.user, process.env, gruppenVon(d, sitzung.user.id));
  const treffer = suchen(d, akteur, begriff, { grenze: TREFFER_JE_MODUL + 1 });
  return kappe(treffer.map((t) => ({
    id: t.seiteId,
    art: "Seite",
    titel: t.titel,
    merkmale: merkmale(["Bereich", t.bereichName]),
    pfad: seitePfad(t.bereichSlug, t.slug),
  })));
}
