import { headers } from "next/headers";
import { getDb } from "../../../_db/client";
import { requireLagerbuchHost } from "../../../_lib/host";
import { fachEtiketten } from "../../../_lib/lesepfade/fachplaene";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { PngEtiketten } from "../PngEtiketten";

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
      <h1>Fachetiketten {einheit.name}</h1>
      <PngEtiketten
        etiketten={einheit.faecher.map((name) => ({ art: "fach", id: name, name }))}
        hinweis="Je Fach ein Bild für die 62-mm-Rolle (zum Beispiel Brother QL-800), auf dem Etikett 62 × 29 mm. Öffne die Bilder und drucke sie auf dem Etikettendrucker."
      />
    </>
  );
}

export const metadata = { title: "Fachetiketten" };
