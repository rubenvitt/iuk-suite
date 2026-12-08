import { headers } from "next/headers";
import { DruckTitel } from "@/core/druck/DruckTitel";
import { druckTitel } from "@/core/druck/titel";
import { qrSvg } from "@/core/qr";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { requireAbstimmenHost } from "../../../../_lib/host";
import { umfrageLink } from "../../../../_lib/umfrage/link";
import { verwaltbareUmfrageOder404 } from "../../../../_lib/umfrage/seite";
import { linkBasisAus } from "../../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../../_lib/zugang";
import { DruckKnopf } from "../../../../_ui/DruckKnopf";
import s from "./aushang.module.css";

export const dynamic = "force-dynamic";

/**
 * DER AUSHANG EINER UMFRAGE — ein A4-Blatt mit Titel, QR-Code und Adresse (wie der Dienstabend-Aushang). Das
 * Layout hält Host und Modulzugang; den BESITZ prüft diese Seite selbst aus der Datenbank
 * (`verwaltbareUmfrageOder404`, IDOR): das Blatt zeigt das Geheimnis.
 *
 * Der QR-Code trägt die öffentliche Adresse aus den Kopfzeilen (`linkBasisAus` über `resolveHost`), nie aus
 * `req.url`. Inline-SVG statt der PNG-Route: scharf in jeder Druckgröße.
 *
 * KEINE ERGEBNISSE auf dem Blatt: der Aushang ist die Einladung, nicht der Bericht.
 */
export default async function Aushang({ params }: { params: Promise<{ umfrageId: string }> }) {
  const kopf = await headers();
  requireAbstimmenHost(kopf);
  const viewer = await requireAbstimmenZugang();
  const u = verwaltbareUmfrageOder404(viewer, (await params).umfrageId);
  const url = umfrageLink(linkBasisAus(kopf), u.geheimnis);
  const qr = await qrSvg(url);
  const fragen = u.fragen.filter((f) => f.art !== "abschnitt").length;
  const hinweis =
    u.status === "entwurf"
      ? "Die Umfrage ist noch ein Entwurf: wer jetzt scannt, sieht nur „Diese Umfrage ist noch nicht freigegeben.“"
      : u.status === "geschlossen"
        ? "Die Umfrage ist beendet: wer jetzt scannt, sieht nur „Diese Umfrage ist beendet.“"
        : "A4 hoch, ein Blatt.";

  return (
    <>
      <DruckTitel titel={druckTitel(["Aushang Umfrage", u.titel])} />
      <div className={s.druckweg}>
        <Seitenkopf titel="Aushang drucken" zurueck={{ titel: u.titel, href: `/umfragen/${u.id}` }} beschreibung={hinweis} aktionen={<DruckKnopf />} />
      </div>
      <div className={s.bogen}>
        <article className={s.blatt} data-rolle="aushang">
          {/* Eine der zwei Stellen mit Suite-Rot: 3px-Fahne, nie Fläche. */}
          <div className={s.fahne} aria-hidden="true" />
          <p className={s.kicker}>Umfrage</p>
          <h1 className={s.titel}>{u.titel}</h1>
          {u.einleitung.trim() && <p className={s.einleitung}>{u.einleitung}</p>}
          <div className={s.qr} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className={s.url}>{url}</p>
          <p className={s.zeile}>
            Anonym · {fragen === 1 ? "1 Frage" : `${fragen} Fragen`} · mit dem Handy scannen
          </p>
          <footer className={s.fuss}>
            <span>Keine Anmeldung nötig.</span>
            {/* Die zweite Stelle mit Rot: das Wortzeichen. */}
            <span className={s.wortzeichen}>Einsatzbereit</span>
          </footer>
        </article>
      </div>
    </>
  );
}

export const metadata = { title: "Aushang drucken" };
