import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { fahrzeugTitel } from "../../_lib/akte/anzeige";
import { heute } from "../../_lib/akte/heute";
import { listeFahrzeuge } from "../../_lib/daten";
import { requireFahrzeugeHost } from "../../_lib/host";
import { listeMeldelinks } from "../../_lib/meldelink";
import { listeMeldungen } from "../../_lib/technik/daten";
import { meldungFilterAus } from "../../_lib/technik/eingabe";
import { darfFahrzeugeVerwalten, requireFahrzeugeZugang } from "../../_lib/zugang";
import { MeldeLinks } from "../../_ui/technik/MeldeLinks";
import { MeldungenListe } from "../../_ui/technik/MeldungenListe";
import s from "../../_ui/technik/technik.module.css";

export const dynamic = "force-dynamic";

/**
 * Die Meldungsliste (IDA-490). Lesen darf, wer Zugang zum Modul hat. Die Filter stehen in der Adresse und
 * werden hier angewandt; ein unbekannter Wert zählt als „alle“. Die Riegel stehen hier noch einmal: eine
 * Route Group ist keine Sicherheitsgrenze. Darunter, nur für Modul-Admins, die Meldelinks.
 */
export default async function MeldungenSeite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  requireFahrzeugeHost(await headers());
  const viewer = await requireFahrzeugeZugang();
  const db = getDb();
  const { filter, werte } = meldungFilterAus(await searchParams, heute());
  const fahrzeuge = listeFahrzeuge(db).map((f) => ({ value: f.id, label: fahrzeugTitel(f) }));
  return (
    <Seite typ="liste">
      <div className={s.seite}>
        <MeldungenListe zeilen={listeMeldungen(db, filter)} fahrzeuge={fahrzeuge} werte={werte} gefiltert={Object.values(werte).some(Boolean)} />
        {darfFahrzeugeVerwalten(viewer.groups) ? <MeldeLinks liste={listeMeldelinks(db)} /> : null}
      </div>
    </Seite>
  );
}

export const metadata = { title: "Meldungen" };
