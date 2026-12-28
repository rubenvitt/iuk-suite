import { redirect } from "next/navigation";
import { Ruhezustand } from "@/core/ruhe";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../_db/client";
import { bereichPfad, seitePfad } from "../_lib/pfade";
import { bereicheLesen, seitenbaum } from "../_lib/vorgaenge";
import { requireWikiZugang } from "../_lib/zugang";
import { ErsterBereichKnopf } from "../_ui/Knoepfe";

/**
 * Der Einstieg: die erste Seite des ersten Bereichs (oder der Bereich, solange er leer ist). Ohne Bereiche — frisch
 * eingerichtet — der Ruhezustand; Modul-Admins legen dort den ersten Bereich an.
 */
export default async function WikiStart() {
  const { akteur } = await requireWikiZugang("/");
  const db = getDb();
  const erster = bereicheLesen(db, akteur)[0];
  if (erster) {
    const seite = seitenbaum(db, akteur, erster.id)[0];
    redirect(seite ? seitePfad(erster.slug, seite.slug) : bereichPfad(erster.slug));
  }
  return (
    <Seite typ="formular">
      <Ruhezustand
        figur="wiki"
        als="h1"
        titel="Noch keine Bereiche"
        aktion={akteur.admin ? <ErsterBereichKnopf /> : undefined}
      />
    </Seite>
  );
}
