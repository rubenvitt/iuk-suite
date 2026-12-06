import { notFound } from "next/navigation";
import { getDb } from "../../../../_db/client";
import { detailVorhanden } from "../../../../_lib/lesepfade/vorhanden";

/**
 * IDA-441 — der 404 VOR der Ladegrenze dieses Segments (Falle 23, `CLAUDE.md`); Vorbild ist das
 * Layout der Vorlagen-Detailseite. Der Zugriff selbst liegt schon im `(arbeit)`-Layout.
 */
export default async function FachplanVorhanden({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!detailVorhanden(getDb(), "fachplan", id)) notFound();
  return children;
}
