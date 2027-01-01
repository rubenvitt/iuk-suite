"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Drawer } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import type { Verbunden } from "../../_lib/lesepfade/karten";
import { Ikone } from "../ikonen";
import modul from "../verwaltung.module.css";
import type { Fachpflege } from "./useFachpflege";
import s from "./fachblatt.module.css";

/** Wer diese Vorlage nutzt und wo es anders ist (IDA-538). Was eine Einheit bewusst anders hat, lässt „Auf alle übertragen" stehen. */
export function VerbundeneEinheiten({ daten, pflege }: { daten: Verbunden; pflege: Fachpflege }) {
  const [offen, setOffen] = useState(false);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const offeneUnterschiede = daten.einheiten.some((e) => e.anders.some((a) => !a.bewusst));
  const dazu = () => {
    const namen = daten.weitere.filter((e) => wahl.has(e.id)).map((e) => e.name);
    setOffen(false);
    void pflege.tue({ art: "verbinden", einheiten: [...wahl] }, `${namen.length === 1 ? namen[0]! : `${namen.length} Einheiten`} dazugenommen`);
  };
  return (
    <section className={s.abschnitt} data-rolle="verbunden" aria-label="Fahrzeuge mit dieser Vorlage">
      <header>
        <h2>Fahrzeuge mit dieser Vorlage</h2>
        <div className={s.taten}>
          {offeneUnterschiede ? <Button onClick={() => void pflege.tue({ art: "uebertragen" }, "Auf alle übertragen")}>Auf alle übertragen</Button> : null}
          {daten.weitere.length > 0 ? <Button icon={<Ikone name="plus" groesse={16} />} onClick={() => { setWahl(new Set()); setOffen(true); }}>Dazunehmen</Button> : null}
        </div>
      </header>
      <div className={s.flaeche}>
        {daten.einheiten.map((e) => (
          <div key={e.id} className={s.zeile}>
            <span className={s.haupt}>
              <Link href={e.href}><strong>{e.name}</strong></Link>
              <span>
                {[
                  e.aktiv ? "" : "außer Dienst",
                  e.anders.length > 0 ? e.anders.map((a) => `${a.name}: ${a.hier} statt ${a.vorlage}`).join(", ") : "wie die Vorlage",
                ].filter(Boolean).join(", ")}
              </span>
            </span>
            {e.anders.length > 0 ? (
              <Button onClick={() => void pflege.tue({ art: "angleichen" }, `${e.name} ist wieder wie die Vorlage`, null, { art: "einheit", id: e.id })}>Angleichen</Button>
            ) : null}
          </div>
        ))}
        {daten.einheiten.length === 0 ? <p className={s.ruhe}>Noch kein Fahrzeug</p> : null}
      </div>
      <Drawer
        open={offen} onClose={() => setOffen(false)} title="Dazunehmen" size={flyinBreite(440)} rootClassName={modul.modul}
        autoFocus={false} focusable={{ focusTriggerAfterClose: false }} destroyOnHidden
        footer={<Button type="primary" block disabled={wahl.size === 0} onClick={dazu}>{wahl.size > 1 ? `${wahl.size} dazunehmen` : "Dazunehmen"}</Button>}
      >
        <div className={s.blattInhalt}>
          <div className={s.liste}>
            {daten.weitere.map((e) => {
              const an = wahl.has(e.id);
              return (
                <button
                  key={e.id} type="button" className={s.zeile} role="checkbox" aria-checked={an}
                  onClick={() => { const w = new Set(wahl); if (!w.delete(e.id)) w.add(e.id); setWahl(w); }}
                >
                  <span className={s.hak}>{an ? <Ikone name="haken" groesse={16} /> : null}</span>
                  <span className={s.haupt}><strong>{e.name}</strong>{e.bisher ? <span>{`bisher ${e.bisher}`}</span> : null}</span>
                </button>
              );
            })}
          </div>
        </div>
      </Drawer>
    </section>
  );
}
