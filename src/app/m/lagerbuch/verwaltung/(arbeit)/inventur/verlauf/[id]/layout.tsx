import { notFound } from "next/navigation";
import { getDb } from "../../../../../_db/client";
import { detailVorhanden } from "../../../../../_lib/lesepfade/vorhanden";
import { requireLagerbuchAdmin } from "../../../../../_lib/zugang";

/**
 * DRK-480 — der 404 VOR der Ladegrenze dieses Segments. Unter der
 * `loading.tsx` kaeme das `notFound()` der Seite als HTTP 200 an (Falle 23,
 * `CLAUDE.md`); ein Layout rendert oberhalb der Grenze. Warum genau diese
 * Pruefung und nur sie: `_lib/lesepfade/vorhanden.ts`. Der Riegel
 * davor gehoert dazu: das `(arbeit)`-Layout laeuft nicht immer mit (IDA-505).
 */
export default async function InventurlaufVorhanden({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  if (!detailVorhanden(getDb(), "inventurlauf", id)) notFound();
  return children;
}
