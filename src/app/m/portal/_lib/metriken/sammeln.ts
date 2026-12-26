/**
 * DIE FACHLICHEN KENNZAHLEN DER SUITE, eingesammelt für Grafana (IDA-483). Kein "use client".
 *
 * Je Modul eine Quelle (`<modul>/_lib/metriken.ts`, Vertrag `core/metriken`), dazu die offenen Fristen aus
 * „Was steht an" (`faelligkeiten/quellen.ts`) — gezählt, nie mit Titel oder Person. Das Portal liest keine
 * fremde Datenbank.
 *
 * Eine Quelle, die wirft, fehlt in diesem Abruf und steht als `einsatzbereit_metriken_fehler{quelle}` = 1 da;
 * die anderen kommen trotzdem.
 */
import { zaehle, type Messreihe } from "@/core/metriken";
import { lagerbuchMetriken } from "@/app/m/lagerbuch/_lib/metriken";
import { wartungMetriken } from "@/app/m/wartung/_lib/metriken";
import { QUELLEN } from "../faelligkeiten/quellen";

export interface MetrikQuelle {
  name: string;
  lesen: (jetzt: Date) => Messreihe[];
}

function faelligkeiten(jetzt: Date): Messreihe[] {
  const werte = QUELLEN.flatMap((q) =>
    zaehle(q.lesen(jetzt), (f) => ({ modul: q.modul, art: f.art, dringlichkeit: f.dringlichkeit, wo: f.wo ?? "" })),
  );
  return [{
    name: "einsatzbereit_faelligkeiten",
    hilfe: "Offene Fristen aus „Was steht an“ je Modul, Art, Dringlichkeit und Ort.",
    typ: "gauge",
    werte,
  }];
}

export const METRIK_QUELLEN: readonly MetrikQuelle[] = [
  { name: "faelligkeiten", lesen: faelligkeiten },
  { name: "lagerbuch", lesen: () => lagerbuchMetriken() },
  { name: "wartung", lesen: () => wartungMetriken() },
];

export function sammleMetriken(jetzt: Date = new Date(), quellen: readonly MetrikQuelle[] = METRIK_QUELLEN): Messreihe[] {
  const reihen: Messreihe[] = [];
  const fehler: Messreihe = { name: "einsatzbereit_metriken_fehler", hilfe: "1, wenn eine Quelle in diesem Abruf gescheitert ist.", typ: "gauge", werte: [] };
  const dauer: Messreihe = { name: "einsatzbereit_metriken_dauer_sekunden", hilfe: "Wie lange eine Quelle in diesem Abruf gerechnet hat.", typ: "gauge", werte: [] };
  for (const q of quellen) {
    const start = performance.now();
    try {
      reihen.push(...q.lesen(jetzt));
      fehler.werte.push({ labels: { quelle: q.name }, wert: 0 });
    } catch (e) {
      console.error(`[metriken] Quelle ${q.name} gescheitert:`, e);
      fehler.werte.push({ labels: { quelle: q.name }, wert: 1 });
    }
    dauer.werte.push({ labels: { quelle: q.name }, wert: (performance.now() - start) / 1000 });
  }
  return [...reihen, fehler, dauer];
}
