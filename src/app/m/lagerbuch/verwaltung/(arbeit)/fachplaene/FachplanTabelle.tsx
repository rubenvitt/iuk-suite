"use client";

import Link from "next/link";
import type { TableProps } from "antd";
import { Kartentabelle, nachText, nachZahl } from "@/core/tabelle";
import { SCHRIFT } from "../../../_lib/schrift";

export type FachplanAnzeigeZeile = {
  id: string;
  name: string;
  detailHref: string;
  faecher: number;
  einheiten: number;
  einheitenText: string;
};

const SPALTEN: TableProps<FachplanAnzeigeZeile>["columns"] = [
  {
    title: "Fachplan",
    dataIndex: "name",
    sorter: nachText<FachplanAnzeigeZeile>((z) => z.name),
    render: (name: string, z) => <Link href={z.detailHref} style={{ fontWeight: 600 }}>{name}</Link>,
  },
  {
    title: "Fächer",
    dataIndex: "faecher",
    sorter: nachZahl<FachplanAnzeigeZeile>((z) => z.faecher),
    render: (zahl: number) => <span style={SCHRIFT.neben}>{zahl === 1 ? "1 Fach" : `${zahl} Fächer`}</span>,
  },
  {
    title: "Einheiten",
    dataIndex: "einheitenText",
    sorter: nachZahl<FachplanAnzeigeZeile>((z) => z.einheiten),
    render: (text: string) => <span style={SCHRIFT.neben}>{text}</span>,
  },
];

export function FachplanTabelle({ zeilen }: { zeilen: FachplanAnzeigeZeile[] }) {
  return (
    <Kartentabelle<FachplanAnzeigeZeile>
      zeileOeffnet
      rowKey="id"
      aria-label="Fachpläne"
      dataSource={zeilen}
      leer={{
        nichts: "Noch keine Fachpläne",
        figur: "lagerbuch",
        gefiltert: "Kein Fachplan passt zum Filter.",
      }}
      columns={SPALTEN}
    />
  );
}
