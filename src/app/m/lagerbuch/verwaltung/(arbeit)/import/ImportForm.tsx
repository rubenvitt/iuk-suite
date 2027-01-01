"use client";

import { useMemo, useRef, useState } from "react";
import { Alert, Button, Flex, Form } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { importArtikelCsv } from "../../../_actions/csv";
import { parseArtikelCsv, type CsvZeile } from "../../../_lib/csv";
import { SCHRIFT } from "../../../_lib/schrift";
import f from "../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Stueckweise, Zeile } from "../../../_ui/fachblatt/Liste";

export type CsvVorschauZeile = CsvZeile & { zeile: number };

type ImportErgebnis = {
  angelegt: number;
  fehler: string[];
};

/** Kopfzeile und ein Beispiel, damit niemand die Spalten nachlesen muss. */
const VORLAGE = `data:text/csv;charset=utf-8,${encodeURIComponent(
  "\uFEFFName;Einheit;Fach;Mindestbestand;Startbestand;Kategorie\r\nMullbinde 6 cm;Stk.;Verbandmaterial;20;40;Verbandmaterial\r\n",
)}`;

const IMPORT_LAUFZEITFEHLER =
  "Der CSV-Import konnte nicht abgeschlossen werden. Bitte erneut versuchen.";
const DATEI_LESEFEHLER =
  "Die CSV-Datei konnte nicht gelesen werden. Bitte erneut versuchen.";

/**
 * Die Vorschau verwendet bewusst denselben browser-sicheren Parser wie die
 * Server Action. Die Metadaten-Variante ergänzt nur die physische Zeilennummer,
 * damit auch zwei fachlich identische Zeilen verschiedene Tabellenidentitäten
 * behalten.
 */
export function vorschauAus(
  text: string,
): { rows: CsvVorschauZeile[]; fehler: string[] } {
  const { rows, errors } = parseArtikelCsv(text, { mitMetadaten: true });
  return {
    rows: rows.map(({ row, zeile }) => ({ ...row, zeile })),
    fehler: errors,
  };
}

/** Was die Datei anlegen würde. */
export function VorschauTabelle({ rows }: { rows: CsvVorschauZeile[] }) {
  return (
    <Gruppe titel={rows.length === 1 ? "1 Artikel" : `${rows.length} Artikel`}>
      <Stueckweise zeilen={rows}>
        {(z) => (
          <Zeile
            key={z.zeile} id={String(z.zeile)} name={z.name} neben={[z.kategorie, z.fach].filter(Boolean).join(", ")}
            wert={`${z.startbestand} ${z.einheit}`} klein={`mindestens ${z.mindestbestand}`}
          />
        )}
      </Stueckweise>
    </Gruppe>
  );
}

export function Fehlerbericht({ fehler }: { fehler: string[] }) {
  if (fehler.length === 0) return null;

  const titel = fehler.length === 1
    ? "1 Zeile wird übersprungen"
    : `${fehler.length} Zeilen werden übersprungen`;

  return (
    <Alert
      type="warning"
      showIcon={false}
      title={titel}
      description={
        // 18 liegt nicht auf der SPACE-Skala (4/8/12/16/24/32) -- der
        // Standard-Listeneinzug fuer eine <ul> aus Fehlerzeilen, kein
        // Skalenwert ohne sichtbaren Sprung.
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {fehler.map((eintrag, index) => (
            <li key={`${index}-${eintrag}`} style={SCHRIFT.mono}>{eintrag}</li>
          ))}
        </ul>
      }
    />
  );
}

export function ImportForm() {
  const [text, setText] = useState("");
  const [ergebnis, setErgebnis] = useState<ImportErgebnis | null>(null);
  const [warnung, setWarnung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const dateifeld = useRef<HTMLInputElement>(null);
  const leseGeneration = useRef(0);
  const importLaeuft = useRef(false);
  const vorschau = useMemo(() => vorschauAus(text), [text]);

  const dateiLesen = async (datei: File | undefined) => {
    const generation = ++leseGeneration.current;
    setErgebnis(null);
    setWarnung(null);
    setText("");
    if (!datei) return;

    try {
      const inhalt = await datei.text();
      if (leseGeneration.current === generation) setText(inhalt);
    } catch {
      if (leseGeneration.current === generation) {
        if (dateifeld.current) dateifeld.current.value = "";
        setWarnung(DATEI_LESEFEHLER);
      }
    }
  };

  const actionFehler = ergebnis?.fehler.filter(
    (eintrag) => !vorschau.fehler.includes(eintrag),
  ) ?? [];

  const importieren = async () => {
    if (importLaeuft.current || ergebnis !== null || vorschau.rows.length === 0) return;
    importLaeuft.current = true;
    setLaeuft(true);
    setErgebnis(null);
    setWarnung(null);

    try {
      const antwort = await importArtikelCsv(text);
      if (!antwort.ok) {
        setWarnung(antwort.fehler);
        return;
      }

      setErgebnis(antwort.wert);
      if (antwort.wert.fehler.length === 0) {
        setText("");
        if (dateifeld.current) dateifeld.current.value = "";
      }
    } catch {
      setWarnung(IMPORT_LAUFZEITFEHLER);
    } finally {
      importLaeuft.current = false;
      setLaeuft(false);
    }
  };

  return (
    <Form layout="vertical" onFinish={importieren}>
      <Flex vertical gap={SPACE.md}>
        <div className={f.taten}>
          <Button disabled={laeuft} onClick={() => dateifeld.current?.click()}>CSV-Datei wählen</Button>
          <Button href={VORLAGE} download="Artikel.csv">Vorlage laden</Button>
          <input
            ref={dateifeld} type="file" accept=".csv,text/csv" aria-label="CSV-Datei" style={{ display: "none" }} disabled={laeuft}
            onChange={(ereignis) => { void dateiLesen(ereignis.currentTarget.files?.[0]); }}
          />
        </div>
        {vorschau.rows.length > 0 ? <VorschauTabelle rows={vorschau.rows} /> : null}
        <Fehlerbericht fehler={vorschau.fehler} />

        {vorschau.rows.length > 0 ? (
          <Button
            type="primary"
            htmlType="submit"
            data-rolle="import"
            style={{ justifySelf: "start", alignSelf: "flex-start" }}
            loading={laeuft}
            disabled={laeuft || ergebnis !== null || vorschau.rows.length === 0}
          >
            Importieren
          </Button>
        ) : null}

        {ergebnis ? (
          <Alert
            type="success"
            showIcon={false}
            title={`${ergebnis.angelegt} Artikel angelegt.`}
          />
        ) : null}
        {ergebnis ? <Fehlerbericht fehler={actionFehler} /> : null}
        {warnung ? <Alert type="warning" showIcon={false} title={warnung} /> : null}
      </Flex>
    </Form>
  );
}
