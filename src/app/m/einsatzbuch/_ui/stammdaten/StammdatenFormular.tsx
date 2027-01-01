"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Alert, Button, Input, InputNumber, Select, Switch } from "antd";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";
import { fahrzeugSpeichernAction, personSpeichernAction, stichwortSpeichernAction } from "../../_actions/stammdaten";
import { ohneFeld, type FeldFehler } from "../../_lib/actionErgebnis";
import type { FahrzeugDTO, PersonDTO, QualifikationDTO, Stammdatenart, StichwortDTO } from "../../_lib/stammdaten/typen";
import type { Stammeintrag } from "./StammdatenTabelle";

/** Die Textfelder aller drei Arten in einem Zustand; welche davon gelten, entscheidet `art`. */
interface Zustand {
  typ: string;
  kennung: string;
  ruf: string;
  standort: string;
  name: string;
  quali: string;
  gruppe: string;
  reihenfolge: number | null;
  aktiv: boolean;
}

function zustandAus(art: Stammdatenart, eintrag: Stammeintrag | null): Zustand {
  const leer: Zustand = { typ: "", kennung: "", ruf: "", standort: "", name: "", quali: "", gruppe: "", reihenfolge: 0, aktiv: true };
  if (!eintrag) return leer;
  if (art === "fahrzeuge") {
    const f = eintrag as FahrzeugDTO;
    return { ...leer, typ: f.typ, kennung: f.kennung, ruf: f.ruf, standort: f.standort, aktiv: f.aktiv };
  }
  if (art === "personal") {
    const p = eintrag as PersonDTO;
    return { ...leer, name: p.name, quali: p.quali, aktiv: p.aktiv };
  }
  const s = eintrag as StichwortDTO;
  return { ...leer, gruppe: s.gruppe, name: s.name, reihenfolge: s.reihenfolge, aktiv: s.aktiv };
}

/**
 * Anlegen und Bearbeiten eines Stammdateneintrags (Vorbild `uav/_ui/admin/AufgabeFormular.tsx`:
 * eigenes `<form>` mit `useState`, kein antd-`Form`). Die Actions sind direkt importiert
 * (Falle 9); geprüft wird auf dem Server, dessen Feldfehler stehen unter dem jeweiligen Feld.
 */
