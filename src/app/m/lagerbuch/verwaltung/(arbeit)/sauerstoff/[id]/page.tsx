import { Button } from "antd";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, type DB } from "../../../../_db/client";
import { o2VerfallText } from "../../../../_lib/format";
import { lagerorteFuerFlaschen, o2FlascheDetail } from "../../../../_lib/lesepfade/o2";
import { fmtTs } from "../../../../_lib/zeit";
import { aktenAdresse, UNBESTAETIGT, wartungsstand, type Wartungsstand } from "../../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";
import { Dienst } from "../../../../_ui/Dienst";
import { Abschnitt } from "../../../../_ui/fachblatt/Liste";
import f from "../../../../_ui/fachblatt/fachblatt.module.css";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { Messungen } from "./Messungen";
import { MessungForm } from "./MessungForm";
import { ReferenzFelder } from "./ReferenzFelder";

export const dynamic = "force-dynamic";

export function o2FlascheInhalt(db: DB, id: string, wartung: Wartungsstand | null = null): ReactNode {
  const detail = o2FlascheDetail(db, id);
  if (!detail) notFound();
  const { flasche, status, verfallStatus, verlauf } = detail;
  const akte = aktenAdresse(wartung?.akten.get(id));
  const tun = [
    flasche.aktiv ? null : "außer Dienst",
    verlauf[0] ? `${verlauf[0].druckBar} bar${status ? `, ${status.prozent} % voll` : ""}` : "noch nicht gemessen",
    status?.wechseln ? "wechseln" : null,
    verfallStatus && verfallStatus.ampel !== "gruen" && flasche.verfall ? o2VerfallText(verfallStatus, flasche.verfall) : null,
    wartung?.offen.has(id) ? UNBESTAETIGT : null,
  ].filter(Boolean).join(", ");

  return (
    <>
      <SeitenKopf
        titel={flasche.name}
        beschreibung={tun}
        zurueck={{ titel: "Sauerstoff", href: "/verwaltung/sauerstoff" }}
        aktionen={<>
          {akte ? <Button href={akte}>Zur Wartungsakte</Button> : null}
          <Dienst art="o2Flasche" id={flasche.id} name={flasche.name} aktiv={flasche.aktiv} />
        </>}
      />
      <div className={f.paar}>
        <div>
          <Abschnitt titel="Neue Messung"><MessungForm flascheId={flasche.id} /></Abschnitt>
          <ReferenzFelder
            key={flasche.id}
            id={flasche.id}
            name={flasche.name}
            lagerortId={flasche.lagerortId}
            groesseLiter={flasche.groesseLiter}
            nennfuelldruckBar={flasche.nennfuelldruckBar}
            wechselAbProzent={flasche.wechselAbProzent}
            fachLabel={flasche.fachLabel}
            verfall={flasche.verfall}
            lagerorte={lagerorteFuerFlaschen(db)}
          />
        </div>
        <Messungen
          zeilen={verlauf.map((m) => ({
            id: m.id, wann: fmtTs(m.ts), druckBar: m.druckBar, ausCheck: m.ausCheck, wer: m.wer, kommentar: m.kommentar,
          }))}
        />
      </div>
    </>
  );
}

export default async function SauerstoffFlaschePage({ params }: { params: Promise<{ id: string }> }) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return o2FlascheInhalt(getDb(), id, wartungsstand("sauerstoff"));
}

export const metadata = { title: "Sauerstoffflasche" };
