"use client";

import Link from "next/link";
import type { TableColumnsType } from "antd";
import { Statuschip } from "@/core/status/Statuschip";
import { Kartentabelle, nachText } from "@/core/tabelle";
import { STATUS_TITEL, STATUS_TON } from "../../_lib/wahl/oberflaeche";
import type { Status } from "../../_lib/wahl/zustand";

/** Eine Zeile der Wahlliste, fertig formatiert auf dem Server (Zeiten über `core/zeit`). */
export type WahlListenZeile = { id: string; titel: string; status: Status; frist: string; erstellt: string };

const SPALTEN: TableColumnsType<WahlListenZeile> = [
  {
    key: "titel",
    title: "Titel",
    dataIndex: "titel",
    sorter: nachText((z: WahlListenZeile) => z.titel),
    render: (_: unknown, z) => <Link href={`/wahlen/${z.id}`}>{z.titel}</Link>,
  },
  {
    key: "status",
    title: "Zustand",
    dataIndex: "status",
    render: (st: Status) => <Statuschip ton={STATUS_TON[st]}>{STATUS_TITEL[st]}</Statuschip>,
  },
  { key: "frist", title: "Endet", dataIndex: "frist" },
  { key: "erstellt", title: "Angelegt", dataIndex: "erstellt" },
];

/** Die eigenen Wahlen (Modul-Admins: alle), neueste zuerst. Client-Insel wegen `render` (Falle 9). */
export function WahlListe({ zeilen }: { zeilen: WahlListenZeile[] }) {
  return (
    <Kartentabelle<WahlListenZeile>
      zeileOeffnet
      rowKey="id"
      aria-label="Wahlen"
      dataSource={zeilen}
      columns={SPALTEN}
      leer={{ nichts: "Noch keine Wahl angelegt." }}
    />
  );
}
