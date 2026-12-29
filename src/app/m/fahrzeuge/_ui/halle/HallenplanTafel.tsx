import Link from "next/link";
import type { Hallenplan, HallenFahrzeug } from "../../_lib/halle/regeln";
import { HallenUhr } from "../akte/HallenUhr";
import a from "../akte/akte.module.css";
import { Grundriss } from "./Grundriss";
import { HallenAnsichten, type HallenAnsicht } from "./HallenAnsichten";

/** Die Hallentafel als Grundriss (IDA-492): dieselbe Fläche ohne Suite-Rahmen wie die Termine, mit Uhr und Takt. */
export function HallenplanTafel({ plan, fahrzeuge, ansichten, zurueck = false }: { plan: Hallenplan; fahrzeuge: HallenFahrzeug[]; ansichten: HallenAnsicht[]; zurueck?: boolean }) {
  return (
    <main className={a.halle}>
      <div className={a.halleKopf}>
        <h1 className={a.halleTitel}>Fahrzeughalle {plan.standort}</h1>
        <HallenAnsichten ansichten={ansichten} />
        <HallenUhr className={a.uhr} hinweisKlasse={a.halleVeraltet} />
      </div>
      <div><Grundriss plan={plan} fahrzeuge={fahrzeuge} /></div>
      {zurueck ? <p className={a.halleFuss}><Link href={`/hallenplan?${new URLSearchParams({ standort: plan.standort })}`}>zurück zum Hallenplan</Link></p> : null}
    </main>
  );
}
