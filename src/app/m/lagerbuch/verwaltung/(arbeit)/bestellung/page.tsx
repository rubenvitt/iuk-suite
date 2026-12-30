import { getDb } from "../../../_db/client";
import {
  bestellvorschlag,
  type BestellZeile,
} from "../../../_lib/lesepfade/bestellung";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { LagerWahl } from "../LagerWahl";
import { lagerAus, lagerListe } from "../../../_lib/lesepfade/lager";
import { einWert } from "../../../_lib/suchparameter";
import {
  BestellListe,
  type BestellAnzeigeZeile,
} from "./BestellListe";
import { zeitFormat } from "@/core/zeit";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

const DATUM = zeitFormat("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Formatiert den Zeitstempel vor der RSC-/Client-Grenze. */
export function bestellAnzeigeZeile(z: BestellZeile): BestellAnzeigeZeile {
  const { bestelltSeit, ...serialisierbar } = z;
  return {
    ...serialisierbar,
    bestelltSeitText: bestelltSeit ? DATUM.format(bestelltSeit) : null,
  };
}

/**
 * IDA-450 — JE LAGER EINE LISTE (Entscheidung 05.12.2026): `?lager=bundlager` zeigt den Vorschlag
 * des Bund-Lagers mit dessen Fach, Mindestmenge und „bestellt". Eine unbekannte Angabe fällt auf
 * den Handlager zurück — dieselbe Liste wie vor IDA-450.
 */
export default async function BestellungSeite({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireLagerbuchAdmin();
  const db = getDb();
  const alle = lagerListe(db);
  const lager = lagerAus(db, einWert((await searchParams).lager)) ?? alle[0]!;
  const zeilen = bestellvorschlag(db, lager.id).map(bestellAnzeigeZeile);
  return (
    <>
      <SeitenKopf
        titel="Bestellvorschlag"
        beschreibung={alle.length > 1 ? lager.name : undefined}
        aktionen={<LagerWahl lager={alle} aktiv={lager.id} />}
      />
      <BestellListe key={lager.id} zeilen={zeilen} lagerId={lager.id} />
    </>
  );
}

export const metadata = { title: "Bestellung" };
