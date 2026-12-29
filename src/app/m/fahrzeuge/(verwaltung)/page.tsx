import { headers } from "next/headers";
import { getDb } from "../_db/client";
import { heute } from "../_lib/akte/heute";
import { listeFahrzeuge } from "../_lib/daten";
import { requireFahrzeugeHost } from "../_lib/host";
import { aufgaben } from "../_lib/technik/fuhrpark";
import { darfFahrzeugeVerwalten, requireFahrzeugeZugang, vorbelegterName } from "../_lib/zugang";
import { FahrzeugVerwaltung } from "../_ui/FahrzeugVerwaltung";

export const dynamic = "force-dynamic";

/** Die Fahrzeugliste, für die Verwaltung mit den Aufgaben des Fuhrparks darüber. Die Riegel stehen hier noch einmal: eine Route Group ist keine Sicherheitsgrenze. */
export default async function FahrzeugeSeite() {
  requireFahrzeugeHost(await headers());
  const viewer = await requireFahrzeugeZugang();
  const darfVerwalten = darfFahrzeugeVerwalten(viewer.groups);
  return (
    <FahrzeugVerwaltung
      liste={listeFahrzeuge(getDb())} darfVerwalten={darfVerwalten} name={vorbelegterName(viewer)}
      aufgaben={darfVerwalten ? aufgaben(getDb(), heute()) : []}
    />
  );
}
