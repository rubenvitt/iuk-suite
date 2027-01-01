import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, type DB } from "../../../../_db/client";
import { fachBlatt } from "../../../../_lib/lesepfade/fachblatt";
import { verbundenMit } from "../../../../_lib/lesepfade/karten";
import { templateDetail } from "../../../../_lib/lesepfade/fahrzeuge";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";
import { FachBlatt } from "../../../../_ui/fachblatt/FachBlatt";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { TemplateAktionen } from "./TemplateAktionen";

export const dynamic = "force-dynamic";

/** Eine Vorlage wird gepflegt wie ein Fahrzeug (IDA-538): Grundriss, Fächer, was hineingehört. */
export function vorlageInhalt(db: DB, id: string): ReactNode {
  const detail = templateDetail(db, id);
  const daten = fachBlatt(db, { art: "vorlage", id });
  if (!detail || !daten) notFound();
  const verbunden = verbundenMit(db, id);
  return (
    <>
      <SeitenKopf
        titel={detail.name}
        beschreibung={detail.aktiv ? "Vorlage" : "Vorlage, nicht mehr in Gebrauch"}
        zurueck={{ titel: "Vorlagen", href: "/verwaltung/vorlagen" }}
        aktionen={<TemplateAktionen id={detail.id} name={detail.name} aktiv={detail.aktiv} fahrzeuge={verbunden.einheiten.length} />}
      />
      <FachBlatt daten={daten} verbunden={verbunden} />
    </>
  );
}

export default async function VorlageDetailSeite({ params }: { params: Promise<{ id: string }> }) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return vorlageInhalt(getDb(), id);
}

export const metadata = { title: "Vorlage" };
