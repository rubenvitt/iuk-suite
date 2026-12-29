"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Segmented, Select } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { randomId } from "@/core/zufallsId";
import type { Hallenplan, HallenFahrzeug } from "../../_lib/halle/regeln";
import { HallenplanAnsicht } from "./HallenplanAnsicht";
import { PlanEditor } from "./PlanEditor";
import s from "./halle.module.css";

const adresse = (standort: string, halle?: string) => `/hallenplan?${new URLSearchParams({ standort, ...(halle ? { halle } : {}) })}`;

/** Eine Halle ohne Teile; sie steht erst nach dem Speichern in der Datenbank. */
function neueHalle(standort: string, plaene: readonly Hallenplan[]): Hallenplan {
  const vergeben = new Set(plaene.map((p) => p.name));
  let n = plaene.length + 1;
  while (vergeben.has(`Halle ${n}`)) n++;
  return { id: randomId(), standort, name: `Halle ${n}`, stand: 0, breite: 0, laenge: 0, teile: [] };
}

/** Der Hallenplan in der Fahrzeugverwaltung (IDA-492): Standort und Halle wählen, zuordnen, mit Verwaltungsrecht zeichnen. */
export function HallenplanSeite({ standort, halle, plaene, fahrzeuge, standorte, darfVerwalten }: {
  standort: string; halle?: string; plaene: Hallenplan[]; fahrzeuge: HallenFahrzeug[]; standorte: string[]; darfVerwalten: boolean;
}) {
  const router = useRouter();
  const [wahl, setWahl] = useState(halle);
  const [zeichne, setZeichne] = useState<Hallenplan | null>(null);
  // Nach dem Zeichnen einer beschädigten Zeile bliebe ein Plan ohne Teile: er zählt wie keiner und lässt sich neu zeichnen.
  const plan = plaene.find((p) => p.id === wahl) ?? plaene[0];
  const leer = !plan || plan.teile.length === 0;
  const plaetze = plaene.flatMap((p) => p.teile.filter((t) => t.art === "platz"));
  const waehle = (id: string | undefined) => { setWahl(id); window.history.replaceState(null, "", adresse(standort, id)); };
  return (
    <>
      <Seitenkopf
        titel="Hallenplan"
        beschreibung={plaetze.length > 0 ? `${plaetze.filter((t) => t.fahrzeugId).length} von ${plaetze.length} Stellplätzen belegt` : undefined}
        aktionen={
          <>
            {standorte.length > 1 ? (
              <Select
                aria-label="Standort" value={standort} popupMatchSelectWidth={false} style={{ minWidth: 180 }}
                options={standorte.map((x) => ({ value: x, label: x }))} onChange={(x) => router.push(adresse(x))}
              />
            ) : null}
            {leer ? null : <Button href={`/halle?${new URLSearchParams({ standort, halle: plan.id })}`}>Als Hallentafel zeigen</Button>}
            {darfVerwalten && plan ? <Button onClick={() => setZeichne(neueHalle(standort, plaene))}>Weitere Halle</Button> : null}
            {darfVerwalten ? <Button type={leer ? "primary" : "default"} onClick={() => setZeichne(plan ?? neueHalle(standort, plaene))}>{leer ? "Grundriss anlegen" : "Grundriss bearbeiten"}</Button> : null}
          </>
        }
      />
      {plaene.length > 1 ? (
        <div className={s.hallenwahl}>
          <Segmented aria-label="Halle" value={plan.id} options={plaene.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => waehle(id)} />
        </div>
      ) : null}
      {leer ? <p className={s.leer}>Für {standort} gibt es noch keinen Grundriss.</p>
        : <HallenplanAnsicht key={plan.id} plaene={plaene} planId={plan.id} fahrzeuge={fahrzeuge} darfVerwalten={darfVerwalten} />}
      {zeichne ? (
        <PlanEditor plan={zeichne} fahrzeuge={fahrzeuge} schliessen={(ergebnis) => { setZeichne(null); if (ergebnis) waehle(ergebnis === "geloescht" ? undefined : zeichne.id); }} />
      ) : null}
    </>
  );
}
