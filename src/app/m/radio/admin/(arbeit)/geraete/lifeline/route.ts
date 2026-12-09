import { auditActor, auditDelivery, auditDenied } from "@/core/audit/server";
import { xlsxAntwort } from "@/core/export/server";
import { bereitgestellteFahrzeuge } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { getDb } from "../../../../_db/client";
import { radioHostOderNull } from "../../../../_lib/host";
import { istRadioAdmin, viewerOderNull } from "../../../../_lib/zugang";
import { geraeteFuerExport } from "../../../../_lib/lesepfade/geraete";
import { LIFELINE_DATEINAME, lifelineBlatt, lifelineZeilen } from "../../../../_lib/lifelineFahrzeuge";

/**
 * IDA-417 — die Fahrzeuge für Lifeline Hub (`_lib/lifelineFahrzeuge.ts`). Riegel und Recht 1:1 wie der
 * Geräte-Export daneben (`geraete/export/route.ts`): erst der Host, dann `istRadioAdmin`, beides als
 * leere 404.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (radioHostOderNull(request.headers) === null) {
    return new Response(null, { status: 404 });
  }
  const viewer = await viewerOderNull();
  if (!istRadioAdmin(viewer)) {
    auditDenied("radio", auditActor(viewer));
    return new Response(null, { status: 404 });
  }
  return auditDelivery("radio", "export", "device_collection", auditActor(viewer), async (target) => {
    target("lifeline-fahrzeuge");
    const zeilen = lifelineZeilen(bereitgestellteFahrzeuge().fahrzeuge, geraeteFuerExport(getDb()));
    return xlsxAntwort(LIFELINE_DATEINAME, [lifelineBlatt(zeilen)]);
  });
}
