import { headers } from "next/headers";
import { getDb } from "../../_db/client";
import { requireFahrzeugeHost } from "../../_lib/host";
import { requireFahrzeugeZugang } from "../../_lib/zugang";
import { HallentafelAnsicht } from "../../_ui/halle/HallentafelAnsicht";

export const dynamic = "force-dynamic";

/**
 * Die Hallentafel (IDA-299), äußerer Pfad `/halle`. Nur lesend. Gerechnet wird bei jedem Abruf neu; die
 * Seite holt sich selbst etwa jede Minute frisch (`HallenUhr`), so wechselt auch der Tag ohne Zutun.
 */
export default async function HallentafelSeite({ searchParams }: { searchParams: Promise<{ standort?: string | string[]; halle?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  await requireFahrzeugeZugang();
  const { standort, halle } = await searchParams;
  return <HallentafelAnsicht db={getDb()} pfad="/halle" standort={standort} halle={halle} zurueck />;
}

export const metadata = { title: "Hallentafel" };
