import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { GRUPPEN_PFAD } from "../../_lib/appPfade";
import { gruppenVerwalten } from "../../_lib/vorgaenge";
import { requireWikiZugang } from "../../_lib/zugang";
import { GruppenVerwaltung } from "../../_ui/GruppenVerwaltung";

export const metadata = { title: "Gruppen" };

/**
 * Gruppen des Wikis verwalten (Modul-Admin, WIKI-3): wer welchen Bereich lesen und schreiben darf. Der Riegel steht
 * auch hier und nicht nur im Layout (eine Route Group ist keine Sicherheitsgrenze, `_lib/zugang.ts`).
 */
export default async function GruppenSeite() {
  const { akteur } = await requireWikiZugang(GRUPPEN_PFAD, { admin: true });
  return (
    <Seite typ="liste">
      <GruppenVerwaltung gruppen={gruppenVerwalten(getDb(), akteur)} />
    </Seite>
  );
}
