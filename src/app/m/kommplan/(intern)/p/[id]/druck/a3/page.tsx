import { headers } from "next/headers";
import { DruckTitel } from "@/core/druck/DruckTitel";
import { druckTitel } from "@/core/druck/titel";
import { getDb } from "@/app/m/kommplan/_db/client";
import { leseAuswahl } from "@/app/m/kommplan/_lib/plan/ausblenden";
import { interneDruckdaten } from "@/app/m/kommplan/_lib/druckdaten";
import { requireKommplanHost } from "@/app/m/kommplan/_lib/host";
import { ladePlanFuerOder404 } from "@/app/m/kommplan/_lib/plaene";
import { personAus, requireKommplanZugang } from "@/app/m/kommplan/_lib/zugang";
import { Druckseite } from "@/app/m/kommplan/_ui/druck/Druckseite";
import { ZEICHENSCHRIFT } from "@/app/m/kommplan/_ui/schrift";

export const dynamic = "force-dynamic";

/**
 * DRUCK A3 QUER (Spec §8.1; Falle 18: eigene Route, Phase 5, Entscheidung 13). Host, Zugang und das 404 des Plans prüfen `(intern)/layout.tsx`,
 * `(intern)/p/[id]/layout.tsx` UND diese Seite; archiviert bleibt druckbar (Phase 4, Entscheidung 10).
 */
export default async function DruckA3({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ export?: string | string[]; aus?: string | string[] }>;
}) {
  requireKommplanHost(await headers());
  const viewer = await requireKommplanZugang();
  const { id } = await params;
  const abfrage = await searchParams;
  const db = getDb();
  const { plan, rechte } = ladePlanFuerOder404(db, id, personAus(viewer));
  return <><DruckTitel titel={druckTitel(["Kommunikationsplan", plan.titel])} /><Druckseite schrift={{ familie: ZEICHENSCHRIFT.style.fontFamily, klasse: ZEICHENSCHRIFT.className }} daten={await interneDruckdaten(db, plan, rechte.verwalten, "a3-quer", new Date().getTime(), undefined, plan.inhalt ? leseAuswahl(abfrage.aus, plan.inhalt) : [])}
    automatisch={abfrage.export !== "svg" && abfrage.aus === undefined} /></>;
}

export const metadata = { title: "Druck A3" };
