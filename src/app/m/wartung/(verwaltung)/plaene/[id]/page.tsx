import { notFound } from "next/navigation";
import { getDb } from "../../../_db/client";
import { ladeArten, ladeGeraete, ladePruefarten } from "../../../_lib/daten";
import { idSchema } from "../../../_lib/eingabe";
import { heute } from "../../../_lib/heute";
import { requireVerwalter } from "../../../_lib/zugang";
import { PlanBlatt } from "../../../_ui/PlanBlatt";

export const dynamic = "force-dynamic";

/** Ein Wartungsplan (IDA-520). Die Geräte darüber sind die der eigenen Gruppen, nur deren Akten lassen sich öffnen. */
export default async function PlanSeite({ params }: { params: Promise<{ id: string }> }) {
  const { rechte } = await requireVerwalter();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const db = getDb();
  const tag = heute();
  const plan = ladeArten(db).find((a) => a.id === id);
  if (!plan) notFound();
  const geraete = ladeGeraete(db, { gruppen: rechte.gruppen, heute: tag }).filter((g) => g.artId === id).map((g) => ({ id: g.id, name: g.name }));
  return <PlanBlatt key={id} plan={plan} katalog={ladePruefarten(db)} geraete={geraete} heute={tag} />;
}

export const metadata = { title: "Wartungsplan" };
