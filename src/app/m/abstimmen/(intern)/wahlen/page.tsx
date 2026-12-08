import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { getDb } from "../../_db/client";
import { requireAbstimmenHost } from "../../_lib/host";
import { wahlenFuer } from "../../_lib/wahl/abfragen";
import { datum, datumZeit } from "../../_lib/wahl/oberflaeche";
import { akteurAus, requireAbstimmenZugang } from "../../_lib/zugang";
import { LinkKnopf } from "../../_ui/LinkKnopf";
import { WahlListe } from "../../_ui/wahl/WahlListe";

export const dynamic = "force-dynamic";

/** Die eigenen Wahlen (Modul-Admins: alle), neueste zuerst. */
export default async function Wahlen() {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  const zeilen = wahlenFuer(getDb(), akteurAus(viewer)).map((w) => ({
    id: w.id,
    titel: w.titel,
    status: w.status,
    frist: w.frist === null ? "—" : datumZeit(w.frist),
    erstellt: datum(w.erstellt),
  }));
  return (
    <Seite typ="liste">
      <Seitenkopf titel="Wahlen" beschreibung="Geheime Wahlen mit Wahlcodes, ausgezählt mit deinem Auszählschlüssel."
        aktionen={<LinkKnopf href="/wahlen/neu" primaer>Wahl anlegen</LinkKnopf>} />
      <WahlListe zeilen={zeilen} />
    </Seite>
  );
}

export const metadata = { title: "Wahlen" };
