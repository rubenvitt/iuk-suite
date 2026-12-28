import { auditActor, auditDelivery } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { blatt } from "@/core/export";
import { xlsxAntwort } from "@/core/export/server";
import { getDb } from "../../_db/client";
import { ladeAkten } from "../../_lib/akte/daten";
import { heute } from "../../_lib/akte/heute";
import { EXPORT_BLATT, EXPORT_SPALTEN, exportDateiname, exportZeilen } from "../../_lib/export";
import { istFahrzeugeHost } from "../../_lib/host";
import { hatFahrzeugeZugang } from "../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * Die Fahrzeugliste als Excel-Mappe (IDA-488): alle Fahrzeuge der Verwaltung, auch die außer Dienst, mit Technik
 * und nächsten Terminen. Lesen darf jede Person mit Zugang — dieselbe Grenze wie Liste und Akte.
 *
 * Route Handler, weil nur er `Content-Disposition` setzen kann (`core/export/server.ts`). Riegel inline wie in
 * den anderen Export-Routen: falscher Host, keine Sitzung oder kein Zugang ergeben 404, nie einen Hinweis darauf,
 * dass es die Liste gibt.
 */
export async function GET(req: Request) {
  if (!istFahrzeugeHost(req.headers)) return new Response(null, { status: 404 });
  const viewer = (await auth())?.user;
  // Die Abweisung ohne Gruppe protokolliert schon die Middleware (`requiresAuth`, `canAccess`).
  if (!viewer || !hatFahrzeugeZugang(viewer.groups)) return new Response(null, { status: 404 });
  return auditDelivery("fahrzeuge", "export", "vehicle_collection", auditActor(viewer), async (target) => {
    target("fahrzeuge");
    const zeilen = exportZeilen(ladeAkten(getDb(), { mitInaktiven: true }), heute());
    return xlsxAntwort(exportDateiname(new Date()), [blatt(EXPORT_BLATT, EXPORT_SPALTEN, zeilen)]);
  });
}
