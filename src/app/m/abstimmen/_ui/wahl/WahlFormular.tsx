"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Input, Radio } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { wahlAnlegen, wahlBearbeiten } from "../../_actions/wahl";
import { artHinweis, fristAlsFeld, fristAusFeld } from "../../_lib/wahl/oberflaeche";
import type { Reihenfolge } from "../../_lib/wahl/zustand";
import s from "../abstimmen.module.css";

/** Was das Formular zum Bearbeiten bekommt — nur serialisierbare Werte (RSC-Grenze). */
export type WahlVorlage = {
  id: string;
  titel: string;
  beschreibung: string;
  plaetze: number;
  reihenfolge: Reihenfolge;
  frist: number | null;
  kandidaten: { name: string; zusatz: string | null }[];
};

type Zeile = { schluessel: number; name: string; zusatz: string };
type Fehler = Partial<Record<"titel" | "kandidaten" | "plaetze" | "frist", string>>;

const MAX_KANDIDIERENDE = 20;
let naechster = 0;
const zeile = (name = "", zusatz = ""): Zeile => ({ schluessel: ++naechster, name, zusatz });

function Feld({ id, titel, fehler, hilfe, children }: { id?: string; titel: string; fehler?: string; hilfe?: string; children: React.ReactNode }) {
  return (
    <div className={s.feld}>
      {id ? <label className={s.feldTitel} htmlFor={id}>{titel}</label> : <span className={s.feldTitel}>{titel}</span>}
      {children}
      {fehler ? <span className={s.feldFehler} role="alert">{fehler}</span> : hilfe ? <span className={s.neben}>{hilfe}</span> : null}
    </div>
  );
}

/**
 * Anlegen (`wahl` fehlt) oder Bearbeiten im Entwurf. Was fehlt, steht am Feld; der Knopf ist nie grau.
 * Nach dem Anlegen geht es auf die Seite der Wahl — dort ist „Wahl öffnen“ der nächste Schritt.
 */
