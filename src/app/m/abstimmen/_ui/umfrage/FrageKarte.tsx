"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { Button, Input, InputNumber, Radio, Switch, Tooltip } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { ART_INFO, MIT_OPTIONEN, MIT_SONSTIGES, optionAnfuegen, optionEntfernen } from "../../_lib/umfrage/baukasten";
import { MAX_OPTIONEN, MAX_TEXT, type Frage } from "../../_lib/umfrage/fragen";
import s from "./baukasten.module.css";

/** Warum ein gesperrtes Bedienelement gesperrt ist — steht sichtbar an der Karte, nicht nur im Tooltip (README, Formulare 1). */
export const GESPERRT_GRUND = "Gesperrt, weil schon Antworten da sind.";

type Props = {
  frage: Frage;
  /** Laufende Nummer, `null` für eine Zwischenüberschrift. */
  nummer: number | null;
  erste: boolean;
  letzte: boolean;
  /** Schon Antworten da: nur Texte, Pflicht und Reihenfolge sind änderbar (`strukturSignatur`). */
  gesperrt: boolean;
  probleme: string[];
  onAendern: (f: Frage) => void;
  onArtWechseln: () => void;
  onHoch: () => void;
  onRunter: () => void;
  onDuplizieren: () => void;
  onLoeschen: () => void;
};

/**
 * EINE FRAGE ALS KARTE. Kopf mit Nummer und Art samt Werkzeugen (nach oben, nach unten, duplizieren, löschen),
 * darunter Text, Hilfe, die Angaben der Art und im Fuß „Art wechseln“ und der Pflicht-Schalter.
 *
 * Optionen: Enter legt hinter der Zeile eine neue an und setzt den Fokus hinein (bei gesperrter Struktur
 * springt er nur weiter); Rücktaste in einer leeren Option entfernt sie und springt zurück.
 */
