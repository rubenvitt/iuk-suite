import type { ReactNode } from "react";
import { getDb } from "../../../_db/client";
import type { Leser } from "../../../_lib/lesepfade/bestand";
import { lagerorteFuerFlaschen, o2FlaschenUebersicht } from "../../../_lib/lesepfade/o2";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { DingListe } from "../geraete/DingListe";
import { o2Dinge } from "../geraete/dinge";
import { NeuFlasche } from "./NeuFlasche";

export const dynamic = "force-dynamic";

export function sauerstoffSeitenInhalt(db: Leser): ReactNode {
  return (
    <>
      <SeitenKopf titel="Sauerstoff" />
      <DingListe art="sauerstoff" zeilen={o2Dinge(o2FlaschenUebersicht(db))} neu={<NeuFlasche lagerorte={lagerorteFuerFlaschen(db)} />} />
    </>
  );
}

export default async function SauerstoffSeite() {
  await requireLagerbuchAdmin();
  return sauerstoffSeitenInhalt(getDb());
}

export const metadata = { title: "Sauerstoff" };
