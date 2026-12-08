"use client";

import { useEffect, useRef, useState } from "react";
import type { WahlArt } from "../../_lib/wahl/art";
import { BEAMER_TAKT_MS, type BeamerStand } from "../../_lib/wahl/beamer";
import { ergebnisAnzeige, type ErgebnisKandidat } from "../../_lib/wahl/ergebnisAnzeige";
import { ErgebnisKarte } from "../../_ui/wahl/ErgebnisKarte";
import s from "../beamer.module.css";

/** Umfang des Rings (r = 44 im viewBox 100). */
const RING_UMFANG = 2 * Math.PI * 44;

const ADRESSE_WEG = "Diese Beamer-Adresse gilt nicht mehr.";

export type BeamerWahl = { titel: string; art: WahlArt; plaetze: number; kandidaten: ErgebnisKandidat[] };

/** Der Weg neben der Seite (`/beamer/<g>` → `/beamer/<g>/stand`), auch hinter dem Host-Rewrite. */
function standWeg(): string {
  return `${window.location.pathname.replace(/\/+$/, "")}/stand`;
}

function Ring({ abgegeben, ausgegeben }: { abgegeben: number; ausgegeben: number }) {
  const anteil = ausgegeben > 0 ? Math.min(1, abgegeben / ausgegeben) : 0;
  return (
    <div className={s.ring}>
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <circle className={s.ringSpur} cx="50" cy="50" r="44" />
        <circle
          className={s.ringWert}
          cx="50"
          cy="50"
          r="44"
          strokeDasharray={RING_UMFANG}
          strokeDashoffset={RING_UMFANG * (1 - anteil)}
        />
      </svg>
      <p className={s.ringText} aria-live="polite" aria-atomic="true">
        <span className={s.ringZahl}>{abgegeben}</span>
        <span className={s.ringVon}>von {ausgegeben}</span>
      </p>
    </div>
  );
}

/**
 * DIE BEAMER-ANSICHT EINER WAHL (Spec Teil 1, „Ergebnis“; Gestaltung nach `docs/design/feedback-live-quiz.md`).
 * Fragt alle 3 s den Stand ab (`stand`), aber nur, solange das Dokument sichtbar ist; beim Zurückkommen
 * sofort. Nach „Ausgezählt“ ändert sich nichts mehr — dann ruht die Abfrage.
 *
 * Offen: groß der Ring „12 von 20“. Geschlossen: derselbe Ring, darunter „Das Ergebnis kommt nach der
 * Auszählung.“ Ausgezählt: die Enthüllung — `ErgebnisKarte` in der Beamer-Variante, die Balken wachsen ein.
 * Wer was gewählt hat, steht nirgends, weil der Stand es nicht enthält.
 */
export function Beamer({ wahl, anfang, codeAdresse }: { wahl: BeamerWahl; anfang: BeamerStand; codeAdresse: string }) {
  const [stand, setStand] = useState(anfang);
  const [getrennt, setGetrennt] = useState(false);
  const [weg, setWeg] = useState(false);
  const fertig = stand.status === "ausgezaehlt" || weg;
  const anfrage = useRef(0);

  useEffect(() => {
    if (fertig) return;
    let wecker: ReturnType<typeof setTimeout> | undefined;
    let aus = false;

    async function hole() {
      clearTimeout(wecker);
      if (document.visibilityState !== "visible") return;
      const nr = (anfrage.current += 1);
      try {
        const r = await fetch(standWeg(), { cache: "no-store" });
        if (aus || nr !== anfrage.current) return;
        if (r.status === 404) { setWeg(true); return; }
        if (!r.ok) throw new Error(String(r.status));
        setStand((await r.json()) as BeamerStand);
        setGetrennt(false);
      } catch {
        // Eine überholte Anfrage startet keine zweite Kette — die neuere plant selbst weiter.
        if (aus || nr !== anfrage.current) return;
        setGetrennt(true);
      }
      if (!aus) wecker = setTimeout(hole, BEAMER_TAKT_MS);
    }

    function sichtbar() {
      if (document.visibilityState === "visible") void hole();
      else clearTimeout(wecker);
    }

    wecker = setTimeout(hole, BEAMER_TAKT_MS);
    document.addEventListener("visibilitychange", sichtbar);
    return () => {
      aus = true;
      clearTimeout(wecker);
      document.removeEventListener("visibilitychange", sichtbar);
    };
  }, [fertig]);

  const ergebnis = stand.status === "ausgezaehlt" && stand.ergebnis
    ? ergebnisAnzeige({ ...wahl, ausgegeben: stand.ausgegeben }, stand.ergebnis)
    : null;

  return (
    <div className={s.seite}>
      <div className={s.fahne} aria-hidden="true" />
      <div className={s.innen}>
        <header className={s.kopf}>
          <p className={s.kicker}>
            <span>{ergebnis ? "Ergebnis der Wahl" : "Geheime Wahl"}</span>
            <span className={s.wortzeichen}>Einsatzbereit</span>
          </p>
          <h1 className={s.titel}>{wahl.titel}</h1>
        </header>

        {weg ? (
          <p className={s.meldung} role="alert">{ADRESSE_WEG}</p>
        ) : ergebnis ? (
          <main className={s.ergebnis}>
            <ErgebnisKarte anzeige={ergebnis} variante="beamer" />
          </main>
        ) : stand.status === "entwurf" ? (
          <main className={s.mitte}>
            <p className={s.gross}>Die Wahl beginnt gleich.</p>
          </main>
        ) : (
          <main className={s.mitte}>
            <Ring abgegeben={stand.abgegeben} ausgegeben={stand.ausgegeben} />
            <p className={s.unterRing}>
              {stand.status === "offen"
                ? `${stand.abgegeben === 1 ? "Stimme" : "Stimmen"} abgegeben`
                : "Die Wahl ist geschlossen. Das Ergebnis kommt nach der Auszählung."}
            </p>
            {stand.status === "offen" ? (
              <p className={s.hinweis}>
                Code eintippen: <span className={s.adresse}>{codeAdresse}</span>
              </p>
            ) : null}
          </main>
        )}

        <footer className={s.fuss}>
          <span>Geheim — wer was gewählt hat, sieht niemand.</span>
          {getrennt && !fertig ? <span className={s.getrennt}>Verbindung unterbrochen — versucht es weiter</span> : null}
        </footer>
      </div>
    </div>
  );
}
