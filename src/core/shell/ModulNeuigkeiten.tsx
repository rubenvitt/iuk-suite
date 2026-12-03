"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { ModulNeuigkeitenDaten, Notizblock } from "@/app/m/portal/_lib/modulNeuigkeiten";
import { merkeModulNeuigkeitenGelesenAction } from "@/app/m/portal/modulNeuigkeitenAktion";
import s from "./modulNeuigkeiten.module.css";

/** So lange läuft das Zusammenfalten (`.huelle` im CSS), bevor die Zeile aus dem DOM geht. */
const WEG_NACH_MS = 420;
/** So lange blendet das Blatt am Desktop aus (`.blatt[data-zu]`). */
const BLATT_ZU_MS = 180;

type Phase = "da" | "geht" | "weg";

/*
 * NEUIGKEITEN IM MODUL — nur wenn es für diese Person im Modul etwas Ungelesenes gibt (die Auswahl
 * trifft der Server, `portal/_lib/modulNeuigkeiten.ts`). ZWEI ORTE, EIN INHALT:
 *
 * - DESKTOP (`MenueNeuigkeiten`): eine Zeile im Menü direkt unter der App — dort steht schon, in
 *   welcher App man ist, und die Neuigkeiten gehören zur App, nicht zur Seite. Ein Tipp öffnet ein
 *   Blatt rechts neben dem Menü. Über dem Inhalt stand vorher eine Karte, die den Seitentitel
 *   wegschob (Betreiberentscheidung 2026-12-03).
 * - TELEFON (`ModulNeuigkeiten`): das Menü liegt hinter dem Ort-Knopf, also steht eine leise Zeile
 *   über dem Inhalt, die nach unten aufklappt.
 *
 * Öffnen ZÄHLT ALS GELESEN — der Stand wird sofort gemerkt, damit der Hinweis auf der nächsten Seite
 * nicht wieder dasteht. Schließen schickt die Zeile weg; sie faltet sich mit der Feder zusammen.
 * Bewegung nur über CSS, `prefers-reduced-motion` schaltet sie suiteweit ab (`globals.css`).
 */

