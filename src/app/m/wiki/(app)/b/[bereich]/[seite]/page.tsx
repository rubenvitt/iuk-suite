import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../../_db/client";
import { wann } from "../../../../_lib/anzeige";
import { flach } from "../../../../_lib/baum";
import { gliederung, MarkdownInhalt, parseMarkdown } from "../../../../_lib/markdown";
import { seitePfad } from "../../../../_lib/pfade";
import { WikiFehler } from "../../../../_lib/typen";
import { dateienDerSeite, revisionenLesen, seiteNachSlug, seitenbaum, verweisLink, type SeiteMitPfad } from "../../../../_lib/vorgaenge";
import { requireWikiZugang } from "../../../../_lib/zugang";
import { Dateien } from "../../../../_ui/Dateien";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import s from "../../../../_ui/wiki.module.css";

/**
 * Eine Seite lesen (Entwurf „Lesen"): Pfad, Titel, Aktionen, Meta, der Markdown als Server-HTML, die Unterseiten und
 * das Inhaltsverzeichnis (ab genug Breite rechts, sonst eingeklappt über dem Text). Was die Person nicht lesen darf, ist 404 (die Vorgänge verraten
 * nicht, ob es die Seite gibt).
 */
export default async function SeiteLesen({ params }: { params: Promise<{ bereich: string; seite: string }> }) {
  const { bereich: bereichSlug, seite: seitenSlug } = await params;
  const { akteur } = await requireWikiZugang(seitePfad(bereichSlug, seitenSlug));
  const db = getDb();
  const gelesen = ((): SeiteMitPfad | null => {
    try {
      return seiteNachSlug(db, akteur, bereichSlug, seitenSlug);
    } catch (e) {
      if (e instanceof WikiFehler) return null;
      throw e;
    }
  })();
  if (!gelesen) notFound();
  const { seite, bereich, pfad } = gelesen;
  if (bereich.slug !== bereichSlug) redirect(seitePfad(bereich.slug, seite.slug)); // frühere Adresse des Bereichs
  const revisionen = revisionenLesen(db, akteur, seite.id);
  const dateien = bereich.darfSchreiben ? dateienDerSeite(db, akteur, seite.id) : [];
  const kinder = flach(seitenbaum(db, akteur, bereich.id)).find((e) => e.knoten.id === seite.id)?.knoten.kinder ?? [];
  const bloecke = parseMarkdown(seite.inhalt);
  const toc = gliederung(bloecke);
  const tocLinks = toc.map((t) => <a key={t.id} href={`#${t.id}`} className={t.stufe === 2 ? s.toc2 : t.stufe === 3 ? s.toc3 : undefined}>{t.titel}</a>);

  return (
    <Seite typ="formular">
      <div className={s.lesenHuelle}>
        <div className={s.lesen}>
          <article key={seite.id} className={s.einblenden} data-testid="wiki-artikel">
            <SeitenKopf
              seite={{ id: seite.id, titel: seite.titel, slug: seite.slug, revision: seite.revision, elternId: seite.elternId }}
              bereich={{ id: bereich.id, name: bereich.name, slug: bereich.slug, darfSchreiben: bereich.darfSchreiben }}
              pfad={pfad.map((p) => ({ titel: p.titel, slug: p.slug }))}
              meta={[seite.geaendertVonName, wann(seite.geaendertAm)].filter((m): m is string => !!m)}
              revisionen={revisionen}
            />
            {toc.length > 1 && (
              <details className={s.tocSchmal}>
                <summary>Auf dieser Seite</summary>
                <nav aria-label="Auf dieser Seite">{tocLinks}</nav>
              </details>
            )}
            {seite.inhalt.trim() ? <MarkdownInhalt bloecke={bloecke} seitenLink={verweisLink(db, akteur, seite)} /> : <p className={s.leerInhalt}>Diese Seite ist noch leer.</p>}
            {dateien.length > 0 && <Dateien bereichId={bereich.id} dateien={dateien} imText={dateien.filter((d) => seite.inhalt.includes(d.pfad)).map((d) => d.id)} />}
            {kinder.length > 0 && (
              <section className={s.unterseiten} aria-label="Unterseiten">
                <div className={s.unterseitenKopf}>Unterseiten</div>
                <ul className={s.seitenliste}>
                  {kinder.map((k) => (
                    <li key={k.id}>
                      <Link href={seitePfad(bereich.slug, k.slug)}>
                        <span>{k.titel}</span>
                        <span className={s.neben}>{wann(k.geaendertAm)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </article>
          {toc.length > 1 && (
            <nav className={s.toc} aria-label="Auf dieser Seite">
              <div className={s.tocKopf}>Auf dieser Seite</div>
              {tocLinks}
            </nav>
          )}
        </div>
      </div>
    </Seite>
  );
}
