import { headers } from "next/headers";
import { requireAbstimmenHost } from "../../../_lib/host";
import { verwaltbareUmfrageOder404 } from "../../../_lib/umfrage/seite";
import { requireAbstimmenZugang } from "../../../_lib/zugang";

/**
 * Zugang und Besitz OBERHALB jeder künftigen `loading.tsx` (Falle 23): unter einer Ladegrenze wäre ein
 * `notFound()` der Seite ein HTTP 200. Die Seite prüft noch einmal — eine Route Group ist keine Grenze.
 */
export default async function UmfrageLayout({ children, params }: { children: React.ReactNode; params: Promise<{ umfrageId: string }> }) {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  verwaltbareUmfrageOder404(viewer, (await params).umfrageId);
  return children;
}
