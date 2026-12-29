import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { fahrzeugTitel } from "../../_lib/akte/anzeige";
import { heute } from "../../_lib/akte/heute";
import { listeFahrzeuge } from "../../_lib/daten";
import { requireFahrzeugeHost } from "../../_lib/host";
import { listeMeldungen } from "../../_lib/technik/daten";
import { meldungFilterAus } from "../../_lib/technik/eingabe";
import { requireFahrzeugeZugang } from "../../_lib/zugang";
import { MeldungenListe } from "../../_ui/technik/MeldungenListe";

export const dynamic = "force-dynamic";

/**
 * Die Meldungsliste (IDA-490). Lesen darf, wer Zugang zum Modul hat. Die Filter stehen in der Adresse und
 * werden hier angewandt; ein unbekannter Wert zählt als „alle“. Die Riegel stehen hier noch einmal: eine
 * Route Group ist keine Sicherheitsgrenze.
 */
export default async function MeldungenSeite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  requireFahrzeugeHost(await headers());
  await requireFahrzeugeZugang();
  const db = getDb();
  const { filter, werte } = meldungFilterAus(await searchParams, heute());
  const fahrzeuge = listeFahrzeuge(db).map((f) => ({ value: f.id, label: fahrzeugTitel(f) }));
  return (
    <Seite typ="liste">
      <MeldungenListe zeilen={listeMeldungen(db, filter)} fahrzeuge={fahrzeuge} werte={werte} gefiltert={Object.values(werte).some(Boolean)} />
    </Seite>
  );
}

export const metadata = { title: "Meldungen" };
