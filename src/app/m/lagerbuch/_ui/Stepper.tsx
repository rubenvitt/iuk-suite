"use client";

import { useState, type Ref } from "react";
import { Ikone } from "./ikonen";
import s from "./helfer.module.css";

/**
 * DER MODUL-EIGENE STEPPER — §7.7.3, Entscheidung 33 (d).
 *
 * Kein `InputNumber`, kein `Form.Item`. Zwei Gruende, und beide sind belegt:
 * `core/theme/tokens.ts:33` setzt TAP = 56 mit der Begruendung „Bedienung mit
 * Handschuhen … eine Einsatzanforderung, keine Stilfrage", und ein
 * formulargebundenes Feld baute die DRITTE Zustandsquelle auf, die der
 * `draft`-Zustand weiter unten bewusst aufgeloest hat (Falle 45; im Alt-Bestand
 * `lagerbuch/src/components/Stepper.tsx:24-28`).
 *
 * DIE `sm`-VARIANTE ENTFAELLT. Es gibt genau eine Groesse. Die Gegenrechnung
 * steht in §7.7.3: 30 -> 56px sind 26px je Zaehlzeile, auf zwanzig Positionen
 * etwa 520px — gut ein halber Bildschirm. Ein Teil kommt ueber den Wegfall der
 * Hinweiszeile bei Wiederholzeilen zurueck (§7.7.2 Punkt 3). Der Rest wird
 * akzeptiert: eine Zeile, die man mit Handschuhen nicht trifft, ist teurer als
 * eine, die man scrollen muss.
 *
 * DIE GROSSZUEGIGEN OBERGRENZEN BLEIBEN AUFRUFERSACHE (`max={9999}`): echter
 * Ueberbestand muss zaehlbar sein, sonst korrigiert der Abgleich real
 * vorhandene Teile STILL heraus, und eine ueberfuellte Flasche muss ablesbar
 * bleiben. Die SERVERSEITIGEN Deckel liegen darueber (99 999 bzw. 9 999,
 * §5.15) — sie fangen den Tippfehler, nicht die Bedienung.
 */
