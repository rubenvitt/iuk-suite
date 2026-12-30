import { notFound, redirect } from "next/navigation";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../../../_db/client";
import { bearbeitenPfad } from "../../../../../_lib/appPfade";
import { seitePfad } from "../../../../../_lib/pfade";
import { WikiFehler } from "../../../../../_lib/typen";
import { seiteNachSlug, verweisziele, type SeiteMitPfad } from "../../../../../_lib/vorgaenge";
import { requireWikiZugang } from "../../../../../_lib/zugang";
import { Editor } from "../../../../../_ui/Editor";

/** Eine Seite bearbeiten. Wer hier nur lesen darf, landet auf der Seite selbst; gespeichert wird über die Action. */
export default async function SeiteBearbeiten({ params }: { params: Promise<{ bereich: string; seite: string }> }) {
  const { bereich: bereichSlug, seite: seitenSlug } = await params;
  const { akteur } = await requireWikiZugang(bearbeitenPfad(bereichSlug, seitenSlug));
  const gelesen = ((): SeiteMitPfad | null => {
    try {
      return seiteNachSlug(getDb(), akteur, bereichSlug, seitenSlug);
    } catch (e) {
      if (e instanceof WikiFehler) return null;
      throw e;
    }
  })();
  if (!gelesen) notFound();
  const { seite, bereich, pfad } = gelesen;
  if (bereich.slug !== bereichSlug) redirect(bearbeitenPfad(bereich.slug, seite.slug)); // frühere Adresse des Bereichs
  if (!bereich.darfSchreiben) redirect(seitePfad(bereich.slug, seite.slug));
  const eltern = pfad.at(-1);

  return (
    <Seite typ="werkzeug">
      <Editor
        key={`${seite.id}:${seite.revision}`}
        bereich={{ id: bereich.id, name: bereich.name, slug: bereich.slug }}
        seite={{ id: seite.id, titel: seite.titel, slug: seite.slug, inhalt: seite.inhalt, revision: seite.revision }}
        eltern={eltern ? { id: eltern.id, titel: eltern.titel } : null}
        ziele={verweisziele(getDb(), akteur, bereich.id)}
      />
    </Seite>
  );
}
