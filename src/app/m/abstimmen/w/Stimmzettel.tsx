"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { stimmeAbgeben } from "../_actions/wahl";
import type { Kandidat } from "../_lib/wahl/abfragen";
import type { WahlArt } from "../_lib/wahl/art";
import { pruefeStimmzettel, type Stimmzettel as Zettel, type Votum } from "../_lib/wahl/stimmzettel";
import { verschluesseleStimmzettel } from "../_lib/wahl/urne/krypto";
import { GezaehltZeichen } from "./Rahmen";
import { merkeOhneAntwort, vergissOhneAntwort } from "./ohneAntwort";
import { BEENDET, BENUTZT, ENDZUSTAENDE, istEndzustand } from "./zustaende";
import s from "./stimmzettel.module.css";

/**
 * DIE ZUSAGE ÜBER DEM KNOPF — eine Aussage über SERVER-Verhalten, kein Werbesatz. Wahr ist sie, weil die
 * Urne (`wahl_urne`) nur die Chiffre unter einer Zufalls-ID trägt, der Code beim Abgeben nur als verbraucht
 * markiert wird (ohne Bezug zur Urne), und kein Zeitpunkt, keine IP und kein Gerät gespeichert wird (IP nur im
 * flüchtigen `RateLimiter`). Wer an `stimmeAbgeben` oder am Schema etwas ändert, das eins davon festhält,
 * ändert DIESEN Satz — nicht stillschweigend seine Bedeutung (Spec „Wahlgeheimnis — technische Deckung").
 */
export const ZUSAGE = "Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt.";

const VOTEN: { wert: Votum; text: string }[] = [
  { wert: "ja", text: "Ja" },
  { wert: "nein", text: "Nein" },
  { wert: "enthaltung", text: "Enthaltung" },
];

const VOTUM_TEXT: Record<Votum, string> = { ja: "Ja", nein: "Nein", enthaltung: "Enthaltung" };

/**
 * Ehrlich: ohne Antwort wissen wir nicht, ob die Action durchlief (die Antwort kann nach dem Einlegen verloren
 * gehen). Doppelt zählt sie nie — der Code ist danach verbraucht, ein zweiter Versuch endet in `BENUTZT`.
 */
export const KEINE_VERBINDUNG =
  "Wir wissen nicht, ob deine Stimme angekommen ist. Tippe noch einmal auf „Stimme abgeben“ — doppelt zählt sie nie.";

/** Nach einem Versuch ohne Antwort ist `BENUTZT` fast immer die eigene, schon eingelegte Stimme — kein Alarm. */
export const WOHL_ANGEKOMMEN = "Deine Stimme ist sehr wahrscheinlich schon angekommen — der Code ist jetzt verbraucht.";
export const WOHL_ANGEKOMMEN_TEXT =
  "Beim ersten Versuch kam keine Antwort zurück. Mit jedem Code zählt genau eine Stimme — du musst nichts weiter tun. Bist du sicher, dass beim ersten Mal nichts rausging, sag der Wahlleitung Bescheid.";

/**
 * Nach einem Versuch ohne Antwort ist „Die Wahl ist beendet“ KEIN Beleg, dass die Stimme fehlt: die Frist kann
 * zwischen Einlegen und zweitem Versuch abgelaufen sein. Der Server prüft die Wahl vor dem Code und sagt es nicht.
 */
export const UNKLAR = "Wir wissen nicht, ob deine Stimme angekommen ist.";
export const UNKLAR_TEXT =
  "Beim ersten Versuch kam keine Antwort zurück, und inzwischen nimmt die Wahl keine Stimmen mehr an. Ob deine Stimme vorher angekommen ist, kann diese Seite nicht sagen — doppelt zählt sie nie. Im Zweifel frag die Wahlleitung.";

export type StimmzettelProps = {
  code: string;
  wahlId: string;
  art: WahlArt;
  plaetze: number;
  /** In Anzeige-Reihenfolge. */
  kandidaten: Kandidat[];
  oeffentlicherSchluessel: string;
};

type Phase = "waehlen" | "bestaetigen" | "senden" | "fertig" | "wohlFertig" | "unklar" | "abgewiesen";

/**
 * Der Stimmzettel: ein Bildschirm, große Tippflächen, eine Bestätigung, dann ist die Stimme in der Urne.
 * Verschlüsselt wird HIER im Browser (`verschluesseleStimmzettel`); den Browser verlässt nur die Chiffre.
 * Die Action ist direkt importiert, nie als Prop gereicht (Falle 9).
 */
