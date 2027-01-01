"use client";

/**
 * KATEGORIE UND FACH FILTERN — AUF DEM TELEFON (DRK-421).
 *
 * ⚠️ WARUM ES DIESE LEISTE WIEDER GIBT, OBWOHL DRK-333 SIE ABGESCHAFFT HAT.
 * Damals wanderten die beiden Filter aus einer Leiste ueber der Tabelle in die
 * Spaltenkoepfe — richtig, denn ein Praedikat ueber einer Zeile gehoert in den
 * Kopf der Spalte, die es betrifft. Die schmale Darstellung hat aber keine
 * Spaltenkoepfe, und damit hatte sie seit DRK-333 gar keinen Filter mehr: eine
 * Zaehlung mit sechshundert Artikeln laesst sich auf 390px nicht durchscrollen.
 * Die Leiste ist deshalb KEINE Rueckkehr — sie steht nur dort, wo es die
 * Spaltenkoepfe nicht gibt (`schmalkarten.module.css` blendet sie ab 768px aus).
 *
 * ⚠️ UND SIE SCHREIBT IN DENSELBEN ZUSTAND WIE DIE SPALTENKOEPFE, nicht in
 * einen zweiten daneben. Das ist der ganze Punkt: der Ausgeblendet-Hinweis, die
 * Trefferanzeige und der UMFANG DER BUCHUNG im append-only Verlauf haengen an
 * genau einer Filterquelle. Zwei Quellen hiessen, dass der Verlauf einen Umfang
 * traegt, der so nie auf dem Schirm stand — und dass ein Wechsel der
 * Fenstergroesse still etwas anderes bucht.
 *
 * ⚠️ DESHALB SIND DIE SPALTEN SEIT DIESEM TICKET GESTEUERT (`filteredValue`).
 * Ungesteuert fuehrt antd den Stand allein; von aussen hineinzuschreiben ginge
 * gar nicht, und die beiden Darstellungen zeigten verschiedene Mengen. Der
 * Nebengewinn: `angezeigteAnzahl` kann die gezeigte Zeilenzahl jetzt ausrechnen
 * und muss nicht mehr `-1` melden (Falle 14, `aria-rowcount`).
 */

import { useState } from "react";
import { Button } from "antd";
import type { FilterZustand } from "@/core/tabelle";
import { NurSchmal } from "@/core/tabelle";
import type { KategorieOption } from "../../../_lib/kategorie";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import { Gruppe, Zeile } from "../../../_ui/fachblatt/Liste";

export function Schmalfilter({ kategorien, faecher, zustand, onZustand }: {
  kategorien: readonly KategorieOption[];
  /** Die vorhandenen Fachbezeichnungen, wie sie auch im Spaltenkopf stehen. */
  faecher: readonly string[];
  zustand: FilterZustand;
  onZustand: (zustand: FilterZustand) => void;
}) {
  const [offen, setOffen] = useState(false);
  function setze(spalte: "kategorie" | "fach", werte: string[]): void {
    // ⚠️ LEER HEISST `null`, NICHT `[]`. antd behandelt beides gleich, aber
    // `angezeigteAnzahl` liest `filteredValue` woertlich — ein leeres Feld
    // waere ein gesetzter Filter ohne Werte, und die Trefferanzeige spraeche
    // von einer Auswahl, die niemand getroffen hat.
    onZustand({ ...zustand, [spalte]: werte.length > 0 ? werte : null });
  }

  const gewaehlt = (spalte: "kategorie" | "fach") => (zustand[spalte] ?? []).map(String);
  const gruppe = (titel: string, spalte: "kategorie" | "fach", werte: { wert: string; text: string }[]) => {
    const an = gewaehlt(spalte);
    return werte.length === 0 ? null : (
      <Gruppe titel={titel}>
        {werte.map((w) => (
          <Zeile
            key={w.wert} id={w.wert} name={w.text} an={an.includes(w.wert)}
            onAn={() => setze(spalte, an.includes(w.wert) ? an.filter((x) => x !== w.wert) : [...an, w.wert])}
          />
        ))}
      </Gruppe>
    );
  };
  const anzahl = gewaehlt("kategorie").length + gewaehlt("fach").length;
  return (
    <NurSchmal data-rolle="schmalfilter">
      <Button onClick={() => setOffen(true)}>{anzahl > 0 ? `Filter ${anzahl}` : "Filter"}</Button>
      {offen ? (
        <Blatt titel="Was wird gezählt?" onZu={() => setOffen(false)}>
          <div>
            {gruppe("Kategorie", "kategorie", kategorien.map((o) => ({ wert: o.schluessel, text: o.label })))}
            {gruppe("Fach", "fach", faecher.map((f) => ({ wert: f, text: f })))}
          </div>
        </Blatt>
      ) : null}
    </NurSchmal>
  );
}
