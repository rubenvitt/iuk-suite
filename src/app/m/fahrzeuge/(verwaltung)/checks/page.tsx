import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { fahrzeugTitel } from "../../_lib/akte/anzeige";
import { heute } from "../../_lib/akte/heute";
import { listeFahrzeuge } from "../../_lib/daten";
import { requireFahrzeugeHost } from "../../_lib/host";
import { listeChecks } from "../../_lib/technik/daten";
import { checkFilterAus } from "../../_lib/technik/eingabe";
import { requireFahrzeugeZugang } from "../../_lib/zugang";
import { ChecksListe } from "../../_ui/technik/ChecksListe";

export const dynamic = "force-dynamic";

/**
 * Die Check-Historie (IDA-490). Lesen darf, wer Zugang zum Modul hat; die Filter stehen in der Adresse
 * (`/checks?fahrzeug=…` aus der Akte). Erfasst wird ab Etappe 2.
 */
export default async function ChecksSeite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  requireFahrzeugeHost(await headers());
  await requireFahrzeugeZugang();
  const db = getDb();
  const { filter, werte } = checkFilterAus(await searchParams, heute());
  const fahrzeuge = listeFahrzeuge(db).map((f) => ({ value: f.id, label: fahrzeugTitel(f) }));
  return (
    <Seite typ="liste">
      <ChecksListe zeilen={listeChecks(db, filter)} fahrzeuge={fahrzeuge} werte={werte} gefiltert={Object.values(werte).some(Boolean)} />
    </Seite>
  );
}

export const metadata = { title: "Checks" };
