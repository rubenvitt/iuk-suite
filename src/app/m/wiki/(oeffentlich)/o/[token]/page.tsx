import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { resolveHost } from "@/core/routing";
import { getDb } from "../../../_db/client";
import { aufrufZaehlen, freigabeOder404, ladeLeseansicht } from "../../../_lib/leseansicht";
import { LESEANSICHT_METADATEN } from "../../../_lib/leseansichtMetadaten";
import { Leseansicht } from "../../../_ui/leseansicht/Leseansicht";

export const dynamic = "force-dynamic";
export const metadata = LESEANSICHT_METADATEN;

/** Start eines freigegebenen Bereichs: die erste Seite (mit `?q=` der erste Treffer). */
export default async function FreigabeStart({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { token } = await params;
  const f = await freigabeOder404(token);
  const q = (await searchParams).q;
  const daten = ladeLeseansicht(getDb(), f, null, typeof q === "string" ? q : "");
  if (!daten) notFound();
  await aufrufZaehlen(token, "");
  return <Leseansicht token={token} daten={daten} host={resolveHost(await headers())} />;
}
