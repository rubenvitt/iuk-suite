import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "../_db/client";
import { oeffneHallenlink } from "../_lib/hallenlink";
import { requireFahrzeugeHost } from "../_lib/host";
import { HallenMerker } from "../_ui/akte/HallenMerker";
import { HallentafelAnsicht } from "../_ui/halle/HallentafelAnsicht";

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
export default async function HallentafelOhneAnmeldung({ searchParams }: { searchParams: Promise<{ k?: string | string[]; standort?: string | string[]; halle?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  const { k, standort, halle } = await searchParams;
  const link = oeffneHallenlink(getDb(), k);
  if (!link) notFound();
  return (
    <>
      <HallenMerker />
      <HallentafelAnsicht db={getDb()} anzeige={link.anzeige} standort={standort} halle={halle} />
    </>
  );
}
