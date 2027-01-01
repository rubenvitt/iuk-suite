"use client";

/**
 * DRK-421 — DIE LEISTE UEBER DER TABELLE: Suche, „Alle/Offen", Zaehlort,
 * Sperrhinweis, Verwerfen, Trefferanzeige.
 *
 * IDA-237 — SUCHE UND „OFFEN" STEHEN HIER, NICHT IM SPALTENKOPF, und zwar auf
 * jeder Breite: die schmale Darstellung hat keine Spaltenkoepfe, und die Suche
 * ist der schnellste Weg zum Artikel vor dem Regal. Der Suchtext lebt in DIESER
 * Leiste und geht erst entprellt hinauf — ein Tastendruck darin weckte sonst
 * das Formular und mit ihm die Tabelle (dieselbe Lawine wie beim Kommentarfeld,
 * Kopf von `zaehlspeicher.ts`).
 *
 * ⚠️ HERAUSGELOEST AUS DEMSELBEN GRUND WIE DIE ABSCHLUSSLEISTE. Sie muss
 * wissen, ob schon etwas gezaehlt ist (der Zaehlort ist dann festgelegt) —
 * horchte das Formular darauf, renderte jeder Zaehlschritt alle Zeilen neu.
 * Hier kostet dasselbe Horchen ein Dutzend Knoten.
 *
 * ⚠️ DIE ORTSAUSWAHL STEHT BEWUSST NICHT IM SPALTENKOPF wie Kategorie und Fach
 * (DRK-333). Der Unterschied ist fachlich: jene beiden BLENDEN Zeilen aus, die
 * gezaehlten Werte bleiben und werden mitgebucht. Der Ort dagegen bestimmt,
 * WOGEGEN gerechnet wird — jede Erwartungszahl und jede Korrektur haengt daran.
 * Ein Filter, der die Bedeutung der Zahlen daneben aendert, gehoert ueber die
 * Tabelle, nicht in ihren Kopf.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "antd";
import { useEntprellt } from "@/core/tabelle";
import type { ZaehlOrt } from "../../../_lib/inventurOrt";
import { zaehlOrtWert } from "../../../_lib/inventurOrt";
import f from "../../../_ui/fachblatt/fachblatt.module.css";
import { Leiste, Taten } from "../../../_ui/fachblatt/Liste";
import { Pillen } from "../../../_ui/Pillen";
import p from "../../../_ui/pillen.module.css";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { Trefferanzeige } from "../../../_ui/Trefferanzeige";
import { useZaehlstand, type Zaehlspeicher } from "./zaehlspeicher";

export function Zaehlleiste({
  ortId,
  orte,
  speicher,
  laeuft,
  onOrtWechsel,
  gezeigt,
  gesamt,
  onSuche,
  onSucheEnter,
  nurOffen,
  onNurOffen,
  children,
}: {
  ortId: string | null;
  orte: readonly ZaehlOrt[];
  speicher: Zaehlspeicher;
  /** Absenden oder Ortswechsel laeuft — alles Bedienbare ist gesperrt. */
  laeuft: boolean;
  onOrtWechsel: (schluessel: string) => void;
  gezeigt: number;
  gesamt: number;
  /** Der ENTPRELLTE Suchbegriff — das Formular filtert danach. */
  onSuche: (begriff: string) => void;
  /** Enter im Suchfeld, mit dem Begriff, wie er GERADE dasteht (nicht entprellt). */
  onSucheEnter: (begriff: string) => void;
  nurOffen: boolean;
  onNurOffen: (nurOffen: boolean) => void;
  children?: ReactNode;
}) {
  const stand = useZaehlstand(speicher);
  const gezaehlt = Object.keys(stand).length;
  const [suche, setSuche] = useState("");
  const sucheNachlauf = useEntprellt(suche);
  // Hinauf geht nur der Nachlauf. `onSuche` ist ein `setState` des Formulars
  // und damit referenzstabil; ein gleicher Wert rendert dort nichts neu.
  useEffect(() => { onSuche(sucheNachlauf); }, [sucheNachlauf, onSuche]);

  const gesperrt = laeuft || gezaehlt > 0;
  return (
    <>
      {orte.length > 1 ? (
        <div className={`${f.wahlen} ${p.feld}`}>
          <Pillen
            name="Zählort" wert={zaehlOrtWert(ortId)} disabled={gesperrt} onWert={onOrtWechsel}
            werte={orte.map((o) => ({ wert: o.schluessel, text: o.label }))}
          />
        </div>
      ) : null}
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel oder Fach" breite={400} onEnter={onSucheEnter} />
        <Taten>
          <Pillen<"alle" | "offen">
            name="Zeilen" wert={nurOffen ? "offen" : "alle"} onWert={(wert) => onNurOffen(wert === "offen")}
            werte={[{ wert: "alle", text: "Alle" }, { wert: "offen", text: "Offen" }]}
          />
          {children}
          {gezaehlt > 0 ? (
            <Button disabled={laeuft} data-rolle="zaehlung-verwerfen" onClick={() => speicher.leeren()}>Zählung verwerfen</Button>
          ) : null}
        </Taten>
      </Leiste>
      <Trefferanzeige gezeigt={gezeigt} gesamt={gesamt} />
    </>
  );
}
