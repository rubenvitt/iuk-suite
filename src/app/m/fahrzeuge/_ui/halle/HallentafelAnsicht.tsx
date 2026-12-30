import { laufendeRevision } from "@/core/version";
import type { FahrzeugeDb } from "../../_db/client";
import { ladeAkten } from "../../_lib/akte/daten";
import { heute } from "../../_lib/akte/heute";
import { auswerten } from "../../_lib/akte/regeln";
import type { AkteMitStand } from "../../_lib/akte/typen";
import { hallen, hallenFahrzeuge, ladePlaene } from "../../_lib/halle/daten";
import { hallenTitel, TERMINE } from "../../_lib/halle/regeln";
import { offeneMeldungen } from "../../_lib/technik/daten";
import { Hallentafel } from "../akte/Hallentafel";
import { HallenSchirm, type Schirmansicht } from "../akte/HallenSchirm";
import { Grundriss } from "./Grundriss";

/**
 * Was die Hallentafel zeigt, mit Konto (`/halle`) wie über den Hallenlink (`/hallentafel?k=`). Auf der Tafel selbst
 * gibt es nichts zu bedienen (IDA-502): am Hallenlink steht, welche Ansichten sich abwechseln (`anzeige`, eingestellt
 * unter Fahrzeugtafel). Ohne diese Einstellung entscheidet die Adresse: `?standort=` zeigt den Grundriss, bei mehreren
 * Hallen den aus `&halle=`, sonst die Termine. Fehlt ein gewählter Grundriss, bleiben die übrigen Ansichten, notfalls
 * die Termine: ein Bildschirm steht nie leer. Der Riegel steht in der Seite davor.
 */
export function HallentafelAnsicht({ db, anzeige = null, standort, halle }: { db: FahrzeugeDb; anzeige?: string[] | null; standort: unknown; halle: unknown }) {
  const alle = hallen(db);
  const amStandort = alle.filter((x) => x.standort === standort);
  const ausAdresse = (amStandort.find((x) => x.id === halle) ?? amStandort[0])?.id ?? TERMINE;
  const gewaehlt = (anzeige ?? [ausAdresse]).filter((id) => id === TERMINE || alle.some((x) => x.id === id));

  const termine = (): Schirmansicht => {
    const tag = heute();
    const offen = offeneMeldungen(db);
    const liste: AkteMitStand[] = ladeAkten(db, { mitInaktiven: true }).map((akte) => ({ akte, stand: auswerten(akte, tag), meldungen: offen.get(akte.fahrzeug.id) ?? [] }));
    return { id: TERMINE, titel: "Fahrzeuge · Termine", inhalt: <Hallentafel liste={liste} /> };
  };
  const grundriss = (id: string): Schirmansicht => {
    const h = alle.find((x) => x.id === id)!;
    const plaene = ladePlaene(db, h.standort);
    const fahrzeuge = hallenFahrzeuge(db, h.standort);
    const stehen = new Set(plaene.flatMap((p) => p.teile.map((t) => t.fahrzeugId)));
    return {
      id, titel: plaene.length > 1 ? hallenTitel(h, 2) : `Fahrzeughalle ${h.standort}`,
      inhalt: <Grundriss plan={plaene.find((p) => p.id === id)!} fahrzeuge={fahrzeuge} ohne={fahrzeuge.filter((f) => !stehen.has(f.id))} />,
    };
  };
  const ansichten = (gewaehlt.length > 0 ? gewaehlt : [TERMINE]).map((id) => (id === TERMINE ? termine() : grundriss(id)));
  return <HallenSchirm ansichten={ansichten} revision={laufendeRevision()} />;
}
