"use client";

import { useActionState, useRef, useState } from "react";
import { Button, Input } from "antd";
import { routineAendernAction, routineAnlegenAction } from "../actions";
import { FORM_START, feldWert, type FormState } from "../_lib/formState";
import { useFeldMarken } from "./useFeldMarken";
import type { RoutineRow } from "../_db/schema";
import { WOCHENTAG_BIT, dauerOptionen } from "../_lib/anzeige";
import { WahlFeld, ZeitFeld } from "./Felder";
import { useFormularEntwurf, useVerwerfenBeiErfolg, WahlEntwurfKontext } from "./entwurf";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { SPACE } from "@/core/theme/tokens";
import { TITEL_MAX_LAENGE } from "@/core/titel";

/*
 * DIE ERSTE CLIENT-INSEL DES MODULS (Aufgabe 11, Brief). Vier Stellen, an denen sie scheitern kann,
 * ohne dass ein Gate es sieht — und wie diese Datei jede davon behandelt:
 *
 *  1. `"use client"` STEHT IN ZEILE 1, VOR JEDEM KOMMENTAR — auch vor diesem hier.
 *  2. KEIN antd-`Form`, KEIN `Form.Item`: `feedback/_ui/StartFormular.tsx` verzichtet bewusst ganz
 *     darauf und rendert die Meldung von Hand am Feld (`useActionState`-Muster) — DIESE Datei folgt
 *     genau dem, statt ein zweites Formular-Muster im Modul aufzumachen. `Input` selbst ist KEIN
 *     Compound-Zugriff und waere ohnehin in einer Client-Insel erlaubt.
 *
 *     DIE WOCHENTAGE SIND EINE CHECKBOX-GRUPPE AUS NATIVEN `<input type="checkbox">`, kein
 *     `Checkbox`/`Checkbox.Group` aus antd — und das ist seit dem 2026-08-16 GEMESSEN, nicht mehr
 *     nur Konvention.
 *
 *     Die Auswahlfelder dieses Moduls sind in derselben Runde auf antd gewechselt
 *     (`_ui/Felder.tsx`), und der naheliegende naechste Schritt waere gewesen, diese fuenf
 *     Kaestchen mitzunehmen. DER VERSUCH IST IN DER CI GESCHEITERT: antd v6 meldet
 *     `Warning: [antd: Checkbox] \`value\` is not a valid prop, do you mean \`checked\`?`, und
 *     `e2e/aufgaben.spec.ts` sammelt Konsolenmeldungen und verlangt eine LEERE Liste.
 *
 *     UND HIER IST `value` NICHT VERZICHTBAR, anders als bei einem reinen Ja/Nein-Kaestchen: der
 *     Wert IST der Wochentags-Index, den `wochentageAusFormData` (`actions.ts`) aus
 *     `getAll("wochentage")` liest. Ein Kaestchen ohne `value` sendet `"on"` — fuenfmal derselbe
 *     String, aus dem sich kein Tag mehr ableiten laesst. Es gibt hier also keinen Ausweg ueber
 *     einen anderen Prop, und sich auf einen zu stuetzen, von dem die Bibliothek ausdruecklich
 *     abraet, ist genau der stille Vertrag, den dieses Projekt nicht will.
 *
 *     `.modul input:focus-visible` (`aufgaben.module.css`) deckt ihren Fokusring ab.
 *  3. KEIN `@ant-design/icons` — auch hier nicht. Diese Datei braucht ohnehin keine Zeichen.
 *  4. `values` TRAEGT JEDE GESENDETE WOCHENTAGSAUSWAHL ZURUECK: `routineFormularGemeinsam`
 *     (`actions.ts`) legt die gewaehlten Indizes kommagetrennt in `state.values.wochentage` ab, und
 *     `gewaehlteIndizes` unten liest genau diese Liste zurueck — ohne sie waere nach einem Feldfehler
 *     die ganze Wochentagsauswahl weg (Aufgabe 9 hatte denselben Fehler bei `fuerSichSelbst`).
 *
 * EIN FORMULAR FUER ANLEGEN UND AENDERN (Vorbild `qr/admin/preset-form.tsx`): `routine` UNGESETZT
 * heisst „neu anlegen" (`routineAnlegenAction`, leere Felder), GESETZT heisst „aendern"
 * (`routineAendernAction`, vorbelegte Felder plus verstecktes `routineId`). Der Aufrufer (die Seite)
 * setzt bei einem Wechsel des Ziels einen neuen `key`, damit `useActionState` mit einem frischen
 * Startwert beginnt statt den Fehlerzustand des vorigen Ziels stehen zu lassen.
 */

const WOCHENTAG_LABEL = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag"] as const;

/** Die Umkehrung von `maskeAusIndizes` (`actions.ts`) — fuer die Vorbelegung beim Aendern. */
function indizesAusMaske(maske: number): number[] {
  return WOCHENTAG_BIT.flatMap((bit, i) => ((maske & bit) !== 0 ? [i] : []));
}

/**
 * Wie `feldWert`, nur fuer die Mehrfachauswahl: im Fehlerzustand die zurueckgetragene Liste, sonst
 * die Vorbelegung — nie `state.values` UND `vorbelegung` vermischt.
 */
function gewaehlteIndizes(state: FormState, vorbelegung: number[]): number[] {
  if (state.ok) return vorbelegung;
  const roh = state.values.wochentage ?? "";
  if (roh === "") return [];
  return roh.split(",").map(Number);
}

