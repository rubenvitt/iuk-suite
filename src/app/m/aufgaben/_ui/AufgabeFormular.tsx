"use client";

import { useActionState, useRef, useState } from "react";
import { Button, Input } from "antd";
import { aufgabeBearbeitenAction, aufgabeEinstellenAction } from "../actions";
import { NACHWEIS_ART_TEXT, dauerOptionen } from "../_lib/anzeige";
import { NACHWEIS_ARTEN, PRIORITAETEN, type AufgabeRow } from "../_db/schema";
import { FORM_START, feldWert, type FormState } from "../_lib/formState";
import { useFeldMarken } from "./useFeldMarken";
import { FELD_BREIT, Feld, Felder } from "@/core/seite/Seite";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { SPACE } from "@/core/theme/tokens";
import { TITEL_MAX_LAENGE } from "@/core/titel";
import { PrioritaetChip } from "./Chip";
import { useFormularEntwurf, useVerwerfenBeiErfolg, WahlEntwurfKontext } from "./entwurf";
import { DatumFeld, WahlFeld, ZeitFeld } from "./Felder";
import s from "./aufgaben.module.css";

/*
 * „AUFGABE EINSTELLEN" (Aufgabe 15, Spec §8.3) — Vorbild `RoutineFormular.tsx`/`PersonenFormular.tsx`:
 *
 *  1. `"use client"` STEHT IN ZEILE 1, VOR JEDEM KOMMENTAR.
 *  2. KEIN antd-`Form`/`Form.Item` — Meldung von Hand am Feld, `useActionState`. DIE AUSWAHLFELDER
 *     SIND SEIT DER FUENFTEN OBERFLAECHEN-RUNDE (2026-08-16) antds `Select`/`DatePicker`/
 *     `TimePicker`, gebuendelt in `_ui/Felder.tsx` — hier stand ein natives `<select>` fuer die
 *     NACHWEISART und je ein `<Input type="date">`/`<Input type="time">` fuer Frist und Uhrzeit.
 *     Die Begruendung, die dafuer stand („kein zweites Formular-Vokabular im Modul"), hat sich mit
 *     dem Betreiberurteil umgedreht: antd IST jetzt das Vokabular, und ein natives Feld daneben
 *     waere das zweite. Die volle Herleitung steht im Kopf von `Felder.tsx`.
 *     DIE PRIORITAET HAT DIESE FORM SEIT DER DRITTEN OBERFLAECHEN-RUNDE VERLASSEN — sie ist
 *     eine Chip-Wahl aus nativen Radios, begruendet an der Stelle selbst.
 *  3. `Input.TextArea` FUER DIE ERKLAERUNG — ein Compound-Zugriff (Falle 1), aber in einer
 *     Client-Insel ausdruecklich erlaubt (Brief). GEPRUEFT, WIE DAS MODUL MEHRZEILIGEN TEXT LOEST,
 *     BEVOR DIESE ENTSCHEIDUNG FIEL (Brief verlangt genau das): `RoutineFormular.tsx`,
 *     `EinplanenFormular.tsx` und `PersonenFormular.tsx` haben KEIN mehrzeiliges Feld — „Erklaerung"
 *     ist das ERSTE im Modul, es gibt also keine bestehende zweite Loesung, von der abzuweichen
 *     waere. Andere Module der Suite nutzen ueberwiegend `Input.TextArea`
 *     (`feedback/_ui/PromptBlock.tsx`, `lagerbuch/_ui/ArtikelDrawer.tsx`,
 *     `lagerbuch/.../geraete/NeuGeraet.tsx`) — `files/_ui/AbgabeFormular.tsx`s natives `<textarea>`
 *     ist der Ausreisser, gebunden an einen eigenen Zeichenzaehler und eigene CSS-Klassen, die
 *     `aufgaben` nicht hat. `Input.TextArea` bleibt damit die Form, die zum uebrigen `Input`-Feld
 *     dieser Datei passt, statt eine dritte Optik einzufuehren.
 *  4. KEIN `@ant-design/icons`.
 *  5. `values` TRAEGT JEDES GESENDETE FELD ZURUECK — `aufgabeEinstellenAction` (Aufgabe 9, Fix-Runde
 *     1) tut das bereits fuer `fuerSichSelbst`/`nachweisPflicht` UND jedes Textfeld; diese Datei baut
 *     das nicht nach, sie liest nur `feldWert`/`checkboxVorbelegt`.
 *
 * „FUER MICH SELBST EINSTELLEN" ERSCHEINT NUR, WO DIE WAHL BESTEHT (Brief, Spec §5.2): jede Rolle
 * darf fuer sich selbst einstellen, nur `auftrag` und die Koordination auch fuer andere — das entscheidet
 * `anfangsZustand()` bereits (`_lib/lebenszyklus.ts`). `darfFuerAndere` kommt darum FERTIG BERECHNET
 * vom Server herein (`darfEinstellenFuerAndere(person, heute)`, `_lib/zugang.ts`), NICHT als Import
 * hier: `zugang.ts` importiert `auth()` aus `@/core/auth` (next-auth) — ein Wert- oder
 * Funktionsimport aus diesem Modul in eine Client-Insel wuerde next-auths serverseitigen Code ins
 * Client-Bundle ziehen, selbst wenn nur eine reine Funktion tatsaechlich aufgerufen wird (derselbe
 * Grund wie `PersonenTabelle.tsx`s `istAktivHeute`-Prop). Fuer eine Rolle OHNE diese Wahl (BuFDi)
 * traegt das Formular ein verstecktes Feld mit `"true"` — die Aufgabe geht dann immer an die
 * einstellende Person selbst, ohne dass die Oberflaeche eine Wahl vortaeuscht, die es nicht gibt.
 *
 * DIE NACHWEISFORM BLEIBT EIN GESENDETES FELD, AUCH WENN DIE PFLICHT NICHT ANGEHAKT IST (Lektion 7):
 * ein verstecktes `<input>` traegt den Vorgabewert weiter, statt das Feld beim Ausblenden ganz
 * wegzulassen — `aufgabeEinstellenAction` wirft sonst auf ein leeres `nachweisArt` (Zugriffs-
 * verletzung, kein Feldfehler, s. deren Kopfkommentar).
 */

