"use client";

import { useState } from "react";
import { App, Button, Card } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { geraetPlanSpeichernAction } from "../_actions/verwaltung";
import { WER_TEXT, type FristStand } from "../_lib/fristen";
import type { PlanPunkt, PruefartZeile } from "../_lib/pruefplan";
import type { GeraetZeile } from "../_lib/typen";
import { oft } from "../_lib/wartungsplan";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import { Pillen } from "./Tafel";
import { Chip, datum, STUFE_FARBE, stundenText } from "./teile";
import { useAktion } from "./useAktion";
import p from "./pult.module.css";

type Punkt = { id: string; an: boolean; eigenes: { monate: number | null; stunden: number | null } | null };
const punkteAus = (plan: readonly PlanPunkt[]): Punkt[] => plan.map((x) => ({ id: x.pruefart.id, an: x.an, eigenes: x.eigenes }));

/** Was jemand anderes an diesem Gerät macht (MTK, Elektroprüfung …): eintragen, abwählen, dazunehmen, anderes Intervall. */
export function FremdePruefungen({ g, staende, katalog, onEintragen, laeuft }: {
  g: GeraetZeile;
  staende: FristStand[];
  katalog: PruefartZeile[];
  onEintragen: (f: FristStand) => void;
  laeuft: boolean;
}) {
  const { message } = App.useApp();
  const { melde } = useRueckgaengig();
  const aktion = useAktion();
  const [offen, setOffen] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const jetzt = punkteAus(g.plan);
  const da = new Set(jetzt.map((x) => x.id));
  const wahl = katalog.filter((k) => !da.has(k.id));

  const speichere = (l: Punkt[], was: string) => {
    const alt = jetzt;
    aktion.fuehreAus(() => geraetPlanSpeichernAction(g.id, { pruefungen: l }), null, () => {
      melde(was, async () => {
        const r = await geraetPlanSpeichernAction(g.id, { pruefungen: alt }).catch(() => null);
        if (!r?.ok) message.error(r?.fehler ?? "Das Zurücknehmen ging nicht durch. Bitte noch einmal versuchen.");
      });
    });
  };
  const setze = (x: PlanPunkt, t: Partial<Punkt>, was: string) => speichere(jetzt.map((y) => (y.id === x.pruefart.id ? { ...y, ...t } : y)), was);

  if (g.plan.length === 0 && wahl.length === 0) return null;
  return (
    <Card title="Macht jemand anderes">
      {g.plan.map((x) => {
        const f = staende.find((y) => y.vorlage.id === x.pruefart.id);
        const auf = offen === x.pruefart.id;
        return (
          <div key={x.pruefart.id} className={p.fremd} data-pruefung={x.pruefart.id} data-weg={x.an ? undefined : ""}>
            <div className={p.paar}>
              <strong>{x.pruefart.name}</strong>
              {f && <Chip farbe={f.stufe === "ok" ? "grau" : STUFE_FARBE[f.stufe]}>{f.text}</Chip>}
            </div>
            <span className={p.leise}>
              {x.an ? `${WER_TEXT[x.pruefart.wer]}, ${oft(x.vorlage ?? x.takt)}` : "Gilt hier nicht"}
              {f?.letzte ? `, zuletzt ${datum(f.letzte.am)}${f.letzte.stunden != null ? ` bei ${stundenText(f.letzte.stunden)}` : ""}` : ""}
            </span>
            {auf && x.an && (
              <Pillen
                name={`${x.pruefart.name}: wie oft`} monate={(x.eigenes ?? x.takt).monate}
                setMonate={(m) => m && setze(x, { eigenes: m === x.takt.monate ? null : { monate: m, stunden: (x.eigenes ?? x.takt).stunden } }, `${x.pruefart.name}: ${oft({ monate: m, stunden: null })}`)}
              />
            )}
            {g.aktiv && (
              <div className={p.paar}>
                {x.an && f ? <Button disabled={laeuft} onClick={() => onEintragen(f)}>Erledigt eintragen</Button> : <Button disabled={aktion.laeuft} onClick={() => setze(x, { an: true }, `${x.pruefart.name} gilt wieder`)}>Gilt hier doch</Button>}
                {x.an && (auf
                  ? <Button type="text" disabled={aktion.laeuft} onClick={() => { setOffen(null); setze(x, { an: false, eigenes: null }, `${x.pruefart.name} gilt hier nicht`); }}>Gilt hier nicht</Button>
                  : <Button type="text" aria-label={`${x.pruefart.name} anpassen`} icon={<Icons8Ikone name="sliders" groesse={18} />} onClick={() => setOffen(x.pruefart.id)} />)}
              </div>
            )}
          </div>
        );
      })}
      {g.aktiv && wahl.length > 0 && (neu ? (
        <div className={p.chips} role="group" aria-label="Prüfung hinzufügen">
          {wahl.map((k) => <button key={k.id} type="button" onClick={() => { setNeu(false); speichere([...jetzt, { id: k.id, an: true, eigenes: null }], `${k.name} hinzugefügt`); }}>{k.name}</button>)}
        </div>
      ) : <Button type="text" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => setNeu(true)}>Prüfung hinzufügen</Button>)}
    </Card>
  );
}
