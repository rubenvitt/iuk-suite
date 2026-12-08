import { headers } from "next/headers";
import { requireAbstimmenHost } from "../../../_lib/host";
import { verwaltbareWahlOder404 } from "../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../_lib/zugang";

/**
 * Zugang und Besitz OBERHALB jeder künftigen `loading.tsx` (Falle 23): unter einer Ladegrenze wäre ein
 * `notFound()` der Seite ein HTTP 200. Die Seite prüft noch einmal — eine Route Group ist keine Grenze.
 */
export default async function WahlLayout({ children, params }: { children: React.ReactNode; params: Promise<{ wahlId: string }> }) {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  verwaltbareWahlOder404(viewer, (await params).wahlId);
  return children;
}
