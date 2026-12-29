"use client";

import Link from "next/link";
import { Card, Select } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { stellplatzSetzenAction } from "../../_actions/technik";
import type { StellplatzWahl } from "../../_lib/halle/regeln";
import a from "../akte/akte.module.css";
import { useAktion } from "../akte/useAktion";
import s from "./halle.module.css";

const schluessel = (p: StellplatzWahl) => `${p.planId}/${p.platzId}`;

/** Der Stellplatz in der Fahrzeugakte (IDA-497). Ohne Stellplätze am Standort steht die Karte nicht da. */
export function StellplatzKarte({ fahrzeugId, titel, standort, plaetze, darfVerwalten }: { fahrzeugId: string; titel: string; standort: string; plaetze: StellplatzWahl[]; darfVerwalten: boolean }) {
  const { laeuft, fuehreAus } = useAktion();
  if (plaetze.length === 0) return null;
  const hier = plaetze.find((p) => p.hier);
  const hallen = [...new Map(plaetze.map((p) => [p.planId, p.halle])).entries()];
  const ort = (p: StellplatzWahl) => (hallen.length > 1 ? `${p.halle} · ${p.name}` : p.name);
  const optionen = (planId: string) => plaetze.filter((p) => p.planId === planId).map((p) => ({ value: schluessel(p), label: [p.name, ...p.zuGross, p.belegt ? `belegt: ${p.belegt}` : null].filter(Boolean).join(" · ") }));
  const waehle = (wert: string) => {
    const ziel = plaetze.find((p) => schluessel(p) === wert);
    fuehreAus(() => stellplatzSetzenAction(fahrzeugId, ziel ? { planId: ziel.planId, platzId: ziel.platzId } : null), ziel ? `${titel} steht auf ${ort(ziel)}.` : `${titel} hat keinen Stellplatz mehr.`);
  };
  return (
    <Card title="Stellplatz" data-karte="stellplatz">
      {darfVerwalten ? (
        <Select
          aria-label="Stellplatz" style={{ width: "100%" }} popupMatchSelectWidth={false} loading={laeuft} disabled={laeuft} value={hier ? schluessel(hier) : ""} onChange={waehle}
          options={[{ value: "", label: "kein Stellplatz" }, ...(hallen.length > 1 ? hallen.map(([id, name]) => ({ label: name, title: name, options: optionen(id) })) : optionen(hallen[0][0]))]}
        />
      ) : <p className={a.neben} style={{ margin: 0 }}>{hier ? ort(hier) : "kein Stellplatz"}</p>}
      {hier?.zuGross.map((w) => <strong key={w} className={s.warnung}>{w}</strong>)}
      <div className={a.kartenfuss}>
        <Link href={`/hallenplan?${new URLSearchParams({ standort, ...(hier ? { halle: hier.planId } : {}) })}`} className={a.verweisLink}>Hallenplan<Icons8Ikone name="chevron-right" groesse={16} /></Link>
      </div>
    </Card>
  );
}
