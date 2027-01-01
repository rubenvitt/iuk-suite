import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { ablaufListe } from "../../../_lib/lesepfade/ablauf";
import { lagerAus, lagerListe } from "../../../_lib/lesepfade/lager";
import { einWert } from "../../../_lib/suchparameter";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { LagerKopf } from "../LagerKopf";
import { AblaufListe } from "./AblaufListe";

export const dynamic = "force-dynamic";

export function verfallSeitenInhalt(db: DB, jetzt: Date, lagerParam?: string): ReactNode {
  const lager = lagerAus(db, lagerParam) ?? lagerListe(db)[0]!;
  return (
    <>
      <LagerKopf db={db} ort={lager.id} ansicht="ablauf" jetzt={jetzt} />
      <AblaufListe key={lager.id} zeilen={ablaufListe(db, lager.id, jetzt)} lagerId={lager.id} />
    </>
  );
}

export default async function VerfallSeite({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireLagerbuchAdmin();
  return verfallSeitenInhalt(getDb(), new Date(), einWert((await searchParams).lager));
}

export const metadata = { title: "Verfall" };