/** Gemeinsamer Zustand beider Orte: Phase, Merken, und weg auf der Neuigkeiten-Seite des Portals. */
function useHinweis(daten: ModulNeuigkeitenDaten) {
  const pfad = usePathname();
  const [phase, setPhase] = useState<Phase>("da");
  const gemerkt = useRef(false);

  // Wer im Portal die Neuigkeiten aufruft, hat sie gesehen (`merkeNeuigkeitenGesehenAction`) — der
  // Hinweis kommt beim Zurückgehen nicht wieder, obwohl das Layout darüber nicht neu rendert. Im Render
  // gesetzt, nicht im Effekt: so steht er auch keinen Frame lang auf der Seite.
  const aufNeuigkeitenSeite = daten.ausblendenAuf !== null && pfad.startsWith(daten.ausblendenAuf);
  const [warAufSeite, setWarAufSeite] = useState(false);
  if (aufNeuigkeitenSeite && !warAufSeite) setWarAufSeite(true);

  useEffect(() => {
    if (phase !== "geht") return;
    const t = window.setTimeout(() => setPhase("weg"), WEG_NACH_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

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

  const weg = phase === "weg" || aufNeuigkeitenSeite || warAufSeite;
  return { phase, weg, merken, wegschicken };
}

/** Telefon: die Zeile über dem Inhalt (ab 768px per CSS aus — dort steht sie im Menü). */
export function ModulNeuigkeiten({ daten }: { daten: ModulNeuigkeitenDaten }) {
  const { phase, weg, merken, wegschicken } = useHinweis(daten);
  const [offen, setOffen] = useState(false);
  const koerperId = useId();

  if (weg) return null;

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

  return (
    <section
      className={`${s.hinweis} ${s.streifen}`}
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
              <Marke />
              <span className={s.texte}>
                <span className={s.zeile1}>Neu in {daten.modulTitel}</span>
                <span className={s.vorschau}>{neueste.titel}</span>
              </span>
              <Anzahl daten={daten} />
              <span className={s.pfeil} aria-hidden="true">
                <Icons8Ikone name="chevron-down" groesse={16} />
              </span>
            </button>
            <Schliessen onClick={wegschicken} />
          </div>

          <div id={koerperId} className={s.koerper} inert={!offen} aria-hidden={!offen}>
            <div className={s.koerperInnen}>
              <NotizListe daten={daten} merken={merken} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Desktop: eine Zeile im Menü unter der App; das Blatt mit den Notizen öffnet sich daneben. Es hängt
 * per Portal an `body` — das Menü verschiebt seine Ebenen per `transform`, und darin wäre
 * `position: fixed` an der Ebene statt am Fenster festgemacht.
 */
export function MenueNeuigkeiten({ daten }: { daten: ModulNeuigkeitenDaten }) {
  const { phase, weg, merken, wegschicken } = useHinweis(daten);
  const [blatt, setBlatt] = useState<"zu" | "offen" | "schliesst">("zu");
  const [lage, setLage] = useState<{ links: number; oben: number } | null>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const blattRef = useRef<HTMLDivElement>(null);
  const blattId = useId();

  function oeffnen() {
    const r = knopf.current?.getBoundingClientRect();
    if (!r) return;
    // An der Kante des Menüs (`MenueRahmen`, `data-rahmen`), nicht am Knopf: der sitzt eingerückt.
    const kante = knopf.current?.closest("[data-rahmen]")?.getBoundingClientRect().right ?? r.right;
    setLage({ links: kante + 12, oben: Math.max(12, r.top - 8) });
    setBlatt("offen");
    merken();
  }

  function schliessen() {
    setBlatt("schliesst");
    window.setTimeout(() => {
      setBlatt("zu");
      wegschicken();
    }, BLATT_ZU_MS);
  }

  // Escape und ein Klick daneben schließen das Blatt; der Fokus geht ins Blatt, sobald es steht.
  useEffect(() => {
    if (blatt !== "offen") return;
    blattRef.current?.focus();
    const taste = (e: KeyboardEvent) => {
      if (e.key === "Escape") schliessen();
    };
    const daneben = (e: PointerEvent) => {
      const ziel = e.target as Node;
      if (blattRef.current?.contains(ziel) || knopf.current?.contains(ziel)) return;
      schliessen();
    };
    window.addEventListener("keydown", taste);
    window.addEventListener("pointerdown", daneben);
    return () => {
      window.removeEventListener("keydown", taste);
      window.removeEventListener("pointerdown", daneben);
    };
    // `schliessen` ist bei jedem Render neu und hängt an nichts, was hier wechselt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blatt]);

  if (weg) return null;

  const offen = blatt !== "zu";

  return (
    <div className={`${s.hinweis} ${s.menue}`} data-testid="menue-neuigkeiten" data-phase={phase} data-offen={offen ? "ja" : undefined}>
      <div className={s.huelle}>
        <div className={s.menueInnen}>
          <button
            ref={knopf}
            type="button"
            className={s.menueZeile}
            aria-expanded={offen}
            aria-controls={blattId}
            aria-haspopup="dialog"
            data-testid="menue-neuigkeiten-knopf"
            onClick={() => (offen ? schliessen() : oeffnen())}
          >
            <Marke klein />
            <span className={s.menueText}>{daten.anzahl === 1 ? "Neuigkeit" : "Neuigkeiten"}</span>
            <Anzahl daten={daten} immer />
          </button>
        </div>
      </div>

      {offen && lage
        ? createPortal(
            <div
              ref={blattRef}
              id={blattId}
              role="dialog"
              aria-label={`Neu in ${daten.modulTitel}`}
              tabIndex={-1}
              className={`${s.blatt} ${s.hinweis}`}
              data-zu={blatt === "schliesst" ? "ja" : undefined}
              data-offen="ja"
              data-testid="menue-neuigkeiten-blatt"
              style={{ insetInlineStart: lage.links, insetBlockStart: lage.oben }}
            >
              <div className={s.blattKopf}>
                <span className={s.blattTitel}>Neu in {daten.modulTitel}</span>
                <Schliessen onClick={schliessen} />
              </div>
              <div className={s.blattInhalt}>
                <NotizListe daten={daten} merken={merken} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function Marke({ klein = false }: { klein?: boolean }) {
  return (
    <span className={klein ? `${s.marke} ${s.markeKlein}` : s.marke} aria-hidden="true">
      <Icons8Ikone name="megaphone" groesse={klein ? 16 : 18} />
      <span className={s.punkt} />
    </span>
  );
}

function Anzahl({ daten, immer = false }: { daten: ModulNeuigkeitenDaten; immer?: boolean }) {
  if (!immer && daten.anzahl < 2) return null;
  return (
    <span className={s.anzahl} data-testid="modul-neuigkeiten-anzahl">
      {daten.anzahl}
    </span>
  );
}

function Schliessen({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className={s.schliessen}
      aria-label="Gelesen"
      title="Gelesen"
      data-testid="modul-neuigkeiten-schliessen"
      onClick={onClick}
    >
      <Icons8Ikone name="close" groesse={16} />
    </button>
  );
}

function NotizListe({ daten, merken }: { daten: ModulNeuigkeitenDaten; merken: () => void }) {
  const weitere = daten.anzahl - daten.eintraege.length;
  return (
    <>
      <ol className={s.liste}>
        {daten.eintraege.map((n, i) => (
          <li key={n.slug} className={s.notiz} style={{ "--i": i } as React.CSSProperties} data-testid="modul-neuigkeit">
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
    </>
  );
}

/** Wie `portal/_ui/NeuigkeitenListe.tsx`, nur ohne antd — der Hinweis hängt über jedem Modul. */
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
