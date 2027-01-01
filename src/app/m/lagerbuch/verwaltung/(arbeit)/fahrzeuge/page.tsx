import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import type { Einheitenart } from "../../../_lib/konstanten";
import { einheitKarten } from "../../../_lib/lesepfade/karten";
import { templateListeAktiv } from "../../../_lib/lesepfade/fahrzeuge";
import { stammAuswahl, type StammAuswahl } from "../../../_lib/stammAbgleich";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { Uebersicht } from "../../../_ui/fachblatt/Uebersicht";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { CheckDurchfuehrenKnopf } from "./CheckDurchfuehrenKnopf";
import { NeuFahrzeug } from "./NeuFahrzeug";
import { UebersichtAktionen } from "./UebersichtAktionen";

export const dynamic = "force-dynamic";

/**
 * Fahrzeuge und Taschen sind im Modell dasselbe (DRK-309, Spalte `einheitenart`) und stehen auf zwei
 * Seiten mit demselben Inhalt (`../taschen/page.tsx`).
 *
 * `auswahl` (IDA-258) kommt von aussen: die Seite liest sie aus der Fahrzeugverwaltung, Tests
 * reichen sie hinein oder lassen sie leer — ein Test liest nie eine fremde Moduldatenbank.
 */
export function einheitenInhalt(db: DB, art: Einheitenart, jetzt: Date, auswahl: StammAuswahl[] = []): ReactNode {
  const tasche = art === "tasche";
  return (
    <>
      <SeitenKopf
        titel={tasche ? "Taschen" : "Fahrzeuge"}
        aktionen={(
          <>
            <NeuFahrzeug
              artVorgabe={art}
              stammAuswahl={auswahl}
              vorlagen={templateListeAktiv(db).map(({ id, name }) => ({ id, name }))}
            />
            {/* OHNE `fahrzeugId` (DRK-305): von hier führt der Weg auf die Einheitenwahl. */}
            <CheckDurchfuehrenKnopf beschriftung="Check durchführen" />
            <UebersichtAktionen />
          </>
        )}
      />
      <Uebersicht
        karten={einheitKarten(db, art, jetzt)}
        suchen="Suchen"
        nichts={tasche ? "Noch keine Tasche" : "Noch kein Fahrzeug"}
        ausser="Außer Dienst"
      />
    </>
  );
}

export default async function FahrzeugeSeite() {
  await requireLagerbuchAdmin();
  const db = getDb();
  return einheitenInhalt(db, "fahrzeug", new Date(), stammAuswahl(db));
}

export const metadata = { title: "Fahrzeuge" };
