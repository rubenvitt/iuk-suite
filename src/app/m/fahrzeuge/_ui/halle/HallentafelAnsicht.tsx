import type { FahrzeugeDb } from "../../_db/client";
import { ladeAkten } from "../../_lib/akte/daten";
import { heute } from "../../_lib/akte/heute";
import { auswerten } from "../../_lib/akte/regeln";
import type { AkteMitStand } from "../../_lib/akte/typen";
import { hallenFahrzeuge, ladePlan, standorteMitPlan } from "../../_lib/halle/daten";
import { offeneMeldungen } from "../../_lib/technik/daten";
import { Hallentafel } from "../akte/Hallentafel";
import { HallenplanTafel } from "./HallenplanTafel";

/**
 * Was die Hallentafel zeigt, mit Konto (`/halle`) wie über den Hallenlink (`/hallentafel?k=`): ohne `standort` die
 * Termine wie bisher, mit `?standort=` den Grundriss (IDA-492). Ein Standort ohne Grundriss zeigt die Termine, damit
 * ein Bildschirm nach dem Löschen eines Plans nicht leer steht. Der Riegel steht in der Seite davor.
 */
export function HallentafelAnsicht({ db, pfad, schluessel, standort, zurueck = false }: { db: FahrzeugeDb; pfad: string; schluessel?: string; standort: unknown; zurueck?: boolean }) {
  const mitPlan = standorteMitPlan(db);
  const gewaehlt = mitPlan.find((x) => x === standort);
  const adresse = (ziel?: string) => {
    const q = new URLSearchParams({ ...(schluessel ? { k: schluessel } : {}), ...(ziel ? { standort: ziel } : {}) }).toString();
    return q ? `${pfad}?${q}` : pfad;
  };
  const ansichten = mitPlan.length === 0 ? [] : [
    { titel: "Termine", href: adresse(), aktiv: gewaehlt === undefined },
    ...mitPlan.map((x) => ({ titel: `Halle ${x}`, href: adresse(x), aktiv: x === gewaehlt })),
  ];
  if (gewaehlt !== undefined) return <HallenplanTafel plan={ladePlan(db, gewaehlt)} fahrzeuge={hallenFahrzeuge(db, gewaehlt)} ansichten={ansichten} zurueck={zurueck} />;
  const tag = heute();
  const offen = offeneMeldungen(db);
  const liste: AkteMitStand[] = ladeAkten(db, { mitInaktiven: true }).map((akte) => ({ akte, stand: auswerten(akte, tag), meldungen: offen.get(akte.fahrzeug.id) ?? [] }));
  return <Hallentafel liste={liste} zurueck={zurueck} ansichten={ansichten} />;
}
