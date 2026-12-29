"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Ikone } from "./ikonen";
import s from "./helfer.module.css";

/**
 * IDA-490 — „Mehr“ auf der Auswahl nach dem Fahrzeug-QR: eine ruhige Zeile, die weitere Wege aufklappt
 * (Voll-Check …). Nur serialisierbare Props; die Wege sind fertige Adressen der Seite.
 */
export function MehrZeile({ wege }: { wege: { href: string; text: string; rolle: string }[] }) {
  const [offen, setOffen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button" className={`${s.zeile} ${s.zeileKnopf} ${s.wahlZeile}`} aria-expanded={offen} aria-controls={id}
        onClick={() => setOffen((o) => !o)} data-rolle="wahl-mehr"
      >
        <span className={s.zeileHaupt}><span className={s.wahlText}>Mehr</span></span>
        <Ikone name={offen ? "zuklappen" : "aufklappen"} groesse={18} />
      </button>
      <div id={id} hidden={!offen} data-rolle="wahl-mehr-liste">
        {wege.map((w) => (
          <Link key={w.href} className={`${s.zeile} ${s.wahlZeile} ${s.wahlUnter}`} href={w.href} data-rolle={w.rolle}>
            <span className={s.zeileHaupt}><span className={s.wahlText}>{w.text}</span></span>
            <Ikone name="chevron-rechts" groesse={16} />
          </Link>
        ))}
      </div>
    </>
  );
}
