import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { getDb } from "../../_db/client";
import { requireAbstimmenHost } from "../../_lib/host";
import { umfragenFuer } from "../../_lib/umfrage/abfragen";
import { datum, datumZeit } from "../../_lib/wahl/oberflaeche";
import { akteurAus, requireAbstimmenZugang } from "../../_lib/zugang";
import { NeueUmfrageKnopf, UmfrageListe } from "../../_ui/umfrage/UmfrageListe";

export const dynamic = "force-dynamic";

/** Die eigenen Umfragen (Modul-Admins: alle), neueste zuerst. */
export default async function Umfragen() {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  const zeilen = umfragenFuer(getDb(), akteurAus(viewer)).map((u) => ({
    id: u.id,
    titel: u.titel,
    status: u.status,
    antworten: u.antworten,
    frist: u.frist === null ? "—" : datumZeit(u.frist),
    erstellt: datum(u.erstellt),
  }));
  return (
    <Seite typ="liste">
      <Seitenkopf titel="Umfragen" beschreibung="Anonyme Umfragen per Link und QR-Code, mit Live-Vorschau beim Bauen."
        aktionen={<NeueUmfrageKnopf />} />
      <UmfrageListe zeilen={zeilen} />
    </Seite>
  );
}

export const metadata = { title: "Umfragen" };
