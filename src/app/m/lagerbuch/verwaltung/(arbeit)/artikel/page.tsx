import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { verfallSchwellen, verfallStatus } from "../../../_lib/domain/verfall";
import { chargeText } from "../../../_lib/format";
import { HANDLAGER_ID } from "../../../_lib/konstanten";
import { artikelListe } from "../../../_lib/lesepfade/artikel";
import { fahrzeugListe } from "../../../_lib/lesepfade/fahrzeuge";
import { ausgeblendeteKategorienVon } from "../../../_lib/lesepfade/kategorien";
import { einWert } from "../../../_lib/suchparameter";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { LagerKopf } from "../LagerKopf";
import { ArtikelListe, type ArtikelAnzeigeZeile } from "./ArtikelListe";

export const dynamic = "force-dynamic";

function artikelAnzeigeZeilen(db: DB, jetzt: Date): ArtikelAnzeigeZeile[] {
  const schwellen = verfallSchwellen();
  return artikelListe(db, { inklInaktiv: true }, jetzt).map((z) => {
    const status = z.naechsteCharge ? verfallStatus(z.naechsteCharge.verfall, schwellen, jetzt) : null;
    return { ...z, naechsteAblaufText: status ? chargeText(status, z.naechsteCharge!.verfall) : null };
  });
}

/** `?artikel=<id>` öffnet das Blatt dieses Artikels; eine unbekannte Kennung öffnet nichts. */
export type ArtikelSeitenParameter = { artikel?: string | string[] };

export function artikelSeitenInhalt(db: DB, jetzt: Date, userId: string, parameter: ArtikelSeitenParameter = {}): ReactNode {
  const zeilen = artikelAnzeigeZeilen(db, jetzt);
  const gewuenscht = einWert(parameter.artikel);
  return (
    <>
      <LagerKopf db={db} ort={HANDLAGER_ID} ansicht="alle" jetzt={jetzt} />
      <ArtikelListe
        zeilen={zeilen}
        startArtikel={zeilen.some((z) => z.id === gewuenscht) ? gewuenscht : undefined}
        fahrzeuge={fahrzeugListe(db).filter((f) => f.aktiv)
          .map(({ id, name, kennung, einheitenart }) => ({ id, name, kennung, einheitenart }))}
        ausgeblendeteKategorien={ausgeblendeteKategorienVon(db, userId)}
      />
    </>
  );
}

export default async function ArtikelSeite({ searchParams }: { searchParams: Promise<ArtikelSeitenParameter> }) {
  const viewer = await requireLagerbuchAdmin();
  return artikelSeitenInhalt(getDb(), new Date(), viewer.sub, await searchParams);
}

export const metadata = { title: "Artikel" };
