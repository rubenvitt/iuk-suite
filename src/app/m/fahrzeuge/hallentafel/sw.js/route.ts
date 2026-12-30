import { istFahrzeugeHost } from "../../_lib/host";
import { HALLENTAFEL_SW } from "../../_lib/halle/swQuelle";
import { TAFEL_PFAD } from "../../_lib/halle/kopie";

/**
 * Der Service Worker der Hallentafel, äußerer Pfad `/hallentafel/sw.js`. `service-worker-allowed`, weil sein Bereich
 * sonst erst bei `/hallentafel/` begänne und die Tafel selbst (`/hallentafel?k=…`) nicht dazugehörte.
 */
export function GET(req: Request): Response {
  if (!istFahrzeugeHost(req.headers)) return new Response(null, { status: 404 });
  return new Response(HALLENTAFEL_SW, {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "service-worker-allowed": TAFEL_PFAD },
  });
}
