"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { ModulNeuigkeitenDaten, Notizblock } from "@/app/m/portal/_lib/modulNeuigkeiten";
import { merkeModulNeuigkeitenGelesenAction } from "@/app/m/portal/modulNeuigkeitenAktion";
import s from "./modulNeuigkeiten.module.css";

/** So lange läuft das Zuklappen der ganzen Zeile (`.huelle` im CSS), bevor sie aus dem DOM geht. */
const WEG_NACH_MS = 420;

type Phase = "da" | "geht" | "weg";

/**
 * NEUIGKEITEN IM MODUL — eine leise Zeile über dem Inhalt, nur wenn es für diese Person im Modul
 * etwas Ungelesenes gibt (die Auswahl trifft der Server, `portal/_lib/modulNeuigkeiten.ts`).
 *
 * Zu: Megafon mit Punkt, „Neu in <Modul>", darunter der Titel der jüngsten Notiz. Ein Tipp klappt die
 * Notizen auf (höchstens drei) — und ZÄHLT ALS GELESEN: der Stand wird sofort gemerkt, damit der
 * Hinweis auf der nächsten Seite nicht wieder dasteht. Wer danach zuklappt oder das Kreuz nimmt,
 * schickt die Zeile weg; sie faltet sich mit der Feder zusammen, statt zu verschwinden.
 *
 * Liegt AUSSERHALB von `Seitenwechsel`: beim Pfadwechsel im Modul steht sie still und behält ihren
 * Zustand. Bewegung nur über CSS, `prefers-reduced-motion` schaltet sie suiteweit ab (`globals.css`).
 */
export function ModulNeuigkeiten({ daten }: { daten: ModulNeuigkeitenDaten }) {
  const pfad = usePathname();
  const [offen, setOffen] = useState(false);
  const [phase, setPhase] = useState<Phase>("da");
  const gemerkt = useRef(false);
  const koerperId = useId();

  const aufNeuigkeitenSeite = daten.ausblendenAuf !== null && pfad.startsWith(daten.ausblendenAuf);

  // Wer im Portal die Neuigkeiten aufruft, hat sie gesehen (`merkeNeuigkeitenGesehenAction`) — der
  // Hinweis kommt beim Zurückgehen nicht wieder, obwohl das Layout darüber nicht neu rendert. Im Render
  // gesetzt, nicht im Effekt: so steht er auch keinen Frame lang auf der Seite.
  const [warAufSeite, setWarAufSeite] = useState(false);
  if (aufNeuigkeitenSeite && !warAufSeite) setWarAufSeite(true);

  useEffect(() => {
    if (phase !== "geht") return;
    const t = window.setTimeout(() => setPhase("weg"), WEG_NACH_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "weg" || aufNeuigkeitenSeite || warAufSeite) return null;

  function merken() {
    if (gemerkt.current) return;
    gemerkt.current = true;
    merkeModulNeuigkeitenGelesenAction(daten.modul).catch(() => {
      // Nicht gemerkt: dann steht der Hinweis beim nächsten Laden eben noch einmal da.
      gemerkt.current = false;
    });
  }

  function wegschicken() {
    merken();
    setPhase("geht");
  }

  function umschalten() {
    if (offen) {
      setOffen(false);
      wegschicken();
      return;
    }
    setOffen(true);
    merken();
  }

  const [neueste] = daten.eintraege;
  const weitere = daten.anzahl - daten.eintraege.length;

  return (
    <section
      className={s.hinweis}
      data-testid="modul-neuigkeiten"
      data-phase={phase}
      data-offen={offen ? "ja" : undefined}
      aria-label={`Neuigkeiten in ${daten.modulTitel}`}
    >
      <div className={s.huelle}>
        <div className={s.rahmen}>
          <div className={s.kopf}>
            <button
              type="button"
              className={s.umschalter}
              aria-expanded={offen}
              aria-controls={koerperId}
              data-testid="modul-neuigkeiten-umschalter"
              onClick={umschalten}
            >
              <span className={s.marke} aria-hidden="true">
                <Icons8Ikone name="megaphone" groesse={18} />
                <span className={s.punkt} />
              </span>
              <span className={s.texte}>
                <span className={s.zeile1}>Neu in {daten.modulTitel}</span>
                <span className={s.vorschau}>{neueste.titel}</span>
              </span>
              {daten.anzahl > 1 ? (
                <span className={s.anzahl} data-testid="modul-neuigkeiten-anzahl">
                  {daten.anzahl}
                </span>
              ) : null}
              <span className={s.pfeil} aria-hidden="true">
                <Icons8Ikone name="chevron-down" groesse={16} />
              </span>
            </button>
            <button
              type="button"
              className={s.schliessen}
              aria-label="Gelesen"
              title="Gelesen"
              data-testid="modul-neuigkeiten-schliessen"
              onClick={wegschicken}
            >
              <Icons8Ikone name="close" groesse={16} />
            </button>
          </div>

          <div id={koerperId} className={s.koerper} inert={!offen} aria-hidden={!offen}>
            <div className={s.koerperInnen}>
              <ol className={s.liste}>
                {daten.eintraege.map((n, i) => (
                  <li
                    key={n.slug}
                    className={s.notiz}
                    style={{ "--i": i } as React.CSSProperties}
                    data-testid="modul-neuigkeit"
                  >
                    <time className={s.datum} dateTime={n.datum}>
                      {n.datumText}
                    </time>
                    <strong className={s.titel}>{n.titel}</strong>
                    {n.inhalt.map((block, j) => (
                      <Block key={j} block={block} />
                    ))}
                  </li>
                ))}
              </ol>
              {daten.alleHref ? (
                <div className={s.fuss}>
                  <a className={s.alle} href={daten.alleHref} onClick={merken}>
                    {weitere > 0 ? `${weitere} weitere in den Neuigkeiten` : "Alle Neuigkeiten"}
                    <Icons8Ikone name="arrow-right" groesse={14} />
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Wie `portal/_ui/NeuigkeitenListe.tsx`, nur ohne antd — die Zeile hängt über jedem Modul. */
function Block({ block }: { block: Notizblock }) {
  switch (block.art) {
    case "absatz":
      return <p className={s.absatz}>{block.text}</p>;
    case "liste":
      return (
        <ul className={s.punkte}>
          {block.punkte.map((punkt, i) => (
            <li key={i}>{punkt}</li>
          ))}
        </ul>
      );
    case "hinweis":
      return (
        <p className={s.handlung} data-testid="modul-neuigkeit-hinweis">
          <Icons8Ikone name="info" groesse={14} />
          <span>{block.text}</span>
        </p>
      );
    default: {
      const unbekannt: never = block;
      return unbekannt;
    }
  }
}
