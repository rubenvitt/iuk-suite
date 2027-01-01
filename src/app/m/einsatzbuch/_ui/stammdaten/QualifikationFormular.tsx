"use client";

import { useId, useState, type FormEvent } from "react";
import { Alert, Button, Input, InputNumber } from "antd";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";
import { qualifikationSpeichernAction } from "../../_actions/stammdaten";
import { ohneFeld, type FeldFehler } from "../../_lib/actionErgebnis";
import type { QualifikationDTO } from "../../_lib/stammdaten/typen";
import { Feld } from "./StammdatenFormular";

/**
 * Anlegen und Bearbeiten einer Qualifikation (IDA-282), gebaut wie `StammdatenFormular`: eigenes
 * `<form>`, Action direkt importiert (Falle 9), Feldfehler vom Server unter dem Feld.
 */
export function QualifikationFormular({
  eintrag,
  vorschlagRang,
  anzahl,
  onGespeichert,
  onAbbrechen,
}: {
  /** `null`: anlegen. */
  eintrag: QualifikationDTO | null;
  /** Rang einer neuen Qualifikation: hinter der bisher niedrigsten. */
  vorschlagRang: number;
  /** Wie viele Personen die Qualifikation tragen; nur beim Bearbeiten. */
  anzahl: number;
  onGespeichert: () => void;
  onAbbrechen: () => void;
}) {
  const [kurz, setKurz] = useState(eintrag?.kurz ?? "");
  const [lang, setLang] = useState(eintrag?.lang ?? "");
  const [rang, setRang] = useState<number | null>(eintrag?.rang ?? vorschlagRang);
  const [fehler, setFehler] = useState<string | null>(null);
  const [feldFehler, setFeldFehler] = useState<FeldFehler>({});
  const entmarkiere = (feld: string) => setFeldFehler((alt) => ohneFeld(alt, feld));
  const [laeuft, setLaeuft] = useState(false);
  const basis = useId();
  // IDA-358: die Eingaben liegen je Qualifikation auf dem Gerät, bis das Speichern bestätigt ist.
  const entwurf = useEntwurf({
    schluessel: eintrag ? `einsatzbuch:qualifikation:${eintrag.id}:${fingerabdruck(eintrag)}` : "einsatzbuch:qualifikation:neu",
    stand: { kurz, lang, rang },
    wiederherstellen: (w) => { setKurz(w.kurz); setLang(w.lang); setRang(w.rang); },
  });

  function absenden(ereignis: FormEvent<HTMLFormElement>): void {
    ereignis.preventDefault();
    setFehler(null);
    setFeldFehler({});
    // Ein geleertes Feld liefert `null`; das Schema hätte dafür nur einen englischen Typfehler.
    if (rang === null) {
      setFeldFehler({ rang: "Bitte eine Zahl von 1 bis 99 eintragen" });
      return;
    }
    setLaeuft(true);
    void qualifikationSpeichernAction(eintrag?.id ?? null, { kurz, lang, rang })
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

  const kurzGeaendert = eintrag !== null && kurz.trim() !== eintrag.kurz;

  return (
    <form onSubmit={absenden} style={{ display: "grid", gap: SPACE.md }}>
      <EntwurfHinweis entwurf={entwurf} />
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}

      <Feld id={`${basis}-kurz`} label="Kurzform" fehler={feldFehler.kurz}>
        <Input
          id={`${basis}-kurz`}
          value={kurz}
          status={feldFehler.kurz ? "error" : undefined}
          aria-invalid={feldFehler.kurz ? true : undefined}
          aria-describedby={`${basis}-kurz-hinweis${feldFehler.kurz ? ` ${basis}-kurz-fehler` : ""}`}
          onChange={(e) => { setKurz(e.target.value); entmarkiere("kurz"); }}
        />
        <div id={`${basis}-kurz-hinweis`} style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>
          {kurzGeaendert && anzahl > 0
            ? `Die neue Kurzform gilt beim Speichern für ${anzahl === 1 ? "eine Person" : `${anzahl} Personen`}. Abgeschlossene Einsätze behalten die alte.`
            : "Höchstens 20 Zeichen"}
        </div>
      </Feld>

      <Feld id={`${basis}-lang`} label="Bezeichnung" fehler={feldFehler.lang}>
        <Input
          id={`${basis}-lang`}
          value={lang}
          status={feldFehler.lang ? "error" : undefined}
          aria-invalid={feldFehler.lang ? true : undefined}
          aria-describedby={feldFehler.lang ? `${basis}-lang-fehler` : undefined}
          onChange={(e) => { setLang(e.target.value); entmarkiere("lang"); }}
        />
      </Feld>

      {/* Bewusst ohne `min`/`max` wie bei der Reihenfolge der Stichworte: so lehnt der Server
          einen Wert außerhalb am Feld ab, statt dass antd ihn still klemmt. */}
      <Feld id={`${basis}-rang`} label="Rang" fehler={feldFehler.rang}>
        <InputNumber
          id={`${basis}-rang`}
          precision={0}
          value={rang}
          status={feldFehler.rang ? "error" : undefined}
          aria-invalid={feldFehler.rang ? true : undefined}
          aria-describedby={`${basis}-rang-hinweis${feldFehler.rang ? ` ${basis}-rang-fehler` : ""}`}
          onChange={(wert) => { setRang(typeof wert === "number" ? wert : null); entmarkiere("rang"); }}
        />
        <div id={`${basis}-rang-hinweis`} style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>
          1 ist die höchste
        </div>
      </Feld>

      <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
        <Button type="primary" htmlType="submit" loading={laeuft}>
          Speichern
        </Button>
        <Button onClick={onAbbrechen}>Abbrechen</Button>
      </div>
    </form>
  );
}
