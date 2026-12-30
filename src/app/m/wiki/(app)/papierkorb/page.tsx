import { Ruhezustand } from "@/core/ruhe";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { wann } from "../../_lib/anzeige";
import { PAPIERKORB_PFAD } from "../../_lib/appPfade";
import { istAdmin } from "../../_lib/rechte";
import { bereicheLesen, papierkorb } from "../../_lib/vorgaenge";
import { requireWikiZugang } from "../../_lib/zugang";
import { Papierkorb } from "../../_ui/Papierkorb";
import s from "../../_ui/wiki.module.css";

/** Gelöschte Seiten aller Bereiche, in denen die Person schreiben darf, je Löschvorgang die oberste Seite. */
export default async function PapierkorbSeite() {
  const { akteur } = await requireWikiZugang(PAPIERKORB_PFAD);
  const db = getDb();
  const bereiche = bereicheLesen(db, akteur)
    .filter((b) => b.darfSchreiben)
    .map((b) => ({
      id: b.id,
      name: b.name,
      seiten: papierkorb(db, akteur, b.id).map((p) => ({ id: p.id, titel: p.titel, geloescht: wann(p.geloeschtAm) })),
    }))
    .filter((b) => b.seiten.length > 0);

  return (
    <Seite typ="liste">
      <div className={s.kopfzeile}>
        <h1 className={s.titel}>Papierkorb</h1>
      </div>
      {bereiche.length === 0 ? <Ruhezustand figur="erledigt" titel="Der Papierkorb ist leer" /> : <Papierkorb bereiche={bereiche} admin={istAdmin(akteur)} />}
    </Seite>
  );
}
