"use client";

import { useMemo } from "react";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { vorschauFragen } from "../../_lib/umfrage/baukasten";
import { strukturSignatur, type Frage } from "../../_lib/umfrage/fragen";
import { Formular } from "./Formular";
import s from "./baukasten.module.css";

/**
 * DIE LIVE-VORSCHAU: dieselbe Komponente wie auf der öffentlichen Seite (`Formular` mit `vorschau`, sendet nie),
 * in derselben Hülle (`.ab-seite`/`.ab-blatt` aus `oeffentlich.css`, hell/dunkel über `data-theme`). Leere
 * Texte bekommen Platzhalter, sonst stünde eine Frage als leere Fläche da.
 *
 * Ändert sich die STRUKTUR (Art, Optionen, Grenzen), beginnt das Formular frisch (`key`): eine schon getippte
 * Vorschau-Antwort passte sonst nicht mehr zur Frage. Reine Textänderungen lassen die Eingaben stehen.
 */
export function Vorschau({ titel, einleitung, abschluss, fragen }: { titel: string; einleitung: string; abschluss: string; fragen: Frage[] }) {
  const angezeigt = useMemo(() => vorschauFragen(fragen), [fragen]);
  return (
    <div>
      <div className={s.vorschauKopf}>
        <h2 className={s.vorschauTitel}><Icons8Ikone name="eye" groesse={16} />Vorschau</h2>
        <span className={s.neben}>So sehen Teilnehmende die Umfrage. Hier wird nichts gesendet.</span>
      </div>
      <div className={s.vorschau} data-rolle="vorschau">
        <div className="ab-seite">
          <div className="ab-fahne" aria-hidden="true" />
          <div className="ab-blatt">
            <div className="ab-kopf">
              <p className="ab-kicker">
                Umfrage
                <span className="ab-wortzeichen">Einsatzbereit</span>
              </p>
              <p className={`ab-titel ${s.vorschauTitelText}`}>{titel.trim() || "Umfrage ohne Titel"}</p>
            </div>
            <Formular key={strukturSignatur(fragen)} fragen={angezeigt} einleitung={einleitung} abschluss={abschluss} vorschau />
          </div>
        </div>
      </div>
    </div>
  );
}
