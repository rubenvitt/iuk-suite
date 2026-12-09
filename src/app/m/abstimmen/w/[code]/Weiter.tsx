"use client";

import { useEffect } from "react";
import { fragmentZiel } from "../fragment";
import { Rahmen } from "../Rahmen";
import s from "../stimmzettel.module.css";

/**
 * Setzt einen alten Link `…/w/<CODE>` im Browser auf `…/w#<CODE>` um. `replace`: der alte Eintrag mit dem Code im
 * Pfad verschwindet aus dem Verlauf. Relativ zum eigenen Pfad (`fragmentZiel`), damit es auf dem Modulhost und
 * unter `/m/abstimmen` auf einem fremden Suite-Host gilt.
 */
export function Weiter() {
  useEffect(() => {
    window.location.replace(fragmentZiel(window.location.pathname));
  }, []);
  return (
    <Rahmen kicker="Geheime Wahl" titel="Stimmzettel wird geöffnet …">
      <noscript>
        <p className={s.meldung}>Zum Abstimmen braucht diese Seite JavaScript — deine Stimme wird im Browser verschlüsselt.</p>
      </noscript>
    </Rahmen>
  );
}
