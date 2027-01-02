import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { bzAkkuKennzahlGesamt, bzGeraeteUebersicht, faecherJeEinheit, lagerortOptionen } from "../../../_lib/lesepfade/bz";
import { wartungsstand, type Wartungsstand } from "../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { DingListe } from "../geraete/DingListe";
import { bzDinge } from "../geraete/dinge";
import { NeuBzGeraet } from "./NeuBzGeraet";

export const dynamic = "force-dynamic";

export function bzSeitenInhalt(db: DB, jetzt: Date, wartung: Wartungsstand | null = null): ReactNode {
  const akku = bzAkkuKennzahlGesamt(db).tageDurchschnitt;
  return (
    <>
      <SeitenKopf titel="Blutzucker" {...(akku === null ? {} : { beschreibung: `Ein Akku hält im Schnitt ${Math.round(akku)} Tage` })} />
      <DingListe
        art="bz" zeilen={bzDinge(bzGeraeteUebersicht(db, jetzt), wartung?.offen)} scannen="/verwaltung/bz/scan"
        neu={<NeuBzGeraet lagerorte={lagerortOptionen(db)} faecher={faecherJeEinheit(db)} />}
      />
    </>
  );
}

export default async function BzSeite() {
  await requireLagerbuchAdmin();
  return bzSeitenInhalt(getDb(), new Date(), wartungsstand("bz"));
}

export const metadata = { title: "Blutzucker" };
