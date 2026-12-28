import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { BEREICHE_PFAD } from "../../_lib/appPfade";
import { flach } from "../../_lib/baum";
import { bereicheVerwalten, papierkorb, seitenbaum } from "../../_lib/vorgaenge";
import { requireWikiZugang } from "../../_lib/zugang";
import { BereicheVerwaltung } from "../../_ui/BereicheVerwaltung";

/** Bereiche verwalten (Modul-Admin): anlegen, umbenennen, ordnen, leere löschen; Freigabelink und Zugriff im Flyin. */
export default async function BereicheSeite() {
  const { akteur } = await requireWikiZugang(BEREICHE_PFAD, { admin: true });
  const db = getDb();
  const bereiche = bereicheVerwalten(db, akteur).map((b) => ({
    id: b.id,
    name: b.name,
    slug: b.slug,
    lesen: b.lesen,
    schreiben: b.schreiben,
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
