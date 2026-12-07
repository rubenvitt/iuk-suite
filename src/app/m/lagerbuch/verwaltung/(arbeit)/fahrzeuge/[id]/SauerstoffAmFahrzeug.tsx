"use client";

/**
 * DER REITER „Sauerstoff" AM FAHRZEUGBLATT — die Flaschen dieser Einheit mit
 * Druck, Füllstand und Wechselhinweis. Dieselbe Zeile wie die Gesamtliste
 * (`sauerstoff/SauerstoffListe.tsx`, `FuellstandZelle`), ohne Standortspalte:
 * der Standort ist das Blatt selbst.
 *
 * ⚠️ NUR SERIELLE PROPS (Falle 6/9): die Spalten mit `render` leben hier im
 * Client, der Zeitpunkt kommt als fertiger Text aus der Server Component.
 */

import Link from "next/link";
import { Flex } from "antd";
import type { TableProps } from "antd";
import { Kartentabelle, nachText, nachZahl } from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import type { LagerortOption as Lagerort } from "../../../../_lib/lesepfade/bz";
import { SCHRIFT } from "../../../../_lib/schrift";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { Chip } from "../../../../_ui/Chip";
import { NeuFlasche } from "../../sauerstoff/NeuFlasche";
import {
  FuellstandZelle,
  VerfallZelle,
  type SauerstoffAnzeigeZeile,
} from "../../sauerstoff/SauerstoffListe";

const SPALTEN: NonNullable<TableProps<SauerstoffAnzeigeZeile>["columns"]> = [
  {
    title: "Flasche",
    dataIndex: "name",
    sorter: nachText<SauerstoffAnzeigeZeile>((zeile) => zeile.name),
    render: (wert: string, zeile) => (
      <>
        <Link
          href={verwaltungDetailPfad("sauerstoff", zeile.id)}
          style={{ fontWeight: 600 }}
        >
          {wert}
        </Link>
        <div style={SCHRIFT.neben}>
          {[
            zeile.groesseLiter === null ? null : `${zeile.groesseLiter} l`,
            `Nenndruck ${zeile.nennfuelldruckBar} bar`,
          ].filter(Boolean).join(" · ")}
        </div>
        {zeile.aktiv ? null : <Chip ton="grau">inaktiv</Chip>}
      </>
    ),
  },
  {
    title: "Druck",
    dataIndex: "letzterDruck",
    align: "right",
    sorter: nachZahl<SauerstoffAnzeigeZeile>((zeile) => zeile.letzterDruck),
    render: (wert: number | null) => (
      <span style={SCHRIFT.mono}>{wert === null ? "–" : `${wert} bar`}</span>
    ),
  },
  {
    title: "Füllstand",
    dataIndex: "status",
    sorter: nachZahl<SauerstoffAnzeigeZeile>((zeile) => zeile.status?.prozent),
    render: (_: unknown, zeile) => <FuellstandZelle status={zeile.status} />,
  },
  {
    // IDA-448: abgelaufen rot, kurz vorher gelb — dieselbe Zelle wie in der Gesamtliste.
    title: "Verfall",
    dataIndex: "verfallStatus",
    sorter: nachText<SauerstoffAnzeigeZeile>((zeile) => zeile.verfall ?? ""),
    render: (_: unknown, zeile) => <VerfallZelle zeile={zeile} />,
  },
  {
    title: "Gemessen",
    dataIndex: "letzteMessungText",
    render: (wert: string | null, zeile) => wert === null ? (
      <span style={SCHRIFT.neben}>—</span>
    ) : (
      <Flex vertical gap={SPACE.xs} align="flex-start">
        <span>{wert}</span>
        {zeile.herkunft ? (
          <Chip ton="grau">{zeile.herkunft === "check" ? "aus Check" : "manuell"}</Chip>
        ) : null}
      </Flex>
    ),
  },
];

export function SauerstoffAmFahrzeug({
  fahrzeugId,
  zeilen,
  lagerorte,
}: {
  fahrzeugId: string;
  zeilen: SauerstoffAnzeigeZeile[];
  lagerorte: Lagerort[];
}) {
  return (
    <>
      <Flex gap={SPACE.md} wrap align="center" justify="flex-end" style={{ marginBlockEnd: SPACE.md }}>
        <NeuFlasche lagerorte={lagerorte} vorgabeLagerortId={fahrzeugId} ausloeser="neutral" />
      </Flex>
      <Kartentabelle<SauerstoffAnzeigeZeile>
        rowKey="id"
        aria-label="Sauerstoffflaschen der Einheit"
        dataSource={zeilen}
        leer={{
          nichts: "Keine Sauerstoffflasche an dieser Einheit",
          figur: "lagerbuch",
        }}
        // Füllstand und Wechselhinweis unter dem Namen, über die volle Kartenbreite —
        // in der Merkmalsspalte wurde „Wechsel fällig – ab 50 bar" bei 320px abgeschnitten.
        karte={{ unterTitel: ["status", "verfallStatus"] }}
        columns={SPALTEN}
      />
    </>
  );
}
