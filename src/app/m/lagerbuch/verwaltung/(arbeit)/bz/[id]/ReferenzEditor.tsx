"use client";

import { useState, useTransition } from "react";
import { Input, InputNumber } from "antd";
import { geraetSpeichern } from "../../../../_actions/bz";
import { HIORG_ID_MAX } from "../../../../_lib/grenzen";
import type { LagerortOption } from "../../../../_lib/lesepfade/bz";
import { Stammdaten, StammdatenEingabe } from "../../../../_ui/Stammdaten";
import { fachWerte, PillenFeld, standortWerte } from "../../../../_ui/Pillen";
import { ohneFelder } from "../../../../_ui/feldFehler";

const SPEICHER_FEHLER = "Das BZ-Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

export type BzEditorWerte = {
  id: string;
  name: string;
  barcode: string | null;
  hiorgId: string | null;
  lagerortId: string;
  /** IDA-433: das Fach auf der Einheit, `null` = keins. */
  fachLabel: string | null;
  streifenLot: string | null;
  level1Label: string | null;
  level1Min: number | null;
  level1Max: number | null;
  level2Label: string | null;
  level2Min: number | null;
  level2Max: number | null;
};

type TextFeld = "name" | "barcode" | "hiorgId" | "streifenLot" | "level1Label" | "level2Label";
type ZahlFeld = "level1Min" | "level1Max" | "level2Min" | "level2Max";

function optionalerText(wert: string | null): string | undefined {
  const normalisiert = wert?.trim() ?? "";
  return normalisiert || undefined;
}

function optionalZahl(wert: number | null): number | undefined {
  return wert ?? undefined;
}

function payload(w: BzEditorWerte) {
  return {
    id: w.id,
    name: w.name.trim(),
    barcode: optionalerText(w.barcode),
    hiorgId: w.hiorgId?.trim() ?? "",
    lagerortId: w.lagerortId,
    fachLabel: optionalerText(w.fachLabel),
    streifenLot: optionalerText(w.streifenLot),
    level1Label: optionalerText(w.level1Label),
    level1Min: optionalZahl(w.level1Min),
    level1Max: optionalZahl(w.level1Max),
    level2Label: optionalerText(w.level2Label),
    level2Min: optionalZahl(w.level2Min),
    level2Max: optionalZahl(w.level2Max),
  };
}

/**
 * Die Angaben eines BZ-Geräts. ⚠️ `payload()` schickt alle Felder, `geraetSpeichern` schreibt die
 * Stammzeile ganz. ⚠️ Der Aufrufer setzt `key={geraet.id}`: kein Entwurf des vorigen Geräts.
 */
export function ReferenzEditor({ geraet, lagerorte, faecher = {} }: {
  geraet: BzEditorWerte;
  lagerorte: LagerortOption[];
  /** IDA-433: die Fächer je Einheit. */
  faecher?: Record<string, string[]>;
}) {
  const [entwurf, setEntwurf] = useState(geraet);
  const [fehler, setFehler] = useState<string | null>(null);
  const [feldFehler, setFeldFehler] = useState<Record<string, string>>({});
  const [gespeichert, setGespeichert] = useState(false);
  const [laeuft, starten] = useTransition();

  function aendern(aenderung: Partial<BzEditorWerte>): void {
    setGespeichert(false);
    setEntwurf((vorher) => ({ ...vorher, ...aenderung }));
    setFeldFehler((vorher) => ohneFelder(vorher, aenderung));
  }


  function speichern(): void {
    const werte = { ...entwurf, name: entwurf.name.trim() };
    setFehler(null);
    setFeldFehler({});
    starten(async () => {
      try {
        const ergebnis = await geraetSpeichern(payload(werte));
        if (!ergebnis.ok) {
          setFehler(ergebnis.fehler);
          setFeldFehler(ergebnis.feldFehler ?? {});
          return;
        }
        setGespeichert(true);
      } catch {
        setFehler(SPEICHER_FEHLER);
      }
    });
  }

  const hier = faecher[entwurf.lagerortId] ?? [];
  const aufEinheit = lagerorte.find((o) => o.id === entwurf.lagerortId)?.typ === "fahrzeug";

  function textFeld(feld: TextFeld, label: string, angaben: { placeholder?: string; maxLength?: number } = {}) {
    return (
      <StammdatenEingabe label={label} fehler={feldFehler[feld]}>
        <Input
          aria-label={label}
          autoComplete="off"
          {...angaben}
          value={entwurf[feld] ?? ""}
          onChange={(ereignis) => aendern({ [feld]: ereignis.target.value })}
        />
      </StammdatenEingabe>
    );
  }

  function zahlFeld(feld: ZahlFeld, label: string) {
    return (
      <StammdatenEingabe label={label} fehler={feldFehler[feld]}>
        <InputNumber<number>
          aria-label={label}
          value={entwurf[feld]}
          precision={0}
          onChange={(wert) => aendern({ [feld]: wert })}
          style={{ width: "100%" }}
        />
      </StammdatenEingabe>
    );
  }

  return (
    <Stammdaten laeuft={laeuft} gespeichert={gespeichert} onSpeichern={speichern} fehler={fehler}>
      <StammdatenEingabe label="Standort" fehler={feldFehler.lagerortId} breit>
        <PillenFeld
          name="Standort" werte={standortWerte(lagerorte)} value={entwurf.lagerortId}
          onChange={(id) => { if (id && id !== entwurf.lagerortId) aendern({ lagerortId: id, fachLabel: id === geraet.lagerortId ? geraet.fachLabel : null }); }}
        />
      </StammdatenEingabe>
      {hier.length > 0 ? (
        <StammdatenEingabe label="Fach" fehler={feldFehler.fachLabel} breit>
          <PillenFeld name="Fach" leer="Kein Fach" werte={fachWerte(hier, entwurf.fachLabel)} value={entwurf.fachLabel} onChange={(fachLabel) => aendern({ fachLabel })} />
        </StammdatenEingabe>
      ) : aufEinheit ? (
        <StammdatenEingabe label="Fach" fehler={feldFehler.fachLabel}>
          <Input aria-label="Fach" autoComplete="off" value={entwurf.fachLabel ?? ""} onChange={(e) => aendern({ fachLabel: e.target.value })} />
        </StammdatenEingabe>
      ) : null}
      {textFeld("name", "Name")}
      {textFeld("barcode", "Barcode")}
      {textFeld("hiorgId", "HiOrg-ID", { placeholder: "z. B. 123K12345", maxLength: HIORG_ID_MAX })}
      {textFeld("streifenLot", "Streifen-Lot")}
      {textFeld("level1Label", "Level 1")}
      {zahlFeld("level1Min", "Level 1 von")}
      {zahlFeld("level1Max", "Level 1 bis")}
      {textFeld("level2Label", "Level 2")}
      {zahlFeld("level2Min", "Level 2 von")}
      {zahlFeld("level2Max", "Level 2 bis")}
    </Stammdaten>
  );
}
