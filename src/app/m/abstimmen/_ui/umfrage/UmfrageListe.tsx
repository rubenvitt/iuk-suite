"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, type TableColumnsType } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Statuschip } from "@/core/status/Statuschip";
import { Kartentabelle, nachText } from "@/core/tabelle";
import { umfrageAnlegen } from "../../_actions/umfrage";
import { antwortenText, NEUE_UMFRAGE_TITEL, UMFRAGE_STATUS_TITEL, UMFRAGE_STATUS_TON } from "../../_lib/umfrage/oberflaeche";
import type { UmfrageStatus } from "../../_lib/umfrage/zustand";

/** Eine Zeile der Umfrageliste, fertig formatiert auf dem Server (Zeiten über `core/zeit`). */
export type UmfrageListenZeile = { id: string; titel: string; status: UmfrageStatus; antworten: number; frist: string; erstellt: string };

const SPALTEN: TableColumnsType<UmfrageListenZeile> = [
  {
    key: "titel",
    title: "Titel",
    dataIndex: "titel",
    sorter: nachText((z: UmfrageListenZeile) => z.titel),
    render: (_: unknown, z) => <Link href={`/umfragen/${z.id}`}>{z.titel}</Link>,
  },
  {
    key: "status",
    title: "Zustand",
    dataIndex: "status",
    render: (st: UmfrageStatus) => <Statuschip ton={UMFRAGE_STATUS_TON[st]}>{UMFRAGE_STATUS_TITEL[st]}</Statuschip>,
  },
  {
    key: "antworten",
    title: "Antworten",
    dataIndex: "antworten",
    align: "right",
    // Die Zahl ist der Weg zur Auswertung; ohne Antworten gibt es nichts zu sehen, dort bleibt sie Text.
    render: (n: number, z) => n === 0 ? n : (
      <Link href={`/umfragen/${z.id}/auswertung`} data-rolle="auswertung-link" aria-label={`Auswertung: ${antwortenText(n)}`}>{n}</Link>
    ),
  },
  { key: "frist", title: "Endet", dataIndex: "frist" },
  { key: "erstellt", title: "Angelegt", dataIndex: "erstellt" },
];

/** Die eigenen Umfragen (Modul-Admins: alle), neueste zuerst. Client-Insel wegen `render` (Falle 9). */
export function UmfrageListe({ zeilen }: { zeilen: UmfrageListenZeile[] }) {
  return (
    <Kartentabelle<UmfrageListenZeile>
      zeileOeffnet
      rowKey="id"
      aria-label="Umfragen"
      dataSource={zeilen}
      columns={SPALTEN}
      leer={{ nichts: "Noch keine Umfrage angelegt." }}
    />
  );
}

/**
 * „Umfrage anlegen“: legt sofort einen Entwurf an und öffnet den Baukasten — der Titel steht dort im Fokus.
 * Ein Dialog vorher fragte nur nach dem Titel, den man im Baukasten ohnehin sieht und ändert.
 */
export function NeueUmfrageKnopf({ primaer = true }: { primaer?: boolean }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [laeuft, setLaeuft] = useState(false);
  return (
    <Button type={primaer ? "primary" : "link"} data-rolle="umfrage-anlegen" loading={laeuft}
      icon={primaer ? <Icons8Ikone name="plus" groesse={16} /> : undefined}
      onClick={async () => {
        setLaeuft(true);
        const r = await umfrageAnlegen({ titel: NEUE_UMFRAGE_TITEL }).catch(() => null);
        if (!r?.ok) {
          setLaeuft(false);
          void message.warning(r?.fehler ?? "Das ging nicht. Bitte lade die Seite neu.");
          return;
        }
        router.push(`/umfragen/${r.daten.id}`);
      }}>
      Umfrage anlegen
    </Button>
  );
}
