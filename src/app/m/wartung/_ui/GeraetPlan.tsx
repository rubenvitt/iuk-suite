"use client";

import { useRef, useState } from "react";
import { App, Button } from "antd";
import { geraetPlanSpeichernAction } from "../_actions/verwaltung";
import type { GeraetPlanEingabe } from "../_lib/eingabe";
import type { GeraetZeile } from "../_lib/typen";
import { oft, schrittFaellig, vorschau, type GeraetSchritt, type PlanSchritt } from "../_lib/wartungsplan";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import { Tafel } from "./Tafel";
import { useSpeicher } from "./useSpeicher";

const nurSchritt = (s: PlanSchritt): PlanSchritt => ({ id: s.id, text: s.text, hinweis: s.hinweis, monate: s.monate, stunden: s.stunden, anlass: s.anlass, seit: s.seit });

/** Was das Gerät anders macht als sein Wartungsplan, für `geraetPlanSpeichernAction`. */
export function geraetPlanAus(schritte: readonly GeraetSchritt[]): GeraetPlanEingabe {
  return {
    schritte: schritte.filter((s) => !s.nurHier && (!s.an || s.abweichend))
      .map((s) => ({ id: s.id, an: s.an, eigenes: s.an && s.abweichend ? { monate: s.monate, stunden: s.stunden } : null, seit: s.seit })),
    eigene: schritte.filter((s) => s.nurHier).map((s) => ({ ...nurSchritt(s), text: s.text.trim() || "Schritt" })),
  };
}

/** Der Wartungsplan am Gerät (IDA-520): Schritte abwählen und eigene ergänzen; darüber die Termine der nächsten zwölf Monate. */
export function GeraetPlan({ g, heute }: { g: GeraetZeile; heute: string }) {
  const { message } = App.useApp();
  const { melde } = useRueckgaengig();
  const [schritte, setSchritte] = useState(g.schritte);
  const jetzt = useRef(schritte);
  const zuletzt = useRef(schritte);
  const speicher = useSpeicher<GeraetSchritt[]>({
    sende: (w) => geraetPlanSpeichernAction(g.id, geraetPlanAus(w)),
    gespeichert: (w) => { zuletzt.current = w; },
    abgelehnt: (fehler) => {
      message.error(fehler);
      jetzt.current = zuletzt.current;
      setSchritte(zuletzt.current);
    },
  });
  // Nach dem Speichern rechnet der Server die Termine neu; solange noch etwas hinausgeht, gilt der Stand im Browser.
  const [vomServer, setVomServer] = useState(g.schritte);
  if (vomServer !== g.schritte && speicher.zustand === "ok") {
    setVomServer(g.schritte);
    setSchritte(g.schritte);
  }
  const aendere = (neu: GeraetSchritt[], was?: string, ms = 0) => {
    const alt = schritte;
    jetzt.current = neu;
    setSchritte(neu);
    speicher.plane(neu, ms);
    if (was) melde(was, () => aendere(alt));
  };

  const setzeListe = (l: PlanSchritt[], was?: string) => {
    const alt = new Map(schritte.map((s) => [s.id, s]));
    const neu = l.flatMap((s): GeraetSchritt[] => {
      const a = alt.get(s.id);
      if (a && !a.nurHier) return [];
      const basis = a ?? { ...s, an: true, nurHier: true, abweichend: false, letzte: null, faelligAm: null, faelligBeiStunden: null, reststunden: null };
      const geaendert = !a || a.monate !== s.monate || a.stunden !== s.stunden || a.anlass !== s.anlass;
      return [{ ...basis, ...nurSchritt(s), ...(geaendert ? { faelligAm: s.anlass ? null : schrittFaellig(s, basis.letzte, heute), faelligBeiStunden: null, reststunden: null } : {}) }];
    });
    aendere([...schritte.filter((s) => !s.nurHier), ...neu], was, was || neu.length !== schritte.filter((s) => s.nurHier).length ? 0 : 700);
  };
  const kipp = (id: string) => aendere(schritte.map((s) => (s.id === id ? { ...s, an: !s.an } : s)));

  if (g.staende.length > 0 && schritte.length === 0 && !g.aktiv) return null;
  return (
    <div>
      {speicher.zustand === "fehler" && <Button danger onClick={() => void speicher.nochmal()}>Nicht gespeichert, noch einmal</Button>}
      <Tafel
        schritte={schritte} setSchritte={setzeListe} heute={heute} mitStunden={g.stundenPflicht} platz={`Nur für ${g.name}`}
        termine={(an) => vorschau(an as GeraetSchritt[], heute)}
        kipp={kipp} aus={new Set(schritte.filter((s) => !s.an).map((s) => s.id))} nurHier={new Set(schritte.filter((s) => s.nurHier).map((s) => s.id))}
        hinweis={(id) => { const s = schritte.find((x) => x.id === id); return s?.abweichend && s.an ? `Nur hier ${oft(s)}` : null; }}
      />
    </div>
  );
}