export function StammdatenFormular({
  art,
  eintrag,
  qualifikationen,
  onGespeichert,
  onAbbrechen,
}: {
  art: Stammdatenart;
  /** `null`: anlegen. Sonst wird dieser Eintrag geändert. */
  eintrag: Stammeintrag | null;
  /** Die Auswahl fürs Personal, in Rangfolge (IDA-282). */
  qualifikationen: QualifikationDTO[];
  onGespeichert: () => void;
  onAbbrechen: () => void;
}) {
  const [z, setZ] = useState<Zustand>(() => zustandAus(art, eintrag));
  // IDA-358: die Eingaben liegen je Eintrag auf dem Gerät, bis das Speichern bestätigt ist.
  const entwurf = useEntwurf({ schluessel: eintrag ? `einsatzbuch:${art}:${eintrag.id}:${fingerabdruck(eintrag)}` : `einsatzbuch:${art}:neu`, stand: z, wiederherstellen: setZ });
  const [fehler, setFehler] = useState<string | null>(null);
  const [feldFehler, setFeldFehler] = useState<FeldFehler>({});
  const [laeuft, setLaeuft] = useState(false);
  const basis = useId();
  const setze = <K extends keyof Zustand>(feld: K, wert: Zustand[K]) => {
    setZ((alt) => ({ ...alt, [feld]: wert }));
    setFeldFehler((alt) => ohneFeld(alt, feld));
  };

  function speichere() {
    const id = eintrag?.id ?? null;
    if (art === "fahrzeuge") return fahrzeugSpeichernAction(id, { typ: z.typ, kennung: z.kennung, ruf: z.ruf, standort: z.standort, aktiv: z.aktiv });
    if (art === "personal") return personSpeichernAction(id, { name: z.name, quali: z.quali, aktiv: z.aktiv });
    return stichwortSpeichernAction(id, { gruppe: z.gruppe, name: z.name, reihenfolge: z.reihenfolge, aktiv: z.aktiv });
  }

  function absenden(ereignis: FormEvent<HTMLFormElement>): void {
    ereignis.preventDefault();
    setFehler(null);
    setFeldFehler({});
    // Ein geleertes Feld liefert `null`; das Schema hätte dafür nur einen englischen Typfehler.
    if (art === "stichworte" && z.reihenfolge === null) {
      setFeldFehler({ reihenfolge: "Bitte eine Zahl von 0 bis 9999 eintragen" });
      return;
    }
    setLaeuft(true);
    void speichere()
      .then((ergebnis) => {
        if (ergebnis.ok) {
          entwurf.verwerfen();
          onGespeichert();
          return;
        }
        setFehler(ergebnis.fehler);
        setFeldFehler(ergebnis.feldFehler ?? {});
      })
      .catch(() => setFehler("Speichern ist fehlgeschlagen. Bitte noch einmal versuchen."))
      .finally(() => setLaeuft(false));
  }

  /** Ein Textfeld mit sichtbarem Label und Feldfehler darunter. */
  const text = (feld: "typ" | "kennung" | "ruf" | "standort" | "name" | "gruppe", label: string) => (
    <Feld id={`${basis}-${feld}`} label={label} fehler={feldFehler[feld]}>
      <Input
        id={`${basis}-${feld}`}
        value={z[feld]}
        status={feldFehler[feld] ? "error" : undefined}
        aria-invalid={feldFehler[feld] ? true : undefined}
        aria-describedby={feldFehler[feld] ? `${basis}-${feld}-fehler` : undefined}
        onChange={(e) => setze(feld, e.target.value)}
      />
    </Feld>
  );
  /**
   * Liste statt Freitext (DRK-488), seit IDA-282 aus der Datenbank. Volle Breite: Ohne sie schrumpft
   * das Feld auf seinen Wert. Ein Altwert außerhalb der Liste bleibt sichtbar, speichern lässt ihn
   * der Server nicht.
   */
  const quali = (
    <Feld id={`${basis}-quali`} label="Qualifikation" fehler={feldFehler.quali}>
      <Select
        id={`${basis}-quali`}
        style={{ width: "100%" }}
        value={z.quali || undefined}
        placeholder="Qualifikation wählen"
        options={qualifikationen.map((q) => ({ value: q.kurz, label: `${q.kurz} – ${q.lang}` }))}
        status={feldFehler.quali ? "error" : undefined}
        aria-invalid={feldFehler.quali ? true : undefined}
        aria-describedby={feldFehler.quali ? `${basis}-quali-fehler` : undefined}
        onChange={(wert: string) => setze("quali", wert)}
      />
    </Feld>
  );

  return (
    <form onSubmit={absenden} style={{ display: "grid", gap: SPACE.md }}>
      <EntwurfHinweis entwurf={entwurf} />
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}

      {art === "fahrzeuge" ? (
        <>
          {text("typ", "Typ")}
          {text("kennung", "Kennung")}
          {text("ruf", "Funkrufname")}
          {text("standort", "Standort")}
        </>
      ) : null}

      {art === "personal" ? (
        <>
          {text("name", "Name (Nachname, Vorname)")}
          {quali}
        </>
      ) : null}

      {art === "stichworte" ? (
        <>
          {text("gruppe", "Gruppe")}
          {text("name", "Stichwort")}
          {/* Bewusst ohne `min`/`max` wie bei der Frist (`EinstellungenFormular`): antd klemmte
              getippte 10000 beim Verlassen still auf 9999. So lehnt der Server sie am Feld ab. */}
          <Feld id={`${basis}-reihenfolge`} label="Reihenfolge" fehler={feldFehler.reihenfolge}>
            <InputNumber
              id={`${basis}-reihenfolge`}
              precision={0}
              value={z.reihenfolge}
              status={feldFehler.reihenfolge ? "error" : undefined}
              aria-invalid={feldFehler.reihenfolge ? true : undefined}
              aria-describedby={feldFehler.reihenfolge ? `${basis}-reihenfolge-fehler` : undefined}
              onChange={(wert) => setze("reihenfolge", typeof wert === "number" ? wert : null)}
            />
            <div style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>0 bis 9999</div>
          </Feld>
        </>
      ) : null}

      <label style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        <Switch checked={z.aktiv} onChange={(an) => setze("aktiv", an)} />
        Aktiv
      </label>

      <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
        <Button type="primary" htmlType="submit" loading={laeuft}>
          Speichern
        </Button>
        <Button onClick={onAbbrechen}>Abbrechen</Button>
      </div>
    </form>
  );
}

/** Label über dem Feld, Fehlertext darunter — die Fehler kommen aus der Server Action. */
export function Feld({ id, label, fehler, children }: { id: string; label: string; fehler?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} style={{ ...SCHRIFT.neben, display: "block", marginBlockEnd: SPACE.xs }}>
        {label}
      </label>
      {children}
      {fehler ? (
        <div id={`${id}-fehler`} style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>
          {fehler}
        </div>
      ) : null}
    </div>
  );
}
