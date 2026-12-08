import { qrPng } from "@/core/qr";
import { getDb } from "../../../_db/client";
import { umfragePerGeheimnis } from "../../../_lib/umfrage/abfragen";
import { umfrageLink } from "../../../_lib/umfrage/link";
import { linkBasisAus } from "../../../_lib/wahl/seite";

/**
 * Der QR-Code der Umfrage (Teilen in der Verwaltung, zum Weiterschicken). Ein unbekanntes Geheimnis ist ein
 * 404, kein Bild. Die Adresse im Code kommt aus den Kopfzeilen (`linkBasisAus`, Vorrang `x-forwarded-host`),
 * nie aus `req.url` — das trägt nach dem Rewrite die interne Adresse. Aus `req.url` nur die Breite `?w=`.
 */
export async function GET(req: Request, { params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  if (!umfragePerGeheimnis(getDb(), geheimnis)) return new Response("Not found", { status: 404 });
  const roh = Number.parseInt(new URL(req.url).searchParams.get("w") ?? "", 10);
  const breite = Number.isFinite(roh) && roh > 0 ? Math.min(roh, 2048) : 512;
  const png = await qrPng(umfrageLink(linkBasisAus(req.headers), geheimnis), { width: breite });
  return new Response(Buffer.from(png), {
    headers: { "content-type": "image/png", "cache-control": "private, max-age=600", "referrer-policy": "no-referrer" },
  });
}
