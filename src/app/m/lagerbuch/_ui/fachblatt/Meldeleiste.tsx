"use client";

import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { Fachpflege } from "./useFachpflege";
import s from "./fachblatt.module.css";

/** Die Meldung unten am Rand: was gerade geschah, „Für alle" und „Rückgängig". */
export function Meldeleiste({ pflege }: { pflege: Fachpflege }) {
  const m = pflege.meldung;
  return (
    <div className={s.meldeplatz} role={m?.fehler ? "alert" : "status"}>
      {m ? (
        <div className={s.meldung} data-fehler={m.fehler || undefined} data-rolle="fach-meldung">
          <span>{m.text}</span>
          <div>
            {m.weiter ? (
              <button type="button" onClick={() => { const w = m.weiter!; pflege.schliesse(); void pflege.tue(w.tat, w.danach, m.zurueck); }}>
                {m.weiter.text}
              </button>
            ) : null}
            {m.zurueck ? <button type="button" onClick={() => pflege.rueckgaengig(m.zurueck!)}>Rückgängig</button> : null}
            <button type="button" aria-label="Meldung schließen" onClick={pflege.schliesse}><Icons8Ikone name="close" groesse={16} /></button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
