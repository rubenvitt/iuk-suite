"use client";

import { useState } from "react";
import { Button, Checkbox, InputNumber } from "antd";
import { randomId } from "@/core/zufallsId";
import { TEIL_MAX, type PlanTeil } from "../../_lib/halle/regeln";
import { ausVorlage, plaetzeHoechstens } from "../../_lib/halle/zeichnen";
import { Waende, teilKlasse, teilStil, TeilInhalt } from "./Grundriss";
import { MassFeld } from "./MassFeld";
import s from "./halle.module.css";

/** Der Anfang eines Grundrisses (IDA-497): Maße der Halle und Zahl der Stellplätze, daneben sofort das Bild davon. */
export function Startvorlage({ uebernimm }: { uebernimm: (teile: PlanTeil[]) => void }) {
  const [breite, setBreite] = useState(2000);
  const [laenge, setLaenge] = useState(1200);
  const [wunsch, setPlaetze] = useState(4);
  const [tore, setTore] = useState(true);
  const hoechstens = plaetzeHoechstens(breite);
  const plaetze = Math.min(wunsch, hoechstens);
  const teile = ausVorlage({ breite, laenge, plaetze, tore }, () => "");
  const bild = { breite: breite + 100, laenge: laenge + 100 };
  const imBild = teile.map((t, i) => ({ ...t, id: `v${i}`, x: t.x + 50, y: t.y + 50 }));
  return (
    <div className={s.vorlage} data-rolle="startvorlage">
      <div className={s.gruppe}>
        <h2>Neue Halle</h2>
        <div className={s.zwei}>
          <MassFeld id="hp-start-breite" wort="Breite" wert={breite} min={300} max={TEIL_MAX} setze={(cm) => setBreite(cm!)} />
          <MassFeld id="hp-start-laenge" wort="Länge" wert={laenge} min={300} max={TEIL_MAX} setze={(cm) => setLaenge(cm!)} />
        </div>
        <div className={s.feld}>
          <label htmlFor="hp-start-plaetze">Stellplätze nebeneinander</label>
          <InputNumber id="hp-start-plaetze" min={0} max={hoechstens} precision={0} value={plaetze} onChange={(n) => setPlaetze(n ?? 0)} style={{ width: "100%" }} />
        </div>
        <Checkbox checked={tore} onChange={(e) => setTore(e.target.checked)}>Tor vor jedem Stellplatz</Checkbox>
        <Button type="primary" onClick={() => uebernimm(ausVorlage({ breite, laenge, plaetze, tore }, randomId))}>Übernehmen</Button>
        <Button onClick={() => uebernimm([])}>Leer anfangen</Button>
      </div>
      <div className={s.vorlagenBild} aria-hidden>
        <div className={s.flaeche} style={{ width: "100%", maxWidth: `calc(60dvh * ${bild.breite / bild.laenge})`, aspectRatio: bild.breite / bild.laenge }}>
          <Waende plan={{ ...bild, teile: imBild }} />
          {imBild.map((t) => <div key={t.id} className={teilKlasse(t)} style={teilStil(t, bild)}><TeilInhalt t={t} f={undefined} teile={imBild} /></div>)}
        </div>
      </div>
    </div>
  );
}