function checkboxVorbelegt(state: FormState, feld: string, vorgabe: boolean): boolean {
  if (state.ok) return vorgabe;
  return state.values[feld] === "true";
}

/*
 * BEARBEITEN (DRK-487) IST DASSELBE FORMULAR MIT `bestand`: die Felder starten mit den Werten der
 * Aufgabe, die Wahl „fuer mich selbst" entfaellt (die Zuweisung aendert sich beim Bearbeiten nicht),
 * und abgesendet wird an `aufgabeBearbeitenAction`, die bei Erfolg auf `/a/<id>` umleitet. Ein
 * zweites Formular hielte jede Feldregel doppelt.
 */
export function AufgabeFormular({
  darfFuerAndere,
  bestand,
}: {
  darfFuerAndere: boolean;
  bestand?: AufgabeRow;
}) {
  const [state, formAction, isPending] = useActionState(
    bestand ? aufgabeBearbeitenAction : aufgabeEinstellenAction,
    FORM_START,
  );
  const [nachweisPflicht, setNachweisPflicht] = useState(() =>
    checkboxVorbelegt(state, "nachweisPflicht", bestand?.nachweisPflicht ?? false),
  );
  /*
   * DER ABSENDEZAEHLER LEERT DIE AUSWAHLFELDER NACH EINER ERFOLGREICHEN ANLAGE — dieselbe Bauart
   * und derselbe Grund wie in `PersonenFormular.tsx`: die `Input`-Felder daneben sind
   * unkontrolliert und werden von React nach einer abgeschlossenen Action selbst zurueckgesetzt,
   * ein kontrolliertes antd-Auswahlfeld nicht. Ohne ihn stuende die Frist der eben eingestellten
   * Aufgabe noch im Formular fuer die naechste, waehrend Titel und Erklaerung schon leer sind —
   * und genau diese Mischung liest sich als „die Eingabe ist noch da", nicht als „das war's".
   *
   * ER STEIGT BEIM ABSENDEN, NICHT BEIM ERGEBNIS: `state` traegt in diesem Moment noch die alte
   * Antwort. Kommt danach ein FELDFEHLER zurueck, wechselt `feldWert(state, …)` und damit der
   * zweite Teil des Schluessels — das Feld montiert ein zweites Mal, jetzt mit der
   * zurueckgetragenen Eingabe (s. Kopfkommentar von `Felder.tsx`).
   */
  const [absendeZaehler, setAbsendeZaehler] = useState(0);
  /*
   * IDA-358: die Eingaben liegen auf dem Geraet, bis die Action sie angenommen hat. Beim
   * Bearbeiten traegt der Schluessel den Serverstand der Aufgabe (`fingerabdruck`): ein Entwurf
   * gegen einen aelteren Stand kommt nie wieder hoch und ueberschreibt keine neueren Werte.
   */
  const formRef = useRef<HTMLFormElement>(null);
  const entwurf = useFormularEntwurf(
    formRef,
    bestand
      ? `aufgaben:bearbeiten:${bestand.id}:${fingerabdruck(bestand)}`
      : "aufgaben:einstellen:neu",
  );
  useVerwerfenBeiErfolg(state, entwurf.verwerfen);
  const absenden = (daten: FormData): void => {
    setAbsendeZaehler((n) => n + 1);
    entwurf.abgesendet();
    formAction(daten);
  };

  const marken = useFeldMarken(state, formRef);
  const titelFehler = marken.fehler("titel");
  const beschreibungFehler = marken.fehler("beschreibung");
  const faelligAmFehler = marken.fehler("faelligAm");
  const faelligUhrzeitFehler = marken.fehler("faelligUhrzeit");
  const dauerFehler = marken.fehler("dauerMinuten");

  const vorgabePrioritaet = feldWert(state, "prioritaet", bestand?.prioritaet ?? "mittel");
  const vorgabeNachweisArt = feldWert(state, "nachweisArt", bestand?.nachweisArt ?? "text");
  const vorgabeDauer = feldWert(state, "dauerMinuten", bestand ? String(bestand.dauerMinuten) : "");
  const fuerSichSelbstVorbelegt = checkboxVorbelegt(state, "fuerSichSelbst", false);

  return (
    <WahlEntwurfKontext.Provider value={entwurf.wahl}>
    <form ref={formRef} onChange={marken.beiEingabe} action={absenden}>
      {/* Die Breite trägt die Seite (`formular`); Titel, Erklärung und Knöpfe über die ganze Zeile. */}
      <Felder style={{ rowGap: SPACE.md }}>
        {entwurf.wiederhergestellt ? <Feld breit><EntwurfHinweis entwurf={entwurf} /></Feld> : null}
        {bestand ? <input type="hidden" name="aufgabeId" value={bestand.id} /> : null}
        <Feld breit>
          <label htmlFor="af-titel" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Titel
          </label>
          <Input
            id="af-titel"
            name="titel"
            maxLength={TITEL_MAX_LAENGE}
            defaultValue={feldWert(state, "titel", bestand?.titel ?? "")}
            status={titelFehler ? "error" : undefined}
            aria-invalid={titelFehler ? true : undefined}
            aria-describedby={titelFehler ? "af-titel-err" : undefined}
          />
          {titelFehler ? (
            <p id="af-titel-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {titelFehler}
            </p>
          ) : null}
        </Feld>

        <Feld breit>
          <label htmlFor="af-beschreibung" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Erklärung
          </label>
          <Input.TextArea
            id="af-beschreibung"
            name="beschreibung"
            autoSize={{ minRows: 3, maxRows: 8 }}
            defaultValue={feldWert(state, "beschreibung", bestand?.beschreibung ?? "")}
            status={beschreibungFehler ? "error" : undefined}
            aria-invalid={beschreibungFehler ? true : undefined}
            aria-describedby={beschreibungFehler ? "af-beschreibung-err" : undefined}
          />
          {beschreibungFehler ? (
            <p id="af-beschreibung-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {beschreibungFehler}
            </p>
          ) : null}
        </Feld>

        {/*
         * ══ DIE PRIORITAET WIRD GEWAEHLT, NICHT AUSGEKLAPPT (Oberflaechen-Runde 2026-08-16, dritte
         *    Haelfte). Hier stand ein `<select>` mit drei Eintraegen — die Bauform, die das Urteil des
         *    Betreibers meint („so wirkt es eher wie eine alte Formularanwendung"): drei sichtbare
         *    Werte hinter zwei Klicks, und der gewaehlte steht in einer Systemschrift, die mit der
         *    Rangskala des Moduls nichts zu tun hat.
         *
         *    DIE DREI STUFEN SIND IM MODUL BEREITS EINE FORMSPRACHE (`PRIORITAET_FORM`: gefuellt /
         *    Kontur / nur Wort, `_lib/anzeige.ts`). Sie hier zu zeigen, macht aus der Auswahl eine
         *    VORSCHAU: man waehlt das Aussehen, das die Aufgabe gleich in jeder Liste haben wird,
         *    statt eines Wortes in einem Aufklapper. `PrioritaetChip` ist genau der Baustein, den die
         *    Listen benutzen — es entsteht keine zweite Fassung.
         *
         *    NATIVE RADIOS, KEIN antd-`Radio.Group` UND KEIN `Segmented`: `Radio.Group` waere ein
         *    Compound-Zugriff (Falle 1) und beide brauchten `onChange`, also einen Funktions-Prop.
         *    Mit `<input type="radio">` bleibt das Feld ohne JavaScript bedienbar, traegt seinen Wert
         *    unter demselben Namen `prioritaet` und geht durch dieselbe `aufgabeEinstellenAction` mit
         *    demselben `istGueltigePrioritaet`-Riegel. Fachlich aendert sich nichts.
         *
         *    `<fieldset>`/`<legend>` STATT `<label htmlFor>`: drei Bedienelemente haben keine EINE
         *    Beschriftung, auf die ein `for` zeigen koennte — die Gruppenbeschriftung ist genau das,
         *    wofuer `legend` da ist, und Bildschirmleser sagen sie zu jeder der drei Stufen an.
         */}
        <fieldset className={s.prioWahl}>
          <legend style={{ marginBlockEnd: SPACE.xs, padding: 0 }}>Priorität</legend>
          <div className={s.prioWahlLeiste}>
            {PRIORITAETEN.map((p) => (
              <label key={p} className={s.prioWahlOption}>
                <input
                  type="radio"
                  name="prioritaet"
                  value={p}
                  defaultChecked={p === vorgabePrioritaet}
                  className={s.prioWahlFeld}
                />
                <PrioritaetChip prioritaet={p} />
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="af-faelligAm" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Frist
          </label>
          <DatumFeld
            id="af-faelligAm"
            name="faelligAm"
            wert={feldWert(state, "faelligAm", bestand?.faelligAm ?? "")}
            stand={absendeZaehler}
            fehler={faelligAmFehler}
            beiAenderung={marken.aendern}
            beschriebenVon={faelligAmFehler ? "af-faelligAm-err" : undefined}
          />
          {faelligAmFehler ? (
            <p id="af-faelligAm-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {faelligAmFehler}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="af-faelligUhrzeit" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Frist-Uhrzeit (optional)
          </label>
          <ZeitFeld
            id="af-faelligUhrzeit"
            name="faelligUhrzeit"
            wert={feldWert(state, "faelligUhrzeit", bestand?.faelligUhrzeit ?? "")}
            stand={absendeZaehler}
            fehler={faelligUhrzeitFehler}
            beiAenderung={marken.aendern}
            beschriebenVon={faelligUhrzeitFehler ? "af-faelligUhrzeit-err" : undefined}
          />
          {faelligUhrzeitFehler ? (
            <p id="af-faelligUhrzeit-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {faelligUhrzeitFehler}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="af-dauerMinuten" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Dauerschätzung
          </label>
          {/* IDA-386: gewaehlt statt in Minuten getippt, s. `dauerOptionen` (`_lib/anzeige.ts`). */}
          <WahlFeld
            id="af-dauerMinuten"
            name="dauerMinuten"
            wert={vorgabeDauer}
            stand={absendeZaehler}
            optionen={dauerOptionen(vorgabeDauer)}
            platzhalter="Dauer wählen"
            fehler={dauerFehler}
            beiAenderung={marken.aendern}
            beschriebenVon={dauerFehler ? "af-dauerMinuten-err" : undefined}
          />
          {dauerFehler ? (
            <p id="af-dauerMinuten-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {dauerFehler}
            </p>
          ) : null}
        </div>

        <div>
          {/*
           * NATIVES `<input type="checkbox">` UND NICHT antds `Checkbox` — und das ist seit dem
           * 2026-08-16 GEMESSEN, nicht mehr nur Konvention.
           *
           * Die Auswahlfelder dieses Formulars sind in derselben Runde auf antd gewechselt
           * (`_ui/Felder.tsx`), und der naheliegende naechste Schritt waere gewesen, die zwei
           * Kontrollkaestchen mitzunehmen. DER VERSUCH IST IN DER CI GESCHEITERT: antd v6 meldet
           * `Warning: [antd: Checkbox] \`value\` is not a valid prop, do you mean \`checked\`?`, und
           * `e2e/aufgaben.spec.ts` sammelt Konsolenmeldungen und verlangt eine LEERE Liste. Der Wert
           * kommt zwar trotzdem im Formular an (Vitest belegt `nachweisPflicht=true`) — aber sich auf
           * einen Prop zu stuetzen, von dem die Bibliothek ausdruecklich abraet, ist genau der stille
           * Vertrag, den dieses Projekt nicht will.
           *
           * `value="true"` IST HIER NICHT VERZICHTBAR: ohne es sendet der Browser `"on"`. Das
           * bestuende `istGesetzt` (`KAESTCHEN_AN` kennt `"on"`), waere aber eine zweite Schreibweise
           * fuer dieselbe Zusage — und `RoutineFormular`s Wochentage brauchen ihren `value` ohnehin
           * als ECHTEN Wert (den Index), dort gibt es den Ausweg gar nicht.
           *
           * `.modul input:focus-visible` (`aufgaben.module.css`) deckt den Fokusring ab.
           */}
          <label
            htmlFor="af-nachweispflicht"
            style={{ display: "flex", alignItems: "center", gap: SPACE.xs }}
          >
            <input
              id="af-nachweispflicht"
              type="checkbox"
              name="nachweisPflicht"
              value="true"
              checked={nachweisPflicht}
              onChange={(e) => setNachweisPflicht(e.target.checked)}
            />
            Nachweispflicht
          </label>
        </div>

        {nachweisPflicht ? (
          <div>
            <label htmlFor="af-nachweisart" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
              Nachweisform
            </label>
            <WahlFeld
              id="af-nachweisart"
              name="nachweisArt"
              wert={vorgabeNachweisArt}
              stand={absendeZaehler}
              optionen={NACHWEIS_ARTEN.map((art) => ({
                wert: art,
                text: NACHWEIS_ART_TEXT[art],
              }))}
            />
          </div>
        ) : (
          <input type="hidden" name="nachweisArt" value={vorgabeNachweisArt} />
        )}

        {bestand ? null : darfFuerAndere ? (
          <div>
            {/* NATIV, s. die Begruendung am Kontrollkaestchen „Nachweispflicht" oben. */}
            <label
              htmlFor="af-fuerSichSelbst"
              style={{ display: "flex", alignItems: "center", gap: SPACE.xs }}
            >
              <input
                id="af-fuerSichSelbst"
                type="checkbox"
                name="fuerSichSelbst"
                value="true"
                defaultChecked={fuerSichSelbstVorbelegt}
              />
              Für mich selbst einstellen
            </label>
          </div>
        ) : (
          // KEINE WAHL VORTAEUSCHEN, WO KEINE BESTEHT (Brief): eine BuFDi darf nur fuer sich selbst
          // einstellen (`anfangsZustand()`) — das Formular traegt das als verstecktes Feld statt
          // eines Kontrollkaestchens, das ohnehin immer angehakt bliebe.
          <input type="hidden" name="fuerSichSelbst" value="true" />
        )}

        <div className={FELD_BREIT} style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
          <Button type="primary" htmlType="submit" loading={isPending} disabled={isPending}>
            {bestand ? "Änderungen speichern" : "Aufgabe einstellen"}
          </Button>
          {/* Beim Aendern gibt es einen Ort, an den man zurueckkehrt — beim Einstellen nicht. */}
          {bestand ? <Button href={`/a/${bestand.id}`}>Abbrechen</Button> : null}
        </div>
      </Felder>
    </form>
    </WahlEntwurfKontext.Provider>
  );
}
