"use client";

import { Alert, type TableColumnsType } from "antd";
import { Kennzahl, Kennzahlen } from "@/core/kennzahl/Kennzahl";
import { Statuschip } from "@/core/status/Statuschip";
import { Datentabelle } from "@/core/tabelle";
import type { WahlArt } from "../../_lib/wahl/art";
import s from "../abstimmen.module.css";

export type ErgebnisZeileAnzeige = {
  kandidatId: string;
  name: string;
  zusatz: string | null;
  ja: number;
  nein: number;
  enthaltung: number;
  stimmen: number;
  gewaehlt: boolean;
};

export type ErgebnisAnzeige = {
  art: WahlArt;
  abgegeben: number;
  ungueltig: number;
  enthaltungen: number;
  gleichstand: boolean;
  zeilen: ErgebnisZeileAnzeige[];
};

const NAME = {
  key: "name",
  title: "Name",
  render: (_: unknown, z: ErgebnisZeileAnzeige) => (
    <span>
      <span className={z.gewaehlt ? s.gewaehlt : undefined}>{z.name}</span>
      {z.zusatz ? <span className={s.neben}> · {z.zusatz}</span> : null}
    </span>
  ),
};
const ERGEBNIS = {
  key: "ergebnis",
  title: "Ergebnis",
  render: (_: unknown, z: ErgebnisZeileAnzeige) =>
    z.gewaehlt ? <Statuschip ton="ok">gewählt</Statuschip> : <Statuschip ton="neutral">nicht gewählt</Statuschip>,
};
const zahl = (feld: "ja" | "nein" | "enthaltung" | "stimmen", title: string) => ({
  key: feld,
  title,
  dataIndex: feld,
  align: "right" as const,
  render: (n: number) => <span className={s.mono}>{n}</span>,
});

const SPALTEN: Record<WahlArt, TableColumnsType<ErgebnisZeileAnzeige>> = {
  einzeln: [NAME, zahl("ja", "Ja"), zahl("nein", "Nein"), zahl("enthaltung", "Enthaltung"), ERGEBNIS],
  auswahl: [NAME, zahl("stimmen", "Stimmen"), ERGEBNIS],
};

/**
 * Kurzfassung des Ergebnisses für die Verwaltung (Zustand „Ausgezählt“). Aufgabe 6 ersetzt sie durch die
 * gemeinsame Ergebniskarte mit Beamer und Bild.
 */
export function ErgebnisKurz({ ergebnis }: { ergebnis: ErgebnisAnzeige }) {
  const gueltig = ergebnis.abgegeben - ergebnis.ungueltig;
  return (
    <div className={s.spalte} style={{ gap: 16 }}>
      <Kennzahlen aria-label="Stimmen">
        <Kennzahl wert={ergebnis.abgegeben} label="abgegeben" />
        <Kennzahl wert={gueltig} label="gültig" />
        <Kennzahl wert={ergebnis.ungueltig} label="ungültig" />
        <Kennzahl wert={ergebnis.enthaltungen} label={ergebnis.enthaltungen === 1 ? "Enthaltung" : "Enthaltungen"} />
      </Kennzahlen>
      {ergebnis.gleichstand ? (
        <Alert type="warning" showIcon title="Gleichstand — Stichwahl nötig"
          description="An der Grenze haben mehrere gleich viele Stimmen. Über diese Plätze entscheidet eine Stichwahl." />
      ) : null}
      {ergebnis.abgegeben > 0 && ergebnis.abgegeben < 3 ? (
        <Alert type="info" showIcon title="Bei so wenigen Stimmen lässt sich erkennen, wie Einzelne gewählt haben." />
      ) : null}
      <Datentabelle<ErgebnisZeileAnzeige>
        aria-label="Ergebnis je Person"
        rowKey="kandidatId"
        columns={SPALTEN[ergebnis.art]}
        dataSource={ergebnis.zeilen}
      />
    </div>
  );
}