export function RoutineFormular({ routine }: { routine?: RoutineRow }) {
  const action = routine ? routineAendernAction : routineAnlegenAction;
  const [state, formAction, isPending] = useActionState(action, FORM_START);
  /*
   * DER ABSENDEZAEHLER LEERT DAS UHRZEITFELD NACH EINEM ERFOLGREICHEN ANLEGEN — die `Input`-Felder
   * daneben sind unkontrolliert und setzt React nach einer abgeschlossenen Action selbst zurueck,
   * ein kontrolliertes antd-Auswahlfeld nicht. Dieselbe Bauart und derselbe Grund wie in
   * `PersonenFormular.tsx` und `AufgabeFormular.tsx`; die volle Herleitung des Remount-Schluessels
   * steht im Kopf von `_ui/Felder.tsx`.
   */
  const [absendeZaehler, setAbsendeZaehler] = useState(0);
  // IDA-358: die Eingaben liegen auf dem Geraet, bis die Action sie angenommen hat.
  const formRef = useRef<HTMLFormElement>(null);
  const entwurf = useFormularEntwurf(formRef, routine ? `aufgaben:routine:${routine.id}:${fingerabdruck(routine)}` : "aufgaben:routine:neu");
  useVerwerfenBeiErfolg(state, entwurf.verwerfen);
  const absenden = (daten: FormData): void => {
    setAbsendeZaehler((n) => n + 1);
    entwurf.abgesendet();
    formAction(daten);
  };

  const indizes = gewaehlteIndizes(state, routine ? indizesAusMaske(routine.wochentage) : []);

  const marken = useFeldMarken(state, formRef);
  const titelFehler = marken.fehler("titel");
  const wochentageFehler = marken.fehler("wochentage");
  const uhrzeitFehler = marken.fehler("uhrzeit");
  const dauerFehler = marken.fehler("dauerMinuten");
  const vorgabeDauer = feldWert(state, "dauerMinuten", routine?.dauerMinuten?.toString() ?? "");

  return (
    <WahlEntwurfKontext.Provider value={entwurf.wahl}>
    <form
      ref={formRef}
      onChange={marken.beiEingabe}
      action={absenden}
      style={{ display: "flex", flexDirection: "column", gap: SPACE.md, maxWidth: 480 }}
    >
      <EntwurfHinweis entwurf={entwurf} />
      {routine ? <input type="hidden" name="routineId" value={routine.id} /> : null}

      <div>
        <label htmlFor="rt-titel" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Titel
        </label>
        <Input
          id="rt-titel"
          name="titel"
          maxLength={TITEL_MAX_LAENGE}
          defaultValue={feldWert(state, "titel", routine?.titel ?? "")}
          status={titelFehler ? "error" : undefined}
          aria-invalid={titelFehler ? true : undefined}
          aria-describedby={titelFehler ? "rt-titel-err" : undefined}
        />
        {titelFehler ? (
          <p id="rt-titel-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {titelFehler}
          </p>
        ) : null}
      </div>

      <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
        <legend style={{ padding: 0, marginBlockEnd: SPACE.xs }}>Wochentage</legend>
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          {WOCHENTAG_LABEL.map((label, i) => (
            <label
              key={label}
              htmlFor={`rt-wochentag-${i}`}
              style={{ display: "flex", alignItems: "center", gap: SPACE.xs }}
            >
              <input
                id={`rt-wochentag-${i}`}
                type="checkbox"
                name="wochentage"
                value={i}
                defaultChecked={indizes.includes(i)}
                aria-invalid={wochentageFehler ? true : undefined}
                aria-describedby={wochentageFehler ? "rt-wochentage-err" : undefined}
              />
              {label}
            </label>
          ))}
        </div>
        {wochentageFehler ? (
          <p id="rt-wochentage-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {wochentageFehler}
          </p>
        ) : null}
      </fieldset>

      <div>
        <label htmlFor="rt-uhrzeit" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Uhrzeit (optional)
        </label>
        <ZeitFeld
          id="rt-uhrzeit"
          name="uhrzeit"
          wert={feldWert(state, "uhrzeit", routine?.uhrzeit ?? "")}
          stand={absendeZaehler}
          fehler={uhrzeitFehler}
          beiAenderung={marken.aendern}
          beschriebenVon={uhrzeitFehler ? "rt-uhrzeit-err" : undefined}
        />
        {uhrzeitFehler ? (
          <p id="rt-uhrzeit-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {uhrzeitFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="rt-dauer" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Dauer
        </label>
        {/* IDA-386: gewaehlt statt in Minuten getippt, s. `dauerOptionen` (`_lib/anzeige.ts`). */}
        <WahlFeld
          id="rt-dauer"
          name="dauerMinuten"
          wert={vorgabeDauer}
          stand={absendeZaehler}
          optionen={dauerOptionen(vorgabeDauer)}
          platzhalter="Dauer wählen"
          fehler={dauerFehler}
          beiAenderung={marken.aendern}
          beschriebenVon={dauerFehler ? "rt-dauer-err" : undefined}
        />
        {dauerFehler ? (
          <p id="rt-dauer-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {dauerFehler}
          </p>
        ) : null}
      </div>

      <Button
        type="primary"
        htmlType="submit"
        loading={isPending}
        disabled={isPending}
        style={{ alignSelf: "flex-start" }}
      >
        {routine ? "Speichern" : "Routine anlegen"}
      </Button>
    </form>
    </WahlEntwurfKontext.Provider>
  );
}
