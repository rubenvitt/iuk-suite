import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Ruhezustand } from "@/core/ruhe";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../_db/client";
import { wann } from "../../../_lib/anzeige";
import { flach } from "../../../_lib/baum";
import { bereichPfad, seitePfad } from "../../../_lib/pfade";
import { WikiFehler } from "../../../_lib/typen";
import { bereichLesen, seitenbaum } from "../../../_lib/vorgaenge";
import { requireWikiZugang } from "../../../_lib/zugang";
import { BereichAktionen } from "../../../_ui/Knoepfe";
import s from "../../../_ui/wiki.module.css";

/** Ein Bereich: alle Seiten als Liste (nach Ebene eingerückt), Neue Seite, Freigabelink und Zugriff. */
export default async function BereichSeite({ params }: { params: Promise<{ bereich: string }> }) {
  const { bereich: slug } = await params;
  const { akteur } = await requireWikiZugang(bereichPfad(slug));
  const db = getDb();
  const bereich = (() => {
    try {
      return bereichLesen(db, akteur, slug);
    } catch (e) {
      if (e instanceof WikiFehler) return null;
      throw e;
    }
  })();
  if (!bereich) notFound();
  if (bereich.slug !== slug) redirect(bereichPfad(bereich.slug)); // frühere Adresse des Bereichs
  const seiten = flach(seitenbaum(db, akteur, bereich.id));

  return (
    <Seite typ="formular">
      <div className={s.einblenden}>
        <header className={s.artikelKopf}>
          <h1 className={s.titel}>{bereich.name}</h1>
          <BereichAktionen bereichId={bereich.id} bereichSlug={bereich.slug} darfSchreiben={bereich.darfSchreiben} />
        </header>
        <div className={s.meta}>
          <span>{seiten.length === 1 ? "1 Seite" : `${seiten.length} Seiten`}</span>
          {bereich.freigabeAktiv && (<><span className={s.trenn}>·</span><span>Freigabelink aktiv</span></>)}
        </div>
        {seiten.length === 0 ? (
          <Ruhezustand figur="wiki" titel="Keine Seiten" groesse="klein" />
        ) : (
          <ul className={s.seitenliste} data-testid="wiki-seitenliste">
            {seiten.map(({ knoten, tiefe }) => (
              <li key={knoten.id}>
                <Link href={seitePfad(bereich.slug, knoten.slug)} style={{ paddingInlineStart: 4 + tiefe * 18 }}>
                  <span>{knoten.titel}</span>
                  <span className={s.neben}>{wann(knoten.geaendertAm)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Seite>
  );
}
