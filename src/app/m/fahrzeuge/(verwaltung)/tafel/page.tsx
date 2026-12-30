import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { ladeAkten } from "../../_lib/akte/daten";
import { heute } from "../../_lib/akte/heute";
import { auswerten } from "../../_lib/akte/regeln";
import type { AkteMitStand } from "../../_lib/akte/typen";
import { waehlbareAnsichten } from "../../_lib/halle/daten";
import { listeHallenlinks } from "../../_lib/hallenlink";
import { requireFahrzeugeHost } from "../../_lib/host";
import { offeneMeldungen } from "../../_lib/technik/daten";
import { fuhrparkStaende } from "../../_lib/technik/fuhrpark";
import { darfFahrzeugeVerwalten, requireFahrzeugeZugang } from "../../_lib/zugang";
import { Fahrzeugtafel } from "../../_ui/akte/Fahrzeugtafel";
import { HallenLinks } from "../../_ui/akte/HallenLinks";

export const dynamic = "force-dynamic";

/**
 * Die Fahrzeugtafel (IDA-299): alle Fahrzeuge im Dienst mit ihren Ständen. Gerechnet wird hier auf dem
 * Server, mit dem heutigen Tag der Suite-Zone; die Insel bekommt fertige, serialisierbare Akten (Falle 9).
 * Lesen darf, wer Zugang zum Modul hat. Die Riegel stehen hier noch einmal: eine Route Group ist keine
 * Sicherheitsgrenze. Darunter, nur für Modul-Admins, die Links für die Hallentafel ohne Anmeldung (IDA-409).
 */
export default async function FahrzeugtafelSeite() {
  requireFahrzeugeHost(await headers());
  const viewer = await requireFahrzeugeZugang();
  const tag = heute();
  const offen = offeneMeldungen(getDb());
  const fuhrpark = fuhrparkStaende(getDb(), tag);
  const liste: AkteMitStand[] = ladeAkten(getDb()).map((akte) => {
    const f = fuhrpark.get(akte.fahrzeug.id);
    return {
      akte, stand: auswerten(akte, tag), meldungen: offen.get(akte.fahrzeug.id) ?? [],
      fuhrparkUeberfaellig: f?.stufe === "ueberfaellig" ? f.naechster : null,
    };
  });
  return (
    <Seite typ="liste">
      <Fahrzeugtafel liste={liste} />
      {darfFahrzeugeVerwalten(viewer.groups) ? <HallenLinks liste={listeHallenlinks(getDb())} ansichten={waehlbareAnsichten(getDb())} /> : null}
    </Seite>
  );
}

export const metadata = { title: "Fahrzeugtafel" };
