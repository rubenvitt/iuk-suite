/**
 * MÄNGEL (IDA-298) — was Helfer nach dem Scan eines Ortsetiketts gemeldet haben. Offene zuerst, älteste
 * oben; darunter die zuletzt erledigten, damit ein versehentliches „Erledigt" zurückzunehmen ist.
 *
 * Gegatet durch das Layout der Gruppe `(arbeit)`. Die Fotos liefert ein eigener Handler, der selbst
 * prüft (`foto/[id]/[nummer]/route.ts`).
 */
import { zeitFormat, type ZeitFormat } from "@/core/zeit";
import { getDb } from "../../../_db/client";
import { erledigteMaengel, offeneMaengel, type MangelZeile } from "../../../_lib/maengel/daten";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { MaengelListe, type MangelKarte } from "./MaengelListe";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/** Die Zone gilt je Aufruf, nie auf Modulebene. */
export const mangelZeit = (): ZeitFormat =>
  zeitFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function alsKarte(m: MangelZeile, format: ZeitFormat): MangelKarte {
  return {
    id: m.id,
    ort: m.ort,
    ortAktiv: m.ortAktiv,
    punkte: m.punkte,
    beschreibung: m.beschreibung,
    melderName: m.melderName,
    fotos: m.fotos,
    gemeldet: format.format(m.createdAt),
    erledigt: m.erledigtAt ? format.format(m.erledigtAt) : null,
    erledigtVermerk: m.erledigtVermerk,
    geraet: m.geraet,
    ausCheck: m.ausCheck,
  };
}

export default async function MaengelSeite() {
  await requireLagerbuchAdmin();
  const db = getDb();
  const format = mangelZeit();
  const offen = offeneMaengel(db).map((m) => alsKarte(m, format));
  const erledigt = erledigteMaengel(db).map((m) => alsKarte(m, format));

  return (
    <>
      <SeitenKopf titel="Mängel" />
      <MaengelListe offen={offen} erledigt={erledigt} />
    </>
  );
}

export const metadata = { title: "Mängel" };
