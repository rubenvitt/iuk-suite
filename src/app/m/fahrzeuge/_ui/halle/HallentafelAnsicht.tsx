import type { FahrzeugeDb } from "../../_db/client";
import { ladeAkten } from "../../_lib/akte/daten";
import { heute } from "../../_lib/akte/heute";
import { auswerten } from "../../_lib/akte/regeln";
import type { AkteMitStand } from "../../_lib/akte/typen";
import { hallen, hallenFahrzeuge, ladePlaene } from "../../_lib/halle/daten";
import { hallenTitel } from "../../_lib/halle/regeln";
import { offeneMeldungen } from "../../_lib/technik/daten";
import { Hallentafel } from "../akte/Hallentafel";
import { HallenplanTafel } from "./HallenplanTafel";

/**
 * Was die Hallentafel zeigt, mit Konto (`/halle`) wie über den Hallenlink (`/hallentafel?k=`): ohne `standort` die
 * Termine wie bisher, mit `?standort=` den Grundriss (IDA-492), bei mehreren Hallen den aus `&halle=` (IDA-497); ohne
 * oder mit unbekannter Halle die erste, so gelten alte Adressen weiter. Ein Standort ohne Grundriss zeigt die Termine,
 * damit ein Bildschirm nach dem Löschen eines Plans nicht leer steht. Der Riegel steht in der Seite davor.
 */
export function HallentafelAnsicht({ db, pfad, schluessel, standort, halle, zurueck = false }: { db: FahrzeugeDb; pfad: string; schluessel?: string; standort: unknown; halle: unknown; zurueck?: boolean }) {
  const alle = hallen(db);
  const amStandort = alle.filter((x) => x.standort === standort);
  const gewaehlt = amStandort.find((x) => x.id === halle) ?? amStandort[0];
  const anzahl = (ort: string) => alle.filter((x) => x.standort === ort).length;
  const adresse = (ziel?: (typeof alle)[number]) => {
    const q = new URLSearchParams({
      ...(schluessel ? { k: schluessel } : {}), ...(ziel ? { standort: ziel.standort } : {}), ...(ziel && anzahl(ziel.standort) > 1 ? { halle: ziel.id } : {}),
    }).toString();
    return q ? `${pfad}?${q}` : pfad;
  };
  const ansichten = alle.length === 0 ? [] : [
    { titel: "Termine", href: adresse(), aktiv: gewaehlt === undefined },
    ...alle.map((x) => ({ titel: hallenTitel(x, anzahl(x.standort)), href: adresse(x), aktiv: x === gewaehlt })),
  ];
  if (gewaehlt) {
    const plaene = ladePlaene(db, gewaehlt.standort);
    const fahrzeuge = hallenFahrzeuge(db, gewaehlt.standort);
    const stehen = new Set(plaene.flatMap((p) => p.teile.map((t) => t.fahrzeugId)));
    const titel = anzahl(gewaehlt.standort) > 1 ? hallenTitel(gewaehlt, 2) : `Fahrzeughalle ${gewaehlt.standort}`;
    return <HallenplanTafel plan={plaene.find((p) => p.id === gewaehlt.id)!} titel={titel} fahrzeuge={fahrzeuge} ohne={fahrzeuge.filter((f) => !stehen.has(f.id))} ansichten={ansichten} zurueck={zurueck} />;
  }
  const tag = heute();
  const offen = offeneMeldungen(db);
  const liste: AkteMitStand[] = ladeAkten(db, { mitInaktiven: true }).map((akte) => ({ akte, stand: auswerten(akte, tag), meldungen: offen.get(akte.fahrzeug.id) ?? [] }));
  return <Hallentafel liste={liste} zurueck={zurueck} ansichten={ansichten} />;
}
