import { notFound, redirect } from "next/navigation";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { flach } from "../../_lib/baum";
import { neuPfad } from "../../_lib/appPfade";
import { bereichPfad } from "../../_lib/pfade";
import { WikiFehler, type BereichDTO } from "../../_lib/typen";
import { bereichLesen, seitenbaum, verweisziele } from "../../_lib/vorgaenge";
import { requireWikiZugang } from "../../_lib/zugang";
import { Editor } from "../../_ui/Editor";

type Suche = Promise<{ bereich?: string | string[]; eltern?: string | string[] }>;
const eins = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Eine neue Seite in einem Bereich, auf oberster Ebene oder unter `eltern`. Die Elternseite muss im Bereich liegen
 * (sonst oberste Ebene); Bereich und Schreibrecht prüft die Action beim Speichern noch einmal.
 */
export default async function NeueSeite({ searchParams }: { searchParams: Suche }) {
  const suche = await searchParams;
  const slug = eins(suche.bereich);
  const elternId = eins(suche.eltern);
  const { akteur } = await requireWikiZugang(neuPfad(slug, elternId || null));
  const db = getDb();
  const bereich = ((): BereichDTO | null => {
    try {
      return slug ? bereichLesen(db, akteur, slug) : null;
    } catch (e) {
      if (e instanceof WikiFehler) return null;
      throw e;
    }
  })();
  if (!bereich) notFound();
  if (!bereich.darfSchreiben) redirect(bereichPfad(bereich.slug));
  const eltern = elternId ? flach(seitenbaum(db, akteur, bereich.id)).find((e) => e.knoten.id === elternId)?.knoten : undefined;

  return (
    <Seite typ="werkzeug">
      <Editor
        key={`${bereich.id}:${eltern?.id ?? ""}`}
        bereich={{ id: bereich.id, name: bereich.name, slug: bereich.slug }}
        eltern={eltern ? { id: eltern.id, titel: eltern.titel } : null}
        ziele={verweisziele(db, akteur, bereich.id)}
      />
    </Seite>
  );
}
