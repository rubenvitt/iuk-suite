import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { resolveHost } from "@/core/routing";
import { getDb } from "../../../../_db/client";
import { aufrufZaehlen, freigabeOder404, ladeLeseansicht } from "../../../../_lib/leseansicht";
import { LESEANSICHT_METADATEN } from "../../../../_lib/leseansichtMetadaten";
import { Leseansicht } from "../../../../_ui/leseansicht/Leseansicht";

export const dynamic = "force-dynamic";
export const metadata = LESEANSICHT_METADATEN;

/** Eine Seite des freigegebenen Bereichs, nach ihrem Slug. Eine Seite eines anderen Bereichs gibt es hier nicht. */
export default async function FreigabeSeite({ params, searchParams }: {
  params: Promise<{ token: string; seite: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { token, seite } = await params;
  const f = await freigabeOder404(token);
  const q = (await searchParams).q;
  const daten = ladeLeseansicht(getDb(), f, seite, typeof q === "string" ? q : "");
  if (!daten) notFound();
  await aufrufZaehlen(token, seite);
  return <Leseansicht token={token} daten={daten} host={resolveHost(await headers())} />;
}
