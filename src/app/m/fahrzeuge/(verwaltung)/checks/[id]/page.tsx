import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../_db/client";
import { requireFahrzeugeHost } from "../../../_lib/host";
import { ladeCheck } from "../../../_lib/technik/daten";
import { requireFahrzeugeZugang } from "../../../_lib/zugang";
import { CheckDetail } from "../../../_ui/technik/CheckDetail";

export const dynamic = "force-dynamic";

/** Ein abgeschlossener Check (IDA-490). Unbekannte Kennung: 404, ohne `loading.tsx` darüber (Falle 23). */
export default async function CheckSeite({ params }: { params: Promise<{ id: string }> }) {
  requireFahrzeugeHost(await headers());
  await requireFahrzeugeZugang();
  const { id } = await params;
  const check = ladeCheck(getDb(), id);
  if (!check) notFound();
  return (
    <Seite typ="uebersicht">
      <CheckDetail check={check} />
    </Seite>
  );
}

export const metadata = { title: "Check" };
