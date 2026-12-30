import { getDb, type DB } from "../../../_db/client";
import { zeitraumAus } from "../../../_lib/format";
import { ortZeile } from "../../../_lib/konstanten";
import { ortStamm } from "../../../_lib/lesepfade/orte";
import { verbrauchImZeitraum } from "../../../_lib/lesepfade/verbrauch";
import type { VerbrauchAnzeige } from "../../../_lib/verbrauchExport";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { VerbrauchFlaeche, type OrtOption } from "./VerbrauchFlaeche";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

type Roh = { ort?: string | string[]; von?: string | string[]; bis?: string | string[] };

const erster = (w: string | string[] | undefined) => (Array.isArray(w) ? w[0] : w) ?? "";

export type VerbrauchSeitenDaten = {
  ort: string;
  von: string;
  bis: string;
  orte: OrtOption[];
  zeilen: VerbrauchAnzeige[];
  hinweise: string[];
};

/**
 * IDA-479 — Verbrauch im frei gewählten Zeitraum, je Ort und Artikel. Der Zugang hängt am Layout
 * von `(arbeit)` (Host- und Admin-Riegel). Was „Verbrauch" heißt: `_lib/lesepfade/verbrauch.ts`.
 *
 * Ein unbekannter Ort in der Adresse fällt weg statt still eine leere Liste zu zeigen.
 */
export function verbrauchDaten(db: DB, roh: Roh): VerbrauchSeitenDaten {
  const stamm = ortStamm(db);
  const orte = [...stamm.values()]
    .map((o) => ({ value: o.id, label: ortZeile(o), lager: o.typ === "lager" }))
    .sort((a, b) => Number(a.lager) - Number(b.lager) || a.label.localeCompare(b.label, "de"))
    .map(({ value, label }) => ({ value, label }));
  const ortRoh = erster(roh.ort).trim();
  const ort = stamm.has(ortRoh) ? ortRoh : "";
  const zeitraum = zeitraumAus(erster(roh.von), erster(roh.bis));
  const zeilen = verbrauchImZeitraum(db, {
    von: zeitraum.von, bis: zeitraum.bis, lagerortId: ort || undefined,
  }).map(({ id, ortLabel, art, artikelName, einheit, packung, menge }) => ({
    id, ortLabel, art, artikelName, einheit, packung, menge,
  }));
  return {
    ort,
    von: zeitraum.von ? erster(roh.von).trim() : "",
    bis: zeitraum.bis ? erster(roh.bis).trim() : "",
    orte,
    zeilen,
    hinweise: zeitraum.hinweise,
  };
}

export default async function VerbrauchSeite({ searchParams }: { searchParams: Promise<Roh> }) {
  await requireLagerbuchAdmin();
  const daten = verbrauchDaten(getDb(), await searchParams);
  return (
    <>
      <SeitenKopf titel="Verbrauch" />
      <VerbrauchFlaeche
        {...daten}
        leertext={daten.ort || daten.von || daten.bis
          ? "Im gewählten Zeitraum wurde hier nichts verbraucht."
          : "Noch kein Verbrauch."}
      />
    </>
  );
}

export const metadata = { title: "Verbrauch" };