export function Stepper({
  wert,
  setWert,
  min = 1,
  max = 999,
  noText = false,
  beschriftung = "Menge",
  einheit,
  leer = false,
  beiEnter,
  beiKappung,
  ref,
}: {
  wert: number;
  setWert: (wert: number) => void;
  min?: number;
  max?: number;
  /**
   * Nur +/−, der Wert ist NICHT tippbar. 1:1 aus dem Alt-Bestand
   * (`lagerbuch/src/components/Stepper.tsx:19-21`), samt Begruendung: „damit
   * unterwegs am Handy nicht versehentlich ins Zahlenfeld getippt wird".
   *
   * ⚠️ SEIT IDA-233 NUR NOCH BEIM NACHFUELLEN, NICHT MEHR BEIM ZAEHLEN. Die
   * Begruendung traegt dort, wo der Wert vorgeschlagen ist und nur um ein, zwei
   * Teile korrigiert wird (`max` = Luecke). Beim Zaehlen startet jede Zeile bei
   * 0, und „24 gefunden" waren 24 Taps — gemessen am Fahrzeug mit 210
   * Positionen der teuerste Teil des ganzen Checks. Der Fehlgriff, gegen den
   * `noText` schuetzt, ist dort mit `leer` entschaerft: ein Tipp ins Feld
   * aendert nichts, erst eine getippte Ziffer ist eine Zaehlung, und ein leer
   * verlassenes Feld bleibt ungezaehlt (`CheckFlow.tsx`, DRK-304).
   */
  noText?: boolean;
  /**
   * NOCH KEIN WERT ERFASST — das Feld zeigt nichts statt `wert` (IDA-233).
   *
   * Fuer den Zaehlschritt, in dem `wert` eine 0 als PLATZHALTER traegt
   * (DRK-304: ungezaehlt ≠ gezaehlte 0). Eine sichtbare „0" im tippbaren Feld
   * saehe aus wie eine Aussage. `−`/`+` rechnen weiter auf `wert` und machen
   * die Zeile damit zur Zaehlung; Fokus und Verlassen ohne Ziffer tun es nicht.
   */
  leer?: boolean;
  /** Enter im Feld — der Zaehlschritt springt damit in die naechste Zeile. */
  beiEnter?: () => void;
  /**
   * IDA-378 — getippt oder per `+` mehr verlangt als `max`. Die Klemme bleibt;
   * der Aufrufer kann jetzt SAGEN, dass sie gegriffen hat („Nur 115 Pkg.
   * verfügbar"), statt still eine kleinere Zahl stehen zu lassen.
   */
  beiKappung?: () => void;
  /** Das Zahlenfeld selbst (React 19: `ref` ist ein gewoehnliches Prop). */
  ref?: Ref<HTMLInputElement>;
  /**
   * Speist die drei `aria-label`. In der Zaehlliste stehen zwanzig Stepper
   * untereinander; „Menge erhoehen" zwanzigmal ist fuer eine
   * Bildschirmleserin keine Benennung.
   */
  beschriftung?: string;
  /** IDA-434: die Zaehleinheit klein unter der Zahl, im Feld — kostet keine Breite. */
  einheit?: string;
}) {
  const klemmen = (n: number) => Math.min(max, Math.max(min, n));

  /**
   * `draft` haelt NUR den Roh-Text WAEHREND der Direkteingabe; `null` heisst
   * „das Feld spiegelt den `wert`-Prop". So bleibt der Parent-Wert die Quelle
   * der Wahrheit, und Klicks/Tastatur lesen nie einen veralteten Wert zurueck
   * (1:1 aus dem Alt-Bestand, `lagerbuch/src/components/Stepper.tsx:24-28`).
   */
  const [draft, setDraft] = useState<string | null>(null);

  /*
   * ⚠️ EINE AENDERUNG VON AUSSEN VERWIRFT DEN ENTWURF — DRK-418, gemessen und
   * nicht vermutet.
   *
   * Bis hierher konnte der Parent den `wert` nicht verstellen, waehrend jemand
   * tippt: `draft` wurde ausschliesslich in `tippen()` gesetzt und in
   * `abschliessen()` (onBlur) geraeumt. Mit der Chargenwahl gibt es diesen Fall
   * — wer 42 tippt und dann eine Charge mit 5 waehlt, bekommt `setMenge(5)` von
   * draussen. Gemessen stand danach „42" im Feld, waehrend 5 gebucht worden
   * waere: die dritte Wahrheit neben Anzeige und Deckel.
   *
   * ⚠️ IM ECHTEN BROWSER DECKT DAS DER BLUR AB — ein Tipp auf den Radioknopf
   * nimmt dem Feld den Fokus, `abschliessen()` laeuft, der Entwurf faellt. Das
   * ist genau der Grund, warum es KEIN Tor gesehen haette: jsdom bewegt den
   * Fokus bei einem synthetischen Klick nicht, und ein echter Abruf sah es
   * nicht, weil dort der Blur half. Eine Zusage, die an der Fokusreihenfolge
   * haengt, ist keine — der naechste Aufrufer, der den Wert per Effekt oder
   * aus einer Antwort setzt, hat keinen Blur.
   *
   * ⚠️ FUER DAS TIPPEN SELBST AENDERT SICH NICHTS: `tippen()` setzt `draft` und
   * `wert` im selben Durchgang auf DENSELBEN geklemmten Wert, das Raeumen zeigt
   * also dieselbe Zeichenkette. Nur die leere Eingabe („loeschen und neu
   * tippen") laesst `wert` unberuehrt und bleibt damit stehen — genau wie
   * bisher.
   *
   * Die Form ist Reacts eigenes Muster fuer „Zustand aus Props nachfuehren":
   * ein Vergleich im Render statt eines Effekts, der erst nach dem Malen liefe.
   */
  const [gesehen, setGesehen] = useState(wert);
  if (wert !== gesehen) {
    setGesehen(wert);
    setDraft(null);
  }

  const anzeige = draft ?? (leer ? "" : String(wert));

  function tippen(roh: string) {
    const nurZiffern = roh.replace(/\D/g, "");
    if (nurZiffern === "") {
      // Leere Eingabe erlauben (Loeschen und neu tippen) — NICHT als 0
      // committen. Eine committete Null waere in der Zaehlliste eine falsche
      // Bestandsbuchung, ausgeloest von einem Zwischenschritt der Eingabe.
      setDraft("");
      return;
    }
    // Anzeige = geklemmter Wert, kein Tippen ueber max.
    const verlangt = parseInt(nurZiffern, 10);
    const geklemmt = klemmen(verlangt);
    setDraft(String(geklemmt));
    setWert(geklemmt);
    if (verlangt > max) beiKappung?.();
  }

  /** Zurueck auf den `wert`-Prop; ein leeres oder ungueltiges Feld verwirft die Eingabe. */
  function abschliessen() {
    setDraft(null);
  }

  return (
    <div className={s.stepper}>
      <button
        type="button"
        className={s.stepTaste}
        aria-label={`${beschriftung} verringern`}
        onClick={() => {
          setDraft(null);
          setWert(klemmen(wert - 1));
        }}
      >
        <Ikone name="minus" groesse={20} staerke={2.5} />
      </button>

      {noText ? (
        <div className={s.stepAnzeige} data-rolle="stepanzeige" aria-label={beschriftung}>
          {wert}
        </div>
      ) : (
        <span className={s.stepFeld}>
          <input
            className={einheit ? `${s.stepWert} ${s.stepWertEinheit}` : s.stepWert}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label={beschriftung}
            placeholder={leer ? "–" : undefined}
            enterKeyHint={beiEnter ? "next" : undefined}
            ref={ref}
            value={anzeige}
            onChange={(e) => tippen(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={abschliessen}
            onKeyDown={(e) => {
              if (e.key === "Enter" && beiEnter) {
                e.preventDefault();
                beiEnter();
              }
            }}
          />
          {einheit && <span className={s.stepEinheit} data-rolle="zaehl-einheit">{einheit}</span>}
        </span>
      )}

      <button
        type="button"
        className={s.stepTaste}
        aria-label={`${beschriftung} erhöhen`}
        onClick={() => {
          setDraft(null);
          setWert(klemmen(wert + 1));
          if (wert + 1 > max) beiKappung?.();
        }}
      >
        <Ikone name="plus" groesse={20} staerke={2.5} />
      </button>
    </div>
  );
}
