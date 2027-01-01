import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { vorlagenKarten } from "../../../_lib/lesepfade/karten";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { Uebersicht } from "../../../_ui/fachblatt/Uebersicht";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { NeuTemplate } from "./NeuTemplate";

export const dynamic = "force-dynamic";

export function vorlagenInhalt(db: DB): ReactNode {
  return (
    <>
      <SeitenKopf titel="Vorlagen" aktionen={<NeuTemplate />} />
      <Uebersicht karten={vorlagenKarten(db)} suchen="Suchen" nichts="Noch keine Vorlage" ausser="Nicht mehr in Gebrauch" />
    </>
  );
}

export default async function VorlagenSeite() {
  await requireLagerbuchAdmin();
  return vorlagenInhalt(getDb());
}

export const metadata = { title: "Vorlagen" };
