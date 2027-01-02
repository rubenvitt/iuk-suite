import { getDb } from "../../../_db/client";
import type { Leser } from "../../../_lib/lesepfade/bestand";
import { lagerortOptionen } from "../../../_lib/lesepfade/bz";
import { geraeteUebersicht } from "../../../_lib/lesepfade/geraete";
import { wartungsstand, type Wartungsstand } from "../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { DingListe } from "./DingListe";
import { geraetDinge } from "./dinge";
import { NeuGeraet } from "./NeuGeraet";

export const dynamic = "force-dynamic";

export function geraeteSeitenInhalt(db: Leser, jetzt: Date = new Date(), wartung: Wartungsstand | null = null) {
  return (
    <>
      <SeitenKopf titel="Geräte" />
      <DingListe
        art="geraete" zeilen={geraetDinge(geraeteUebersicht(db, jetzt), wartung?.offen)} scannen="/verwaltung/geraete/scan"
        neu={<NeuGeraet lagerorte={lagerortOptionen(db)} />}
      />
    </>
  );
}

export default async function GeraeteSeite() {
  await requireLagerbuchAdmin();
  return geraeteSeitenInhalt(getDb(), new Date(), wartungsstand("geraete"));
}

export const metadata = { title: "Geräte" };
