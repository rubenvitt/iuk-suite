"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import { JOURNAL_SUCHE_MAX } from "../../../_lib/grenzen";
import { vorgangLabel, type Vorgangsart } from "../../../_lib/vorgang";
import { SCHRIFT } from "../../../_lib/schrift";
import { Filter, FilterPillen, SuchWahl, Zeitraum, tagText, type AktiverFilter } from "../../../_ui/Filter";
import { Leiste, Taten } from "../../../_ui/fachblatt/Liste";
import type { Pille } from "../../../_ui/Pillen";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useUrlFilter } from "../../../_ui/useUrlFilter";
import s from "../../../_ui/verwaltung.module.css";
import {
  VORGANG_ARTEN,
  mitGetipptem,
  normalisiereJournalTag,
  type JournalFilterWerte,
} from "./journalFilterLogik";



type JournalFilterProps = JournalFilterWerte & {
  /** IDA-239 — was die Wahlen „Ort" und „Artikel" anbieten. */
  orte: Pille[];
  artikelOptionen: Pille[];
  hinweise: string[];
};

/**
 * URL-getriebener Regime-B-Filter. Der Server liefert ausschliesslich skalare,
 * validierte Werte; die Insel prueft die Datumsgrenzen trotzdem noch einmal,
 * bevor sie an dayjs und die DatePicker gehen.
 */
export function JournalFilter({
  q,
  typ,
  von,
  bis,
  ort,
  artikel,
  orte,
  artikelOptionen,
  hinweise,
}: JournalFilterProps) {
  const setzeUrl = useUrlFilter();
  const setzeUrlRef = useRef(setzeUrl);
  const [suche, setSuche] = useState(q);
  const committedQ = useRef(q);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sichererTyp = (VORGANG_ARTEN as readonly string[]).includes(typ) ? typ : "";
  const sicherVon = normalisiereJournalTag(von);
  const sicherBis = normalisiereJournalTag(bis);
  // Nur eine angebotene Kennung steht in der Wahl — sonst zeigte sie die rohe Id.
  const sichererOrt = orte.some((option) => option.wert === ort) ? ort : "";
  const sichererArtikel = artikelOptionen.some((option) => option.wert === artikel)
    ? artikel
    : "";

  useEffect(() => {
    setzeUrlRef.current = setzeUrl;
  }, [setzeUrl]);

  /**
   * Der committedQ-Tanz unterscheidet eine externe URL-Aenderung von der
   * eigenen Schreibung. Nur eine externe Aenderung zieht das Eingabefeld nach.
   */
  useEffect(() => {
    if (q !== committedQ.current) {
      if (debounce.current !== null) clearTimeout(debounce.current);
      debounce.current = null;
      committedQ.current = q;
      setSuche(q);
    }
  }, [q]);

  useEffect(() => {
    const term = suche.trim();
    if (term === committedQ.current) return;

    const timer = setTimeout(() => {
      debounce.current = null;
      committedQ.current = term;
      setzeUrlRef.current({
        q: term,
        typ: sichererTyp,
        von: sicherVon,
        bis: sicherBis,
      });
    }, 300);
    debounce.current = timer;

    return () => {
      clearTimeout(timer);
      if (debounce.current === timer) debounce.current = null;
    };
  }, [suche, sichererTyp, sicherVon, sicherBis]);

  const setParam = (teil: Partial<JournalFilterWerte>) => {
    if (debounce.current !== null) clearTimeout(debounce.current);
    debounce.current = null;
    committedQ.current = suche.trim();
    setzeUrl(mitGetipptem(
      {
        q,
        typ: sichererTyp,
        von: sicherVon,
        bis: sicherBis,
        ort: sichererOrt,
        artikel: sichererArtikel,
      },
      suche,
      teil,
    ));
  };

  const zuruecksetzen = () => {
    if (debounce.current !== null) clearTimeout(debounce.current);
    debounce.current = null;
    committedQ.current = "";
    setSuche("");
    setzeUrl({});
  };

  const aktiv: AktiverFilter[] = [
    ...(sichererTyp ? [{ text: vorgangLabel(sichererTyp as Vorgangsart), weg: () => setParam({ typ: "" }) }] : []),
    ...(sichererOrt ? [{ text: orte.find((o) => o.wert === sichererOrt)!.text, weg: () => setParam({ ort: "" }) }] : []),
    ...(sichererArtikel ? [{ text: artikelOptionen.find((o) => o.wert === sichererArtikel)!.text, weg: () => setParam({ artikel: "" }) }] : []),
    ...(sicherVon ? [{ text: `ab ${tagText(sicherVon)}`, weg: () => setParam({ von: "" }) }] : []),
    ...(sicherBis ? [{ text: `bis ${tagText(sicherBis)}`, weg: () => setParam({ bis: "" }) }] : []),
  ];

  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={(wert) => setSuche(wert.slice(0, JOURNAL_SUCHE_MAX))} platzhalter="Artikel oder Kommentar" breite={400} />
        <Taten>
          <Filter aktiv={aktiv}>
            <FilterPillen
              titel="Vorgang" alle="Alle" wert={sichererTyp} onWert={(typNeu) => setParam({ typ: typNeu })}
              werte={VORGANG_ARTEN.map((wert) => ({ wert, text: vorgangLabel(wert) }))}
            />
            <FilterPillen titel="Ort" alle="Alle" wert={sichererOrt} werte={orte} onWert={(ortNeu) => setParam({ ort: ortNeu })} />
            <Zeitraum von={sicherVon} bis={sicherBis} onWert={(teil) => setParam(teil)} />
            <SuchWahl titel="Artikel" wert={sichererArtikel} werte={artikelOptionen} onWert={(artikelNeu) => setParam({ artikel: artikelNeu })} />
          </Filter>
          {[sichererTyp, sichererOrt, sichererArtikel, sicherVon, sicherBis].filter(Boolean).length > 1 ? <Button onClick={zuruecksetzen}>Zurücksetzen</Button> : null}
        </Taten>
      </Leiste>
      {hinweise.map((hinweis, index) => (
        <p key={`${index}:${hinweis}`} className={s.infobox} style={SCHRIFT.neben}>{hinweis}</p>
      ))}
    </>
  );
}
