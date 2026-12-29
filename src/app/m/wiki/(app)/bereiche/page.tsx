import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { BEREICHE_PFAD } from "../../_lib/appPfade";
import { flach } from "../../_lib/baum";
import { gruppenKurz } from "../../_lib/gruppen";
import { bereicheVerwalten, papierkorb, seitenbaum } from "../../_lib/vorgaenge";
import { requireWikiZugang } from "../../_lib/zugang";
import { BereicheVerwaltung } from "../../_ui/BereicheVerwaltung";

/** Bereiche verwalten (Modul-Admin): anlegen, umbenennen, ordnen, leere löschen; Freigabelink und Zugriff im Flyin. */
export default async function BereicheSeite() {
  const { akteur } = await requireWikiZugang(BEREICHE_PFAD, { admin: true });
  const db = getDb();
  const name = new Map(gruppenKurz(db).map((g) => [g.id, g.name]));
  const namen = (ids: string[]) => ids.flatMap((id) => (name.has(id) ? [name.get(id)!] : []));
  const bereiche = bereicheVerwalten(db, akteur).map((b) => ({
    id: b.id,
    name: b.name,
    slug: b.slug,
    lesenAlle: b.lesenAlle,
    lesen: namen(b.lesen),
    schreiben: namen(b.schreiben),
    freigabeAktiv: b.freigabeAktiv,
    seiten: flach(seitenbaum(db, akteur, b.id)).length,
    imPapierkorb: papierkorb(db, akteur, b.id).length,
  }));
  return (
    <Seite typ="liste">
      <BereicheVerwaltung bereiche={bereiche} />
    </Seite>
  );
}
