import { notFound } from "next/navigation";
import { getDb } from "../../../../_db/client";
import { detailVorhanden } from "../../../../_lib/lesepfade/vorhanden";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";

/**
 * IDA-441 — der 404 VOR der Ladegrenze dieses Segments (Falle 23, `CLAUDE.md`); Vorbild ist das
 * Layout der Vorlagen-Detailseite. Den Zugriff prüft es selbst: das `(arbeit)`-Layout läuft nicht immer mit (IDA-505).
 */
export default async function FachplanVorhanden({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  if (!detailVorhanden(getDb(), "fachplan", id)) notFound();
  return children;
}
