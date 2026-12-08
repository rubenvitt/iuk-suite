import { headers } from "next/headers";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { getDb } from "../../../../_db/client";
import { requireAbstimmenHost } from "../../../../_lib/host";
import { antwortenVon } from "../../../../_lib/umfrage/abfragen";
import { werteAus } from "../../../../_lib/umfrage/auswertung";
import { verwaltbareUmfrageOder404 } from "../../../../_lib/umfrage/seite";
import { requireAbstimmenZugang } from "../../../../_lib/zugang";
import { Auswertung } from "../../../../_ui/umfrage/Auswertung";
import a from "../../../../_ui/umfrage/auswertung.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Auswertung" };

/**
 * DIE AUSWERTUNG EINER UMFRAGE. Zugang und Besitz löst die Seite selbst auf (IDOR, aus der Datenbank): das
 * Layout darüber kommt mit der Umfrage-Verwaltung, und eine Seite hängt nie allein an einem Layout. Bewusst
 * keine `loading.tsx` (Falle 23): unter einer Ladegrenze wäre das `notFound()` ein HTTP 200.
 */
export default async function AuswertungSeite({ params }: { params: Promise<{ umfrageId: string }> }) {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  const u = verwaltbareUmfrageOder404(viewer, (await params).umfrageId);
  const antworten = antwortenVon(getDb(), u.id);
  return (
    <Seite typ="uebersicht">
      <Seitenkopf
        titel={u.titel}
        zurueck={{ titel: "Umfrage", href: `/umfragen/${u.id}` }}
        beschreibung="Auswertung"
        aktionen={
          <a className={a.download} href={`/umfragen/${u.id}/export.xlsx`} download>
            <Icons8Ikone name="download" groesse={16} />
            Als Excel herunterladen
          </a>
        }
      />
      <Auswertung fragen={u.fragen} auswertung={werteAus(u.fragen, antworten)} anzahl={antworten.length} />
    </Seite>
  );
}
