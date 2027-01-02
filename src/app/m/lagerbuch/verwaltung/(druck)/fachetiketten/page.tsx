import { headers } from "next/headers";
import { DruckTitel } from "@/core/druck/DruckTitel";
import { druckTitel } from "@/core/druck/titel";
import { getDb } from "../../../_db/client";
import { requireLagerbuchHost } from "../../../_lib/host";
import { fachEtiketten } from "../../../_lib/lesepfade/fachplaene";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { FachetikettenBogen } from "./FachetikettenBogen";

export const dynamic = "force-dynamic";

/** Die Fächer einer Einheit als Etiketten (IDA-555), `?fz=<id>`. Riegel doppelt wie nebenan (`ortsetiketten/page.tsx`). */
export default async function FachetikettenSeite({ searchParams }: { searchParams: Promise<{ fz?: string | string[] }> }) {
  requireLagerbuchHost(await headers());
  await requireLagerbuchAdmin();

  const { fz } = await searchParams;
  const einheit = typeof fz === "string" ? fachEtiketten(getDb(), fz) : null;

  if (!einheit || einheit.faecher.length === 0) {
    return (
      <div className="lb-nichtDrucken">
        <h1>Fachetiketten</h1>
        <p>
          {einheit
            ? `${einheit.name} hat noch keine Fächer.`
            : "Diese Einheit gibt es nicht. Öffne die Fachetiketten über das Menü der Einheit."}
        </p>
        <p>
          <a href={einheit ? verwaltungDetailPfad("fahrzeuge", einheit.id) : "/verwaltung/fahrzeuge"}>
            Zurück zu {einheit ? einheit.name : "Fahrzeugen und Taschen"}
          </a>
        </p>
      </div>
    );
  }

  return (
    <>
      <DruckTitel titel={druckTitel([`Fachetiketten ${einheit.name}`])} />
      <h1 className="lb-nichtDrucken">Fachetiketten {einheit.name}</h1>
      <FachetikettenBogen faecher={einheit.faecher} />
    </>
  );
}

export const metadata = { title: "Fachetiketten" };
