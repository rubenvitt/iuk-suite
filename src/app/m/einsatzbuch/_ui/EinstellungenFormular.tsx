"use client";

import { useState, type FormEvent } from "react";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { Alert, App, Button, Input, InputNumber, Switch } from "antd";
import { Felder } from "@/core/seite/Seite";
import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";
import { einstellungenSpeichernAction } from "../_actions/einstellungen";
import { ohneFeld, type FeldFehler } from "../_lib/actionErgebnis";
import type { Einstellungen } from "../_lib/einstellungen";
import { Feld } from "./stammdaten/StammdatenFormular";

/**
 * Die Einstellungen des Einsatzbuch-Rechners. Geprüft wird auf dem Server
 * (`einstellungenSchema`), dessen Feldfehler stehen am Feld.
 *
 * ⚠️ DIE FRIST HAT BEWUSST KEIN `min`/`max` AM FELD. antds `InputNumber` klemmt einen Wert
 * außerhalb des Bereichs beim Verlassen still auf die Grenze — aus getippten 121 würden
 * gespeicherte 120, ohne dass jemand es merkt. Ohne Grenze kommt die 121 beim Server an und
 * wird mit „Höchstens 120 Minuten“ am Feld abgelehnt.
 */
export function EinstellungenFormular({ start }: { start: Einstellungen }) {
  /*
   * IDA-358: nach dem Speichern baut sich das Formular mit dem gespeicherten Stand neu auf. Der
   * gilt dann als „leer", und der Entwurf, der ihm gleicht, fällt weg; `verwerfen` setzte die
   * Felder dagegen auf den Stand vor dem Speichern zurück.
   */
  const [gespeichert, setGespeichert] = useState(start);
  const [runde, setRunde] = useState(0);
  return (
    <Formular key={runde} start={gespeichert}
      onGespeichert={(neu) => { setGespeichert(neu); setRunde((n) => n + 1); }} />
  );
}

function Formular({ start, onGespeichert }: { start: Einstellungen; onGespeichert: (neu: Einstellungen) => void }) {
  const { message } = App.useApp();
  const [frist, setFrist] = useState<number | null>(start.fristMinuten);
  const [besatzung, setBesatzung] = useState(start.besatzung);
  const [bereitschaft, setBereitschaft] = useState(start.bereitschaft);
  const [fehler, setFehler] = useState<string | null>(null);
  const [feldFehler, setFeldFehler] = useState<FeldFehler>({});
  const entmarkiere = (feld: string) => setFeldFehler((alt) => ohneFeld(alt, feld));
  const [laeuft, setLaeuft] = useState(false);
  const entwurf = useEntwurf({
    schluessel: `einsatzbuch:einstellungen:${fingerabdruck(start)}`,
    stand: { frist, besatzung, bereitschaft },
    wiederherstellen: (w) => { setFrist(w.frist); setBesatzung(w.besatzung); setBereitschaft(w.bereitschaft); },
  });

  function absenden(ereignis: FormEvent<HTMLFormElement>): void {
    ereignis.preventDefault();
    setFehler(null);
    setFeldFehler({});
    // Ein leeres Feld liefert `null`; das Schema hätte dafür nur einen englischen Typfehler.
    if (frist === null) {
      setFeldFehler({ fristMinuten: "Bitte eine Zahl von 1 bis 120 eintragen" });
      return;
    }
    setLaeuft(true);
    const eingabe = { fristMinuten: frist, besatzung, bereitschaft };
    void einstellungenSpeichernAction(eingabe)
      .then((ergebnis) => {
        if (ergebnis.ok) {
          void message.success("Gespeichert.");
          entwurf.verwerfen(); // der Entwurf zum alten Serverstand; der Neuaufbau hat einen neuen Schluessel
          onGespeichert({ ...start, ...eingabe });
          return;
        }
        setFehler(ergebnis.fehler);
        setFeldFehler(ergebnis.feldFehler ?? {});
      })
      .catch(() => setFehler("Speichern ist fehlgeschlagen. Bitte noch einmal versuchen."))
      .finally(() => setLaeuft(false));
  }

  return (
    <form onSubmit={absenden} style={{ display: "grid", gap: SPACE.lg }}>
      <EntwurfHinweis entwurf={entwurf} />
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}

      <Felder style={{ rowGap: SPACE.lg }}>
        <Feld id="einstellung-frist" label="Änderungsfrist nach dem Absenden" fehler={feldFehler.fristMinuten}>
          <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
            <InputNumber
              id="einstellung-frist"
              precision={0}
              value={frist}
              status={feldFehler.fristMinuten ? "error" : undefined}
          aria-invalid={feldFehler.fristMinuten ? true : undefined}
              aria-describedby={feldFehler.fristMinuten ? "einstellung-frist-fehler" : undefined}
              onChange={(wert) => { setFrist(typeof wert === "number" ? wert : null); entmarkiere("fristMinuten"); }}
            />
            <span>Minuten</span>
          </div>
          <div style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>1 bis 120 Minuten</div>
        </Feld>

        <Feld id="einstellung-bereitschaft" label="Name der Bereitschaft" fehler={feldFehler.bereitschaft}>
          <Input
            id="einstellung-bereitschaft"
            value={bereitschaft}
            status={feldFehler.bereitschaft ? "error" : undefined}
          aria-invalid={feldFehler.bereitschaft ? true : undefined}
            aria-describedby={feldFehler.bereitschaft ? "einstellung-bereitschaft-fehler" : undefined}
            onChange={(e) => { setBereitschaft(e.target.value); entmarkiere("bereitschaft"); }}
          />
        </Feld>

        <label style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <Switch checked={besatzung} onChange={setBesatzung} />
          Personal Fahrzeugen zuordnen
        </label>
      </Felder>

      <div>
        <Button type="primary" htmlType="submit" loading={laeuft}>
          Speichern
        </Button>
      </div>
    </form>
  );
}
