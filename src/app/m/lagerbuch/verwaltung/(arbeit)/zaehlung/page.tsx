import { getDb } from "../../../_db/client";
import { zaehlzettelDaten } from "../../../_lib/lesepfade/zaehlzettel";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { ZaehlzettelErfassung } from "./ZaehlzettelErfassung";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * IDA-485 — DER ZÄHLZETTEL VOM PAPIER. Die Daten aller aktiven Einheiten kommen auf einmal, damit
 * der Wechsel zwischen ihnen ohne Laden geht; `?einheit=` wählt die erste.
 */
export default async function ZaehlungSeite({
  searchParams,
}: {
  searchParams: Promise<{ einheit?: string | string[] }>;
}) {
  await requireLagerbuchAdmin();
  const { einheit } = await searchParams;
  return (
    <>
      <SeitenKopf titel="Zählung erfassen" />
      <ZaehlzettelErfassung
        daten={zaehlzettelDaten(getDb())}
        start={typeof einheit === "string" ? einheit : null}
      />
    </>
  );
}

export const metadata = { title: "Zählung erfassen" };
