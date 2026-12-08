import { headers } from "next/headers";
import { DruckTitel } from "@/core/druck/DruckTitel";
import { druckTitel } from "@/core/druck/titel";
import { qrSvg } from "@/core/qr";
import { resolveHost } from "@/core/routing";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { getDb } from "../../../../_db/client";
import { requireAbstimmenHost } from "../../../../_lib/host";
import { lesbareCodes } from "../../../../_lib/wahl/abfragen";
import { codeLink } from "../../../../_lib/wahl/oberflaeche";
import { linkBasisAus, verwaltbareWahlOder404 } from "../../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../../_lib/zugang";
import { DruckKnopf } from "../../../../_ui/DruckKnopf";
import s from "./zettel.module.css";

export const dynamic = "force-dynamic";

const JE_BLATT = 8;

/**
 * Zettel zum Ausschneiden: je freiem Code eine Karte mit Wahltitel, QR, Code und dem Satz „Diese Karte gilt
 * für eine Stimme.“ Benutzte und ungültige Codes haben keinen Klartext mehr und fehlen hier.
 */
export default async function Zettel({ params }: { params: Promise<{ wahlId: string }> }) {
  const kopf = await headers();
  requireAbstimmenHost(kopf);
  const viewer = await requireAbstimmenZugang();
  const w = verwaltbareWahlOder404(viewer, (await params).wahlId);
  const basis = linkBasisAus(kopf);
  const host = resolveHost(kopf);
  const frei = (await lesbareCodes(getDb(), w.id)).flatMap((c) => (c.code ? [{ nummer: c.nummer, code: c.code }] : []));
  const karten = await Promise.all(frei.map(async (c) => ({ ...c, qr: await qrSvg(codeLink(basis, c.code)) })));
  const blaetter = Array.from({ length: Math.ceil(karten.length / JE_BLATT) }, (_, i) => karten.slice(i * JE_BLATT, (i + 1) * JE_BLATT));

  return (
    <>
      <DruckTitel titel={druckTitel(["Wahlcodes", w.titel])} />
      <div className={s.druckweg}>
        <Seitenkopf titel="Zettel drucken" zurueck={{ titel: w.titel, href: `/wahlen/${w.id}` }}
          beschreibung={karten.length === 1 ? "1 Zettel, A4 mit Schnittlinien." : `${karten.length} Zettel, 8 je A4-Seite mit Schnittlinien.`}
          aktionen={karten.length ? <DruckKnopf /> : undefined} />
        {karten.length === 0 ? <p>Es gibt keine freien Codes zum Drucken.</p> : null}
      </div>
      <div className={s.bogen}>
        {blaetter.map((blatt, i) => (
          <div key={i} className={s.blatt}>
            {blatt.map((k) => (
              <div key={k.nummer} className={s.karte} data-rolle="zettel">
                <div className={s.qr} dangerouslySetInnerHTML={{ __html: k.qr }} />
                <div className={s.text}>
                  <span className={s.titel}>{w.titel}</span>
                  <span className={s.code}>{k.code}</span>
                  <span className={s.satz}>Diese Karte gilt für eine Stimme.</span>
                  <span className={s.klein}>Scannen oder auf {host}/w den Code eintippen.</span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export const metadata = { title: "Zettel drucken" };