export function Stimmzettel({ code, wahlId, art, plaetze, kandidaten, oeffentlicherSchluessel }: StimmzettelProps) {
  const [phase, setPhase] = useState<Phase>("waehlen");
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [enthaltung, setEnthaltung] = useState(false);
  const [voten, setVoten] = useState<Readonly<Record<string, Votum>>>({});
  const [meldung, setMeldung] = useState<string | null>(null);

  const id = useId();
  const knopfRef = useRef<HTMLButtonElement>(null);
  const frageRef = useRef<HTMLHeadingElement>(null);
  const endeRef = useRef<HTMLHeadingElement>(null);
  const warOffen = useRef(false);
  // Gegen Doppeltippen: `phase` im Abschluss ist bis zum nächsten Rendern veraltet.
  const sendet = useRef(false);
  // Ein Versuch blieb ohne Antwort — vielleicht liegt die Stimme schon in der Urne.
  const ohneAntwort = useRef(false);

  const blattOffen = phase === "bestaetigen" || phase === "senden";

  // Fokus: ins Blatt beim Öffnen, zurück auf den Knopf beim Schließen, auf die Schlusszeile am Ende.
  useEffect(() => {
    if (blattOffen) {
      // Nur beim Öffnen — beim Wechsel auf „senden“ bleibt der Fokus auf dem Knopf.
      if (!warOffen.current) frageRef.current?.focus();
      warOffen.current = true;
    } else if (phase === "fertig" || phase === "wohlFertig" || phase === "unklar" || phase === "abgewiesen") {
      endeRef.current?.focus();
    } else if (warOffen.current) {
      warOffen.current = false;
      knopfRef.current?.focus();
    }
  }, [blattOffen, phase]);

  const voll = art === "auswahl" && gewaehlt.size >= plaetze;
  const offen = art === "einzeln" ? kandidaten.filter((k) => !voten[k.id]).length : 0;
  const vollstaendig = art === "einzeln" ? offen === 0 : enthaltung || gewaehlt.size > 0;

  function zettel(): Zettel | null {
    const roh: unknown =
      art === "einzeln"
        ? { art, je: voten }
        : enthaltung
          ? { art, enthaltung: true }
          : { art, gewaehlt: kandidaten.filter((k) => gewaehlt.has(k.id)).map((k) => k.id) };
    return pruefeStimmzettel(roh, { art, kandidatenIds: kandidaten.map((k) => k.id), plaetze });
  }

  function zusammenfassung(): string {
    if (art === "einzeln") return kandidaten.map((k) => `${VOTUM_TEXT[voten[k.id]]} für ${k.name}`).join(", ");
    if (enthaltung) return "Enthaltung";
    return kandidaten
      .filter((k) => gewaehlt.has(k.id))
      .map((k) => k.name)
      .join(", ");
  }

  function waehleName(kandidatId: string, an: boolean) {
    setMeldung(null);
    setEnthaltung(false);
    setGewaehlt((alt) => {
      const neu = new Set(alt);
      if (an && neu.size < plaetze) neu.add(kandidatId);
      if (!an) neu.delete(kandidatId);
      return neu;
    });
  }

  function waehleEnthaltung(an: boolean) {
    setMeldung(null);
    setEnthaltung(an);
    if (an) setGewaehlt(new Set());
  }

  function oeffneBestaetigung(e: FormEvent) {
    e.preventDefault();
    if (phase !== "waehlen" || !vollstaendig) return;
    setMeldung(null);
    setPhase("bestaetigen");
  }

  async function abschicken() {
    if (phase !== "bestaetigen" || sendet.current) return;
    const z = zettel();
    if (!z) {
      setMeldung("Der Stimmzettel ist unvollständig. Bitte prüf deine Auswahl.");
      setPhase("waehlen");
      return;
    }
    sendet.current = true;
    setPhase("senden");
    try {
      let chiffre: string;
      try {
        chiffre = await verschluesseleStimmzettel(z, oeffentlicherSchluessel, wahlId);
      } catch {
        // Nichts hat den Browser verlassen: ein Fehler hier ist kein verlorener Versuch.
        setMeldung("Der Stimmzettel ließ sich nicht verschlüsseln. Versuch es noch einmal; klappt es wieder nicht, öffne deinen Link oder QR-Code neu.");
        setPhase("waehlen");
        return;
      }
      let ergebnis: Awaited<ReturnType<typeof stimmeAbgeben>>;
      try {
        ergebnis = await stimmeAbgeben(code, chiffre);
      } catch {
        ohneAntwort.current = true;
        // Auch über das Neuladen hinweg (`ohneAntwort.ts`).
        await merkeOhneAntwort(code);
        setMeldung(KEINE_VERBINDUNG);
        setPhase("waehlen");
        return;
      }
      if (ergebnis.ok) {
        vergissOhneAntwort();
        setPhase("fertig");
        return;
      }
      if (ergebnis.fehler === BENUTZT && ohneAntwort.current) {
        setMeldung(null);
        setPhase("wohlFertig");
        return;
      }
      if (ergebnis.fehler === BEENDET && ohneAntwort.current) {
        setMeldung(null);
        setPhase("unklar");
        return;
      }
      setMeldung(ergebnis.fehler);
      setPhase(istEndzustand(ergebnis.fehler) ? "abgewiesen" : "waehlen");
    } finally {
      sendet.current = false;
    }
  }

  function aendern() {
    if (phase === "bestaetigen") setPhase("waehlen");
  }

  function blattTaste(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      aendern();
    }
  }

  if (phase === "fertig") {
    return (
      <section className={s.ende} aria-labelledby={`${id}-ende`}>
        <GezaehltZeichen />
        <h2 className={s.endeTitel} id={`${id}-ende`} ref={endeRef} tabIndex={-1}>
          Deine Stimme ist gezählt.
        </h2>
        <p className={s.endeText}>Du kannst dieses Fenster jetzt schließen.</p>
      </section>
    );
  }

  if (phase === "wohlFertig") {
    return (
      <section className={s.ende} aria-labelledby={`${id}-ende`}>
        <GezaehltZeichen />
        <h2 className={s.endeTitel} id={`${id}-ende`} ref={endeRef} tabIndex={-1}>
          {WOHL_ANGEKOMMEN}
        </h2>
        <p className={s.endeText}>{WOHL_ANGEKOMMEN_TEXT}</p>
      </section>
    );
  }

  if (phase === "unklar") {
    return (
      <section className={s.ende} aria-labelledby={`${id}-ende`}>
        <h2 className={s.endeTitel} id={`${id}-ende`} ref={endeRef} tabIndex={-1}>
          {UNKLAR}
        </h2>
        <p className={s.endeText}>{UNKLAR_TEXT}</p>
      </section>
    );
  }

  if (phase === "abgewiesen" && meldung) {
    return (
      <section className={s.ende} role="alert" aria-labelledby={`${id}-ende`}>
        <h2 className={s.endeTitel} id={`${id}-ende`} ref={endeRef} tabIndex={-1}>
          {meldung}
        </h2>
        <p className={s.endeText}>{ENDZUSTAENDE[meldung]}</p>
      </section>
    );
  }

  const anleitung =
    art === "einzeln"
      ? kandidaten.length === 1
        ? "Stimme mit Ja, Nein oder Enthaltung."
        : "Stimme bei jeder Person mit Ja, Nein oder Enthaltung."
      : plaetze === 1
        ? "Wähle einen Namen — oder Enthaltung."
        : `Wähle bis zu ${plaetze} Namen — oder Enthaltung.`;

  const grund = vollstaendig
    ? null
    : art === "auswahl"
      ? "Wähle mindestens einen Namen oder Enthaltung."
      : kandidaten.length === 1
        ? "Wähle Ja, Nein oder Enthaltung."
        : `Noch bei ${offen} ${offen === 1 ? "Person" : "Personen"} offen.`;

  return (
    <>
      <form className={s.zettel} onSubmit={oeffneBestaetigung} noValidate inert={blattOffen}>
        {art === "auswahl" ? (
          <>
            <div className={`${s.anleitung} ${s.zaehlerzeile}`}>
              <span id={`${id}-anleitung`}>{anleitung}</span>
              <span className={s.zaehler} data-zaehler="" aria-live="polite">
                {`noch ${plaetze - gewaehlt.size} von ${plaetze}`}
              </span>
            </div>
            {voll && plaetze > 0 && (
              <p className={s.hinweis}>
                {plaetze === 1
                  ? "Deine Stimme ist vergeben. Tippe den Namen noch einmal an, um ihn abzuwählen."
                  : `Alle ${plaetze} Stimmen sind vergeben. Tippe einen Namen noch einmal an, um ihn abzuwählen.`}
              </p>
            )}
            <fieldset className={s.namen} aria-labelledby={`${id}-anleitung`}>
              {kandidaten.map((k) => {
                const an = gewaehlt.has(k.id);
                return (
                  <label key={k.id} className={s.name}>
                    <input
                      type="checkbox"
                      className={s.srOnly}
                      checked={an}
                      disabled={!an && voll}
                      onChange={(e) => waehleName(k.id, e.target.checked)}
                    />
                    <Haken />
                    <span className={s.nameText}>
                      <span className={s.nameZeile}>{k.name}</span>
                      {k.zusatz && <span className={s.zusatz}>{k.zusatz}</span>}
                    </span>
                  </label>
                );
              })}
              <label className={`${s.name} ${s.enthaltung}`}>
                <input
                  type="checkbox"
                  className={s.srOnly}
                  checked={enthaltung}
                  onChange={(e) => waehleEnthaltung(e.target.checked)}
                />
                <Haken />
                <span className={s.nameText}>
                  <span className={s.nameZeile}>Enthaltung</span>
                  <span className={s.zusatz}>Du gibst keinem Namen deine Stimme.</span>
                </span>
              </label>
            </fieldset>
          </>
        ) : (
          <>
            <p className={s.anleitung}>{anleitung}</p>
            <div className={s.personen}>
              {kandidaten.map((k) => (
                <fieldset key={k.id} className={s.person}>
                  <legend className={s.personName}>
                    <span className={s.nameZeile}>{k.name}</span>
                    {k.zusatz && <span className={s.zusatz}>{k.zusatz}</span>}
                  </legend>
                  <div className={s.optionen}>
                    {VOTEN.map((v) => (
                      <label key={v.wert} className={s.option}>
                        <input
                          type="radio"
                          className={s.srOnly}
                          name={`${id}-${k.id}`}
                          value={v.wert}
                          checked={voten[k.id] === v.wert}
                          onChange={() => {
                            setMeldung(null);
                            setVoten((alt) => ({ ...alt, [k.id]: v.wert }));
                          }}
                        />
                        {v.text}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </>
        )}

        <div className={s.fuss}>
          {meldung && (
            <p className={s.meldung} role="alert">
              {meldung}
            </p>
          )}
          <p className={s.zusage}>
            <Schloss />
            {ZUSAGE}
          </p>
          <button
            ref={knopfRef}
            type="submit"
            className={s.knopf}
            disabled={!vollstaendig}
            aria-describedby={grund ? `${id}-grund` : undefined}
          >
            Stimme abgeben
          </button>
          {grund && (
            <p className={s.grund} id={`${id}-grund`}>
              {grund}
            </p>
          )}
        </div>
      </form>

      {blattOffen && (
        <>
          <div className={s.schleier} aria-hidden="true" onClick={aendern} />
          <div
            className={s.bestaetigung}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-frage`}
            aria-describedby={`${id}-folge`}
            onKeyDown={blattTaste}
          >
            <p className={s.bestaetigungKicker}>Bestätigen</p>
            <h2 className={s.bestaetigungFrage} id={`${id}-frage`} ref={frageRef} tabIndex={-1}>
              Deine Stimme: <strong>{zusammenfassung()}</strong> — abgeben?
            </h2>
            <p className={s.bestaetigungFolge} id={`${id}-folge`}>
              Danach lässt sie sich nicht mehr ändern.
            </p>
            <button
              type="button"
              className={s.knopf}
              onClick={abschicken}
              aria-disabled={phase === "senden"}
              aria-busy={phase === "senden"}
            >
              {phase === "senden" ? "Wird abgegeben …" : "Ja, abgeben"}
            </button>
            <button type="button" className={s.zweitknopf} onClick={aendern} aria-disabled={phase === "senden"}>
              Ändern
            </button>
          </div>
        </>
      )}
    </>
  );
}

function Haken() {
  return (
    <span className={s.haken} aria-hidden="true">
      <svg viewBox="0 0 16 16" focusable="false">
        <path d="M3.5 8.5 6.5 11.5 12.5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Schloss() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
