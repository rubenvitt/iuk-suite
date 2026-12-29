import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "../_db/client";
import { ladeAkten } from "../_lib/akte/daten";
import { heute } from "../_lib/akte/heute";
import { auswerten } from "../_lib/akte/regeln";
import type { AkteMitStand } from "../_lib/akte/typen";
import { hallenlinkGueltig } from "../_lib/hallenlink";
import { requireFahrzeugeHost } from "../_lib/host";
import { offeneMeldungen } from "../_lib/technik/daten";
import { Hallentafel } from "../_ui/akte/Hallentafel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hallentafel",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/**
 * Die Hallentafel ohne Anmeldung (IDA-409), äußerer Pfad `/hallentafel?k=<schluessel>`: für einen
 * Bildschirm in der Fahrzeughalle, der kein Konto hat. Der Link ist der Zugang (`_lib/hallenlink.ts`); ohne
 * gültigen Schlüssel 404. Außerhalb von `(halle)`, weil dessen Layout eine Anmeldung verlangt; ohne
 * `loading.tsx` daneben, damit `notFound()` ein echtes 404 bleibt (Falle 23).
 */
export default async function HallentafelOhneAnmeldung({ searchParams }: { searchParams: Promise<{ k?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  const { k } = await searchParams;
  if (!hallenlinkGueltig(getDb(), k)) notFound();
  const tag = heute();
  const offen = offeneMeldungen(getDb());
  const liste: AkteMitStand[] = ladeAkten(getDb(), { mitInaktiven: true }).map((akte) => ({ akte, stand: auswerten(akte, tag), meldungen: offen.get(akte.fahrzeug.id) ?? [] }));
  return <Hallentafel liste={liste} />;
}
