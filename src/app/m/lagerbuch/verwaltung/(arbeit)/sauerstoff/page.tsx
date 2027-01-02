import type { ReactNode } from "react";
import { getDb } from "../../../_db/client";
import type { Leser } from "../../../_lib/lesepfade/bestand";
import { lagerorteFuerFlaschen, o2FlaschenUebersicht } from "../../../_lib/lesepfade/o2";
import { wartungsstand, type Wartungsstand } from "../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { DingListe } from "../geraete/DingListe";
import { o2Dinge } from "../geraete/dinge";
import { NeuFlasche } from "./NeuFlasche";

export const dynamic = "force-dynamic";

export function sauerstoffSeitenInhalt(db: Leser, wartung: Wartungsstand | null = null): ReactNode {
  return (
    <>
      <SeitenKopf titel="Sauerstoff" />
      <DingListe art="sauerstoff" zeilen={o2Dinge(o2FlaschenUebersicht(db), wartung?.offen)} neu={<NeuFlasche lagerorte={lagerorteFuerFlaschen(db)} />} />
    </>
  );
}

export default async function SauerstoffSeite() {
  await requireLagerbuchAdmin();
  return sauerstoffSeitenInhalt(getDb(), wartungsstand("sauerstoff"));
}

export const metadata = { title: "Sauerstoff" };
