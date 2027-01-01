"use client";

import { useState } from "react";
import { Button } from "antd";
import { blatt, datierterDateiname } from "@/core/export";
import { xlsxHerunterladen } from "@/core/export/client";
import {
  herkunftText,
  mengeText,
  VERBRAUCH_BLATTNAME,
  VERBRAUCH_DATEINAME,
  VERBRAUCH_FEHLERTEXT,
  VERBRAUCH_SPALTEN,
  type VerbrauchAnzeige,
} from "../../../_lib/verbrauchExport";
import { trifft } from "../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { Filter, FilterPillen, Zeitraum, zeitraumAktiv } from "../../../_ui/Filter";
import type { Pille } from "../../../_ui/Pillen";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useUrlFilter } from "../../../_ui/useUrlFilter";

/**
 * IDA-479 — DIE VERBRAUCHSLISTE. Client-Insel, weil Datumswahl, Spaltenrender und Excel es sind;
 * die Seite darüber reicht nur serialisierbare Zeilen herein (Falle 9).
 *
 * Ort und Zeitraum gehen über die URL: ein anderer Zeitraum braucht andere Summen vom Server.
 */
export function VerbrauchFlaeche({
  ort, von, bis, orte, zeilen, hinweise, leertext,
}: {
  ort: string;
  von: string;
  bis: string;
  orte: Pille[];
  zeilen: VerbrauchAnzeige[];
  hinweise: string[];
  leertext: string;
}) {
  const setzen = useUrlFilter();
  const [suche, setSuche] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const schreibe = (teil: Partial<{ ort: string; von: string; bis: string }>) =>
    setzen({ ort, von, bis, ...teil });

  function excelLaden(): void {
    setFehler(null);
    const basis = [VERBRAUCH_DATEINAME, von, bis].filter(Boolean).join("-");
    void xlsxHerunterladen(datierterDateiname(basis, new Date()), [
      blatt(VERBRAUCH_BLATTNAME, VERBRAUCH_SPALTEN, zeilen),
    ]).catch(() => setFehler(VERBRAUCH_FEHLERTEXT));
  }

  const sichtbar = zeilen.filter((z) => trifft(`${z.artikelName} ${z.ortLabel}`, suche));
  const gruppen = [...new Set(sichtbar.map((z) => z.ortLabel))];
  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel oder Ort" breite={400} />
        <Taten>
          <Filter
            aktiv={[
              ...(ort ? [{ text: orte.find((o) => o.wert === ort)?.text ?? ort, weg: () => schreibe({ ort: "" }) }] : []),
              ...zeitraumAktiv(von, bis, schreibe),
            ]}
          >
            <FilterPillen titel="Ort" alle="Alle" wert={ort} werte={orte} onWert={(wert) => schreibe({ ort: wert })} />
            <Zeitraum von={von} bis={bis} onWert={schreibe} />
          </Filter>
          <Button onClick={excelLaden} disabled={zeilen.length === 0}>Excel</Button>
        </Taten>
      </Leiste>
      {[...hinweise, ...(fehler ? [fehler] : [])].map((hinweis) => <p key={hinweis} data-rolle="filterhinweis">{hinweis}</p>)}
      {sichtbar.length === 0 ? <Nichts>{suche ? "Kein Treffer" : leertext}</Nichts> : gruppen.map((name) => (
        <Gruppe key={name} titel={name.replaceAll(" · ", ", ")}>
          {sichtbar.filter((z) => z.ortLabel === name).sort((a, b) => b.menge - a.menge).map((z) => (
            <Zeile key={z.id} id={z.id} name={z.artikelName} neben={herkunftText(z.art)} wert={mengeText(z)} />
          ))}
        </Gruppe>
      ))}
    </>
  );
}
