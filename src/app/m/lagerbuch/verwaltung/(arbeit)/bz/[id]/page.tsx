import { Button } from "antd";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, type DB } from "../../../../_db/client";
import {
  bzGeraetDetail, faecherJeEinheit, lagerortOptionen, type BzGeraetDetail, type BzKontrolleZeile,
} from "../../../../_lib/lesepfade/bz";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { fmtTs } from "../../../../_lib/zeit";
import { aktenAdresse, UNBESTAETIGT, wartungsstand, type Wartungsstand } from "../../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";
import { Dienst } from "../../../../_ui/Dienst";
import f from "../../../../_ui/fachblatt/fachblatt.module.css";
import { LinkKnopf } from "../../../../_ui/LinkKnopf";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { BeachtungEditor } from "./BeachtungEditor";
import { Kontrollen, type KontrolleAnzeige } from "./Kontrollen";
import { ReferenzEditor, type BzEditorWerte } from "./ReferenzEditor";

export const dynamic = "force-dynamic";

const zahl = (wert: unknown): number | "?" => (typeof wert === "number" && Number.isFinite(wert) ? wert : "?");

export function kontrollAnzeige(logbuch: BzKontrolleZeile[]): KontrolleAnzeige[] {
  return logbuch.map((k) => ({
    id: k.id, wann: fmtTs(k.ts), bestanden: k.bestanden, wer: k.wer,
    // Der Bereich von damals, nicht der heutige: er hat über „bestanden“ entschieden.
    level1: k.level1Wert === null ? null : {
      wert: k.level1Wert, imBereich: k.level1ImBereich, damals: `${zahl(k.refDamals?.level1Min)}–${zahl(k.refDamals?.level1Max)}`,
    },
    level2: k.level2Wert === null ? null : {
      wert: k.level2Wert, imBereich: k.level2ImBereich, damals: `${zahl(k.refDamals?.level2Min)}–${zahl(k.refDamals?.level2Max)}`,
    },
    verbrauch: `${k.sticks} Sticks, ${k.lanzetten} Lanzetten${k.kompresseVerfall ? `, Kompresse ${k.kompresseVerfall}` : ""}`,
    akku: k.batterieGewechselt, kommentar: k.kommentar,
    storniert: k.storniert === null ? null : `${fmtTs(k.storniert.am)}, ${k.storniert.wer}`,
  }));
}

function editorWerte(
  geraet: BzGeraetDetail["geraet"],
): BzEditorWerte {
  return {
    id: geraet.id,
    name: geraet.name,
    barcode: geraet.barcode,
    hiorgId: geraet.hiorgId,
    lagerortId: geraet.lagerortId,
    fachLabel: geraet.fachLabel,
    streifenLot: geraet.streifenLot,
    level1Label: geraet.level1Label,
    level1Min: geraet.level1Min,
    level1Max: geraet.level1Max,
    level2Label: geraet.level2Label,
    level2Min: geraet.level2Min,
    level2Max: geraet.level2Max,
  };
}

export function bzGeraetInhalt(db: DB, id: string, jetzt: Date, wartung: Wartungsstand | null = null): ReactNode {
  const detail = bzGeraetDetail(db, id, jetzt);
  if (!detail) notFound();
  const { geraet, faelligkeit, akku, logbuch, beachtung } = detail;
  const akte = aktenAdresse(wartung?.akten.get(id));
  return (
    <>
      <SeitenKopf
        titel={geraet.name}
        beschreibung={[
          geraet.aktiv ? null : "außer Dienst",
          faelligkeit.nieGeprueft ? (faelligkeit.nieBestanden ? "noch nie bestanden" : "noch nie geprüft")
            : faelligkeit.faelligAm ? `nächste Kontrolle ${fmtTs(faelligkeit.faelligAm)}` : null,
          akku.tageDurchschnitt === null ? null : `ein Akku hält ${Math.round(akku.tageDurchschnitt)} Tage`,
          wartung?.offen.has(id) ? UNBESTAETIGT : null,
        ].filter(Boolean).join(", ")}
        zurueck={{ titel: "Blutzucker", href: "/verwaltung/bz" }}
        aktionen={(
          <>
            <LinkKnopf primaer href={verwaltungDetailPfad("bz", geraet.id, "kontrolle")}>Kontrolle</LinkKnopf>
            {akte ? <Button href={akte}>Zur Wartungsakte</Button> : null}
            <Dienst art="bzGeraet" id={geraet.id} name={geraet.name} aktiv={geraet.aktiv} />
          </>
        )}
      />
      <div className={f.paar}>
        <div>
          <BeachtungEditor
            geraetId={geraet.id} hinweis={beachtung.hinweis} seitText={beachtung.seit === null ? null : `seit ${fmtTs(beachtung.seit)}`}
          />
          <ReferenzEditor key={geraet.id} geraet={editorWerte(geraet)} lagerorte={lagerortOptionen(db)} faecher={faecherJeEinheit(db)} />
        </div>
        <Kontrollen zeilen={kontrollAnzeige(logbuch)} mehr={detail.logbuchMehrVorhanden} />
      </div>
    </>
  );
}

export default async function BzGeraetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return bzGeraetInhalt(getDb(), id, new Date(), wartungsstand("bz"));
}

export const metadata = { title: "BZ-Gerät" };
