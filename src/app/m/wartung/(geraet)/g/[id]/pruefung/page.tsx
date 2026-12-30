import { notFound } from "next/navigation";
import Link from "next/link";
import { pruefungModus } from "../../../../_lib/unterwegs";
import { seitText } from "../../../../_lib/unterwegsText";
import s from "../../../../_ui/wartung.module.css";
import { PruefungAmGeraet } from "../../../../_ui/telefon/PruefungAmGeraet";
import { WartungAmGeraet } from "../../../../_ui/telefon/WartungAmGeraet";
import { WARTUNG_ARTEN, wartungAmGeraet, type WartungArt } from "../../../../_lib/wartungsplan";
import { geraetOder404 } from "../laden";

export const dynamic = "force-dynamic";

/**
 * `?art=wartung|einsatz|rueckkehr` wählt, was gemacht wird (IDA-520); ohne die fällige, und ein alter Link mit einer
 * Kennung zählt wie keine. `?rueckgabe=` legt eine ganz entnommene Kiste zurück (IDA-372) und zählt als ihr Durchzählen.
 * `?von=` nennt die Seite der Verwaltung, von der aus gestartet wurde; dorthin geht es zurück.
 */
export default async function WartungSeite({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ art?: string | string[]; rueckgabe?: string; von?: string | string[] }> }) {
  const { art, rueckgabe, von } = await searchParams;
  const gewuenscht = WARTUNG_ARTEN.find((a) => a === art) ?? null;
  const { g, pruefung, checkliste, unterwegs } = await geraetOder404(params, gewuenscht ? `pruefung?art=${gewuenscht}` : "pruefung", gewuenscht);
  const modus = pruefungModus(unterwegs, rueckgabe);
  const zurueck = modus.art === "rueckgabe" ? modus.id : undefined;
  const lauf = zurueck ? wartungAmGeraet(g.staende, "wartung") : pruefung;
  if (!lauf || checkliste.length === 0) notFound();
  const heim = von === "akte" ? `/geraete/${g.id}` : von === "geraete" ? "/geraete" : von === "uebersicht" ? "/" : `/g/${g.id}`;
  // Eine Kiste, die ganz unterwegs ist, wird nicht durchgezählt, sondern zurückgelegt.
  if (modus.art === "unterwegs") {
    return (
      <div className={s.telefon}>
        <section className={s.karte}>
          <p style={{ margin: "0 0 12px" }} role="status">
            {`Die Kiste ist unterwegs seit ${seitText(modus.seit)} Durchzählen geht, wenn sie zurück ist.`}
          </p>
          <Link href={`/g/${g.id}/pruefung?rueckgabe=${modus.id}`}>Zurücklegen</Link>
        </section>
      </div>
    );
  }
  if (!g.kiste) {
    return (
      <WartungAmGeraet
        geraetId={g.id}
        geraetName={g.name}
        ort={g.ort}
        art={lauf.vorlage.id as WartungArt}
        name={lauf.vorlage.name}
        schritte={checkliste}
        mitStunden={g.stundenPflicht || g.stunden !== null || g.schritte.some((x) => x.an && x.stunden !== null)}
        stundenPflicht={g.stundenPflicht}
        stundenZuletzt={g.stunden}
        anleitung={g.pruefanleitung}
        zurueck={heim}
      />
    );
  }
  return (
    <PruefungAmGeraet
      geraetId={g.id}
      geraetName={g.name}
      art={zurueck ? "wartung" : (lauf.vorlage.id as WartungArt)}
      titel={zurueck ? "Kiste zurücklegen" : lauf.vorlage.name}
      checkliste={checkliste}
      unterwegs={zurueck ? {} : Object.fromEntries(unterwegs.jePosition)}
      anleitung={g.pruefanleitung}
      rueckgabe={zurueck}
      zurueck={heim}
    />
  );
}

export const metadata = { title: "Wartung" };
