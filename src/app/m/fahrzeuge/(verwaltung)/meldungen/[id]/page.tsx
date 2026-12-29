import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../_db/client";
import { heute } from "../../../_lib/akte/heute";
import { requireFahrzeugeHost } from "../../../_lib/host";
import { ladeMeldung } from "../../../_lib/technik/daten";
import { anzeigeName, requireFahrzeugeZugang } from "../../../_lib/zugang";
import { MeldungDetail } from "../../../_ui/technik/MeldungDetail";

export const dynamic = "force-dynamic";

/**
 * Eine Meldung (IDA-490). Lesen und bearbeiten darf, wer Zugang zum Modul hat; die Action prüft es noch
 * einmal. Eine unbekannte Kennung ist ein 404 — ohne `loading.tsx` darüber, sonst käme es mit Status 200 an
 * (Falle 23).
 */
export default async function MeldungSeite({ params }: { params: Promise<{ id: string }> }) {
  requireFahrzeugeHost(await headers());
  const viewer = await requireFahrzeugeZugang();
  const { id } = await params;
  const meldung = ladeMeldung(getDb(), id);
  if (!meldung) notFound();
  return (
    <Seite typ="uebersicht">
      <MeldungDetail key={`${meldung.id}-${meldung.verlauf.length}`} meldung={meldung} heute={heute()} name={anzeigeName(viewer)} />
    </Seite>
  );
}

export const metadata = { title: "Meldung" };
