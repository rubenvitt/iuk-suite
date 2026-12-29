"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Select } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import type { Hallenplan, HallenFahrzeug } from "../../_lib/halle/regeln";
import { Grundriss } from "./Grundriss";
import { PlanEditor } from "./PlanEditor";
import s from "./halle.module.css";

/** Der Hallenplan in der Fahrzeugverwaltung (IDA-492): Standort wählen, ansehen, mit Verwaltungsrecht bearbeiten. */
export function HallenplanSeite({ plan, fahrzeuge, standorte, darfVerwalten }: { plan: Hallenplan; fahrzeuge: HallenFahrzeug[]; standorte: string[]; darfVerwalten: boolean }) {
  const router = useRouter();
  const [bearbeiten, setBearbeiten] = useState(false);
  const plaetze = plan.teile.filter((t) => t.art === "platz");
  const leer = plan.teile.length === 0;
  return (
    <>
      <Seitenkopf
        titel="Hallenplan"
        beschreibung={plaetze.length > 0 ? `${plaetze.filter((t) => t.fahrzeugId).length} von ${plaetze.length} Stellplätzen belegt` : undefined}
        aktionen={bearbeiten ? undefined : (
          <>
            {standorte.length > 1 ? (
              <Select
                aria-label="Standort" value={plan.standort} popupMatchSelectWidth={false} style={{ minWidth: 180 }}
                options={standorte.map((x) => ({ value: x, label: x }))} onChange={(x) => router.push(`/hallenplan?${new URLSearchParams({ standort: x })}`)}
              />
            ) : null}
            {leer ? null : <Button href={`/halle?${new URLSearchParams({ standort: plan.standort })}`}>Als Hallentafel zeigen</Button>}
            {darfVerwalten ? <Button type="primary" onClick={() => setBearbeiten(true)}>{leer ? "Grundriss anlegen" : "Grundriss bearbeiten"}</Button> : null}
          </>
        )}
      />
      {bearbeiten ? <PlanEditor plan={plan} fahrzeuge={fahrzeuge} schliessen={() => setBearbeiten(false)} />
        : leer ? <p className={s.leer}>Für {plan.standort} gibt es noch keinen Grundriss.</p>
          : <Grundriss plan={plan} fahrzeuge={fahrzeuge} verwaltung />}
    </>
  );
}