export function WahlFormular({ wahl }: { wahl?: WahlVorlage }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [titel, setTitel] = useState(wahl?.titel ?? "");
  const [beschreibung, setBeschreibung] = useState(wahl?.beschreibung ?? "");
  const [kandidaten, setKandidaten] = useState<Zeile[]>(() =>
    wahl?.kandidaten.length ? wahl.kandidaten.map((k) => zeile(k.name, k.zusatz ?? "")) : [zeile()],
  );
  const [plaetze, setPlaetze] = useState(String(wahl?.plaetze ?? 1));
  const [reihenfolge, setReihenfolge] = useState<Reihenfolge>(wahl?.reihenfolge ?? "alphabetisch");
  const [frist, setFrist] = useState(fristAlsFeld(wahl?.frist ?? null));
  const [fehler, setFehler] = useState<Fehler>({});
  const [allgemein, setAllgemein] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const benannt = kandidaten.filter((k) => k.name.trim());
  const plaetzeZahl = Number(plaetze);

  function aendere(schluessel: number, teil: Partial<Zeile>) {
    setKandidaten((liste) => liste.map((k) => (k.schluessel === schluessel ? { ...k, ...teil } : k)));
  }

  async function speichern() {
    const fristMs = fristAusFeld(frist);
    const neu: Fehler = {};
    if (!titel.trim()) neu.titel = "Bitte einen Titel angeben.";
    if (benannt.length < 1) neu.kandidaten = "Trag mindestens eine Person ein.";
    if (!/^\d+$/.test(plaetze.trim()) || plaetzeZahl < 1 || plaetzeZahl > 100) neu.plaetze = "Bitte eine Zahl zwischen 1 und 100.";
    if (fristMs === undefined) neu.frist = "Bitte Datum und Uhrzeit wählen.";
    else if (fristMs !== null && fristMs <= new Date().getTime()) neu.frist = "Die Frist liegt in der Vergangenheit.";
    setFehler(neu);
    if (Object.keys(neu).length) return;

    const eingabe = {
      titel,
      beschreibung,
      plaetze: plaetzeZahl,
      reihenfolge,
      frist: fristMs ?? null,
      kandidaten: benannt.map((k) => ({ name: k.name, zusatz: k.zusatz.trim() || null })),
    };
    setLaeuft(true);
    setAllgemein(null);
    try {
      if (wahl) {
        const r = await wahlBearbeiten(wahl.id, eingabe);
        if (!r.ok) { setAllgemein(r.fehler); return; }
        void message.success("Gespeichert.");
        router.refresh();
      } else {
        const r = await wahlAnlegen(eingabe);
        if (!r.ok) { setAllgemein(r.fehler); return; }
        router.push(`/wahlen/${r.daten.id}`);
      }
    } catch {
      setAllgemein("Das ging nicht. Bitte lade die Seite neu.");
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void speichern(); }} noValidate>
      <Feld id="wahl-titel" titel="Titel" fehler={fehler.titel}>
        <Input id="wahl-titel" value={titel} maxLength={200} placeholder="z. B. Wahl der Jugendsprecher:in 2027"
          status={fehler.titel ? "error" : undefined} aria-invalid={!!fehler.titel} onChange={(e) => setTitel(e.target.value)} />
      </Feld>
      <Feld id="wahl-beschreibung" titel="Beschreibung (freiwillig)" hilfe="Steht auf dem Stimmzettel unter dem Titel.">
        <Input.TextArea id="wahl-beschreibung" value={beschreibung} maxLength={2000} autoSize={{ minRows: 2, maxRows: 6 }}
          onChange={(e) => setBeschreibung(e.target.value)} />
      </Feld>

      <div className={s.feld} role="group" aria-labelledby="wahl-kandidaten-titel">
        <span id="wahl-kandidaten-titel" className={s.feldTitel}>Kandidierende</span>
        {kandidaten.map((k, i) => (
          <div key={k.schluessel} className={s.kandidat}>
            <Input value={k.name} maxLength={120} placeholder="Name" aria-label={`Name ${i + 1}`}
              onChange={(e) => aendere(k.schluessel, { name: e.target.value })} />
            <Input value={k.zusatz} maxLength={200} placeholder="Zusatz, z. B. Gruppe (freiwillig)" aria-label={`Zusatz ${i + 1}`}
              onChange={(e) => aendere(k.schluessel, { zusatz: e.target.value })} />
            <Button type="text" icon={<Icons8Ikone name="close" groesse={16} />} aria-label={`Person ${i + 1} entfernen`}
              disabled={kandidaten.length === 1} onClick={() => setKandidaten((l) => l.filter((x) => x.schluessel !== k.schluessel))} />
          </div>
        ))}
        <div>
          <Button icon={<Icons8Ikone name="plus" groesse={16} />} disabled={kandidaten.length >= MAX_KANDIDIERENDE}
            onClick={() => setKandidaten((l) => [...l, zeile()])}>
            Person hinzufügen
          </Button>
        </div>
        {fehler.kandidaten ? <span className={s.feldFehler} role="alert">{fehler.kandidaten}</span> : null}
      </div>

      <Feld id="wahl-plaetze" titel="Zu vergebende Plätze" fehler={fehler.plaetze}
        hilfe={artHinweis(benannt.length, plaetzeZahl >= 1 ? plaetzeZahl : 1)}>
        <Input id="wahl-plaetze" type="number" inputMode="numeric" min={1} max={100} value={plaetze} style={{ maxWidth: 160 }}
          status={fehler.plaetze ? "error" : undefined} aria-invalid={!!fehler.plaetze} onChange={(e) => setPlaetze(e.target.value)} />
      </Feld>

      <Feld titel="Reihenfolge auf dem Stimmzettel">
        <Radio.Group value={reihenfolge} onChange={(e) => setReihenfolge(e.target.value as Reihenfolge)}
          options={[{ value: "alphabetisch", label: "Alphabetisch" }, { value: "eingabe", label: "Wie eingegeben" }]} />
      </Feld>

      <Feld id="wahl-frist" titel="Endet am (freiwillig)" fehler={fehler.frist}
        hilfe="Ohne Datum endet die Wahl, wenn du sie schließt.">
        <Input id="wahl-frist" type="datetime-local" value={frist} style={{ maxWidth: 260 }}
          status={fehler.frist ? "error" : undefined} aria-invalid={!!fehler.frist} onChange={(e) => setFrist(e.target.value)} />
      </Feld>

      {allgemein ? <Alert type="warning" showIcon title={allgemein} style={{ marginBlockEnd: 16 }} /> : null}
      <Button type={wahl ? "default" : "primary"} htmlType="submit" loading={laeuft}>
        {wahl ? "Änderungen speichern" : "Wahl anlegen"}
      </Button>
    </form>
  );
}
