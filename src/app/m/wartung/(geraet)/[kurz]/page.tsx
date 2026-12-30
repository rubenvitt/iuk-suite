import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "../../_db/client";
import { geraet } from "../../_db/schema";
import { kurzAus } from "../../_lib/kurz";
import { requireZugang } from "../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * DIE KURZADRESSE (IDA-520): `/ap01` öffnet dasselbe wie der QR-Code von AP 01. Anders als der QR-Code ist sie zu
 * erraten, deshalb nur mit Modulzugang. „/AP 01“ geht auch.
 */
export default async function Kurzadresse({ params }: { params: Promise<{ kurz: string }> }) {
  const roh = (await params).kurz;
  await requireZugang(`/${roh}`);
  let text = roh;
  try { text = decodeURIComponent(roh); } catch { /* bleibt, wie es kam */ }
  const db = getDb();
  const suche = (k: string) => db.select({ id: geraet.id, aktiv: geraet.aktiv }).from(geraet).where(eq(geraet.kurz, k)).get();
  const g = suche(text.toLowerCase()) ?? suche(kurzAus(text));
  if (!g?.aktiv) notFound();
  redirect(`/g/${g.id}`);
}