export function FrageKarte({ frage, nummer, erste, letzte, gesperrt, probleme, onAendern, onArtWechseln, onHoch, onRunter, onDuplizieren, onLoeschen }: Props) {
  const basis = useId();
  const info = ART_INFO[frage.art];
  const abschnitt = frage.art === "abschnitt";
  const name = nummer === null ? "Zwischenüberschrift" : `Frage ${nummer}`;
  const optionen = frage.optionen ?? [];
  const wurzel = useRef<HTMLElement>(null);
  const fokusOption = useRef<string | null>(null);

  useEffect(() => {
    if (!fokusOption.current) return;
    const ziel = wurzel.current?.querySelector<HTMLInputElement>(`[data-option-id="${CSS.escape(fokusOption.current)}"] input`);
    fokusOption.current = null;
    ziel?.focus();
  }, [frage.optionen]);

  const setze = (teil: Partial<Frage>) => onAendern({ ...frage, ...teil });
  const ohne = (schluessel: keyof Frage) => {
    const neu = { ...frage };
    delete neu[schluessel];
    onAendern(neu);
  };

  function fokussiereOption(index: number) {
    const id = optionen[index]?.id;
    if (!id) return;
    wurzel.current?.querySelector<HTMLInputElement>(`[data-option-id="${CSS.escape(id)}"] input`)?.focus();
  }

  function anfuegen(nach?: number) {
    if (gesperrt || optionen.length >= MAX_OPTIONEN) return;
    const r = optionAnfuegen(frage, nach);
    fokusOption.current = r.neueId;
    onAendern(r.frage);
  }

  function tasteInOption(e: KeyboardEvent<HTMLInputElement>, index: number) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (gesperrt || optionen.length >= MAX_OPTIONEN) fokussiereOption(index + 1);
      else anfuegen(index);
    } else if (e.key === "Backspace" && optionen[index].text === "" && optionen.length > 1 && !gesperrt) {
      e.preventDefault();
      fokusOption.current = index > 0 ? optionen[index - 1].id : optionen[1].id;
      onAendern(optionEntfernen(frage, optionen[index].id));
    }
  }

  const gesperrtHinweis = gesperrt ? <p className={s.neben}>{GESPERRT_GRUND} Art, Optionen und Grenzen bleiben, wie sie sind.</p> : null;

  return (
    <section
      ref={wurzel}
      className={s.karte}
      data-rolle="frage-karte"
      data-frage-id={frage.id}
      data-art={frage.art}
      data-problem={probleme.length ? "ja" : undefined}
      aria-label={frage.titel.trim() ? `${name}: ${frage.titel}` : name}
    >
      <div className={s.kartenKopf}>
        <span className={s.kartenMarke}>
          <span className={s.kartenNummer}>{name}</span>
          <span aria-hidden="true">·</span>
          <Icons8Ikone name={info.ikone} groesse={16} />
          <span>{info.titel}</span>
        </span>
        <span className={s.werkzeuge}>
          <Tooltip title="Nach oben">
            <Button type="text" data-rolle="nach-oben" aria-label={`${name} nach oben`} disabled={erste} onClick={onHoch}
              icon={<Icons8Ikone name="arrow-up" groesse={16} />} />
          </Tooltip>
          <Tooltip title="Nach unten">
            <Button type="text" data-rolle="nach-unten" aria-label={`${name} nach unten`} disabled={letzte} onClick={onRunter}
              icon={<Icons8Ikone name="arrow-down" groesse={16} />} />
          </Tooltip>
          <Tooltip title="Duplizieren">
            <Button type="text" data-rolle="frage-duplizieren" aria-label={`${name} duplizieren`} disabled={gesperrt} onClick={onDuplizieren}
              icon={<Icons8Ikone name="copy" groesse={16} />} />
          </Tooltip>
          <Tooltip title="Löschen">
            <Button type="text" data-rolle="frage-loeschen" aria-label={`${name} löschen`} disabled={gesperrt} onClick={onLoeschen}
              icon={<Icons8Ikone name="trash" groesse={16} />} />
          </Tooltip>
        </span>
      </div>

      <div className={s.feld}>
        <Input
          id={`${basis}-titel`}
          data-rolle="frage-titel"
          aria-label={abschnitt ? "Text der Zwischenüberschrift" : `Text von ${name}`}
          placeholder={abschnitt ? "Zwischenüberschrift" : "Frage"}
          value={frage.titel}
          maxLength={MAX_TEXT}
          status={probleme.length && frage.titel.trim() === "" ? "error" : undefined}
          onChange={(e) => setze({ titel: e.target.value })}
        />
        <Input
          data-rolle="frage-hilfe"
          aria-label={`Hilfetext zu ${name}`}
          placeholder={abschnitt ? "Satz unter der Überschrift (freiwillig)" : "Hilfetext (freiwillig)"}
          value={frage.hilfe ?? ""}
          maxLength={MAX_TEXT}
          onChange={(e) => (e.target.value === "" ? ohne("hilfe") : setze({ hilfe: e.target.value }))}
        />
      </div>

      {MIT_OPTIONEN.has(frage.art) ? (
        <div className={s.feld} role="group" aria-label={`Optionen von ${name}`}>
          <div className={s.optionen}>
            {optionen.map((o, i) => (
              <div key={o.id} className={s.option} data-option-id={o.id}>
                <span className={s.optionZeichen} data-art={frage.art} aria-hidden="true">{frage.art === "liste" ? `${i + 1}.` : null}</span>
                <Input
                  data-rolle="option-text"
                  aria-label={`Option ${i + 1} von ${name}`}
                  placeholder={`Option ${i + 1}`}
                  value={o.text}
                  maxLength={MAX_TEXT}
                  status={probleme.length && o.text.trim() === "" ? "error" : undefined}
                  onChange={(e) => onAendern({ ...frage, optionen: optionen.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })}
                  onKeyDown={(e) => tasteInOption(e, i)}
                />
                <Button type="text" data-rolle="option-entfernen" aria-label={`Option ${i + 1} entfernen`}
                  disabled={gesperrt || optionen.length <= 1}
                  onClick={() => {
                    fokusOption.current = optionen[i + 1]?.id ?? optionen[i - 1]?.id ?? null;
                    onAendern(optionEntfernen(frage, o.id));
                  }}
                  icon={<Icons8Ikone name="close" groesse={16} />} />
              </div>
            ))}
          </div>
          <div>
            <Button type="text" data-rolle="option-hinzufuegen" disabled={gesperrt || optionen.length >= MAX_OPTIONEN}
              icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => anfuegen()}>
              Option hinzufügen
            </Button>
          </div>
          {!gesperrt ? <p className={s.neben}>Enter legt die nächste Option an.</p> : null}
          {MIT_SONSTIGES.has(frage.art) ? (
            <label className={s.schalter}>
              <Switch checked={!!frage.sonstiges} disabled={gesperrt}
                onChange={(an) => (an ? setze({ sonstiges: true }) : ohne("sonstiges"))} />
              „Sonstiges“ mit eigenem Textfeld anbieten
            </label>
          ) : null}
        </div>
      ) : null}

      {frage.art === "mehrfach" ? (
        <Grenzen frage={frage} gesperrt={gesperrt} ganz titelMin="Mindestens ankreuzen" titelMax="Höchstens ankreuzen" onAendern={onAendern} />
      ) : null}
      {frage.art === "zahl" ? (
        <Grenzen frage={frage} gesperrt={gesperrt} titelMin="Kleinste Zahl" titelMax="Größte Zahl" onAendern={onAendern} />
      ) : null}

      {frage.art === "skala" ? (
        <div className={s.feld}>
          <span className={s.feldTitel} id={`${basis}-bis`}>Skala</span>
          <Radio.Group aria-labelledby={`${basis}-bis`} value={frage.skala?.bis ?? 5} disabled={gesperrt}
            onChange={(e) => setze({ skala: { ...frage.skala, bis: e.target.value as 5 | 10 } })}
            options={[{ value: 5, label: "1 bis 5" }, { value: 10, label: "1 bis 10" }]} />
          <div className={s.zweiSpalten}>
            <Input aria-label={`Beschriftung von 1 bei ${name}`} placeholder="Beschriftung von 1, z. B. gar nicht" value={frage.skala?.links ?? ""}
              maxLength={MAX_TEXT}
              onChange={(e) => setze({ skala: { bis: frage.skala?.bis ?? 5, ...mitBeschriftung(frage.skala, "links", e.target.value) } })} />
            <Input aria-label={`Beschriftung von ${frage.skala?.bis ?? 5} bei ${name}`}
              placeholder={`Beschriftung von ${frage.skala?.bis ?? 5}, z. B. sehr`} value={frage.skala?.rechts ?? ""} maxLength={MAX_TEXT}
              onChange={(e) => setze({ skala: { bis: frage.skala?.bis ?? 5, ...mitBeschriftung(frage.skala, "rechts", e.target.value) } })} />
          </div>
        </div>
      ) : null}

      {/* Immer im DOM, höflich angesagt: der Baukasten zeigt Probleme erst nach der Ruhezeit (kein Alarm bei Enter). */}
      <div data-rolle="karten-probleme" aria-live="polite">
        {probleme.map((p) => <p key={p} className={s.fehler}>{p}</p>)}
      </div>

      <div className={s.kartenFuss}>
        <span>
          <Button data-rolle="art-wechseln" disabled={gesperrt} onClick={onArtWechseln} icon={<Icons8Ikone name="swap" groesse={16} />}>
            Art wechseln
          </Button>
        </span>
        {!abschnitt ? (
          <label className={s.schalter}>
            <Switch data-rolle="pflicht" checked={frage.pflicht} onChange={(an) => setze({ pflicht: an })} />
            Pflichtfrage
          </label>
        ) : null}
      </div>
      {gesperrtHinweis}
    </section>
  );
}

