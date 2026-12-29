import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { hallen, hallenFahrzeuge, ladePlaene, standorte } from "../../_lib/halle/daten";
import { requireFahrzeugeHost } from "../../_lib/host";
import { darfFahrzeugeVerwalten, requireFahrzeugeZugang } from "../../_lib/zugang";
import { HallenplanSeite } from "../../_ui/halle/HallenplanSeite";

export const dynamic = "force-dynamic";

/**
 * Der Hallenplan (IDA-492). Ansehen darf, wer Zugang zum Modul hat, bearbeiten nur die Verwaltung. Ohne oder mit
 * unbekanntem `?standort=` steht der erste Standort mit einem Grundriss da, sonst der erste
 * überhaupt; `&halle=` wählt unter mehreren Hallen (IDA-497).
 */
export default async function HallenplanPage({ searchParams }: { searchParams: Promise<{ standort?: string | string[]; halle?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  const viewer = await requireFahrzeugeZugang();
  const db = getDb();
  const alle = standorte(db);
  const { standort: wunsch, halle } = await searchParams;
  const standort = alle.find((x) => x === wunsch) ?? hallen(db)[0]?.standort ?? alle[0];
  return (
    <Seite typ="uebersicht">
      {standort === undefined ? <p>Noch keine Fahrzeuge.</p> : (
        <HallenplanSeite
          key={standort} standort={standort} halle={typeof halle === "string" ? halle : undefined} plaene={ladePlaene(db, standort)} fahrzeuge={hallenFahrzeuge(db, standort)} standorte={alle}
          darfVerwalten={darfFahrzeugeVerwalten(viewer.groups)}
        />
      )}
    </Seite>
  );
}

export const metadata = { title: "Hallenplan" };
