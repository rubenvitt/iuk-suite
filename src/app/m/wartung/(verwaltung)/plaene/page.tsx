import { getDb } from "../../_db/client";
import { ladeArten, ladePruefarten } from "../../_lib/daten";
import { heute } from "../../_lib/heute";
import { requireVerwalter } from "../../_lib/zugang";
import { Plaene } from "../../_ui/Plaene";

export const dynamic = "force-dynamic";

/** Die Wartungspläne (IDA-520), für alle Gruppen; pflegen darf sie jeder Verwalter. */
export default async function PlaeneSeite() {
  await requireVerwalter();
  const db = getDb();
  return <Plaene plaene={ladeArten(db)} katalog={ladePruefarten(db)} heute={heute()} />;
}

export const metadata = { title: "Wartungspläne" };