/** Die Beschriftungen der Skala; ein leerer Text fällt weg, statt als "" gespeichert zu werden. */
function mitBeschriftung(skala: Frage["skala"], seite: "links" | "rechts", text: string): { links?: string; rechts?: string } {
  const neu: { links?: string; rechts?: string } = {};
  if (skala?.links !== undefined) neu.links = skala.links;
  if (skala?.rechts !== undefined) neu.rechts = skala.rechts;
  if (text === "") delete neu[seite];
  else neu[seite] = text;
  return neu;
}

/** Kleinster und größter Wert (Zahl) bzw. Anzahl (Mehrfachauswahl); leer heißt: keine Grenze. */
function Grenzen({ frage, gesperrt, ganz = false, titelMin, titelMax, onAendern }: {
  frage: Frage; gesperrt: boolean; ganz?: boolean; titelMin: string; titelMax: string; onAendern: (f: Frage) => void;
}) {
  const basis = useId();
  const setze = (schluessel: "min" | "max", wert: number | null) => {
    const neu = { ...frage };
    if (wert === null || !Number.isFinite(wert)) delete neu[schluessel];
    else neu[schluessel] = wert;
    onAendern(neu);
  };
  const verdreht = frage.min !== undefined && frage.max !== undefined && frage.min > frage.max;
  const anzahl = frage.optionen?.length ?? 0;
  return (
    <div className={s.feld}>
      <div className={s.zweiSpalten}>
        <div className={s.feld}>
          <label className={s.feldTitel} htmlFor={`${basis}-min`}>{titelMin}</label>
          <InputNumber id={`${basis}-min`} value={frage.min ?? null} disabled={gesperrt} placeholder="keine Grenze" style={{ inlineSize: "100%" }}
            {...(ganz ? { min: 0, max: Math.max(anzahl, 1), precision: 0 } : {})}
            status={verdreht ? "error" : undefined} onChange={(v) => setze("min", v)} />
        </div>
        <div className={s.feld}>
          <label className={s.feldTitel} htmlFor={`${basis}-max`}>{titelMax}</label>
          <InputNumber id={`${basis}-max`} value={frage.max ?? null} disabled={gesperrt} placeholder="keine Grenze" style={{ inlineSize: "100%" }}
            {...(ganz ? { min: 1, max: Math.max(anzahl, 1), precision: 0 } : {})}
            status={verdreht ? "error" : undefined} onChange={(v) => setze("max", v)} />
        </div>
      </div>
      <div aria-live="polite" data-rolle="grenzen-problem">{verdreht ? <p className={s.fehler}>Der kleinste Wert ist größer als der größte.</p> : null}</div>
    </div>
  );
}
