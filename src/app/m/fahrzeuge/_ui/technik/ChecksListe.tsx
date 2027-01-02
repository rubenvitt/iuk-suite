"use client";

import Link from "next/link";
import { type TableProps } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip } from "@/core/status/Statuschip";
import { Kartentabelle } from "@/core/tabelle";
import { kmText } from "../../_lib/akte/regeln";
import { CHECK_ART_WORT, CHECK_ARTEN, type CheckZeile } from "../../_lib/technik/typen";
import { Filterleiste } from "./Filterleiste";
import { zeitText } from "./teile";
import s from "./technik.module.css";

type Spalten = NonNullable<TableProps<CheckZeile>["columns"]>;

export const maengelText = (n: number): string => (n === 0 ? "keine Mängel" : n === 1 ? "1 Mangel" : `${n} Mängel`);

const SPALTEN: Spalten = [
  {
    title: "Datum", key: "datum",
    render: (_: unknown, c: CheckZeile) => <Link href={`/checks/${c.id}`} className={`${s.ziffern} ${s.fest}`} style={{ color: "inherit", fontWeight: 600 }}>{zeitText(c.abgeschlossenAm)}</Link>,
  },
  { title: "Fahrzeug", key: "fahrzeug", render: (_: unknown, c: CheckZeile) => <span className={s.fest}>{c.fahrzeug}</span> },
  { title: "Art", key: "art", render: (_: unknown, c: CheckZeile) => CHECK_ART_WORT[c.art] },
  { title: "Mängel", key: "maengel", render: (_: unknown, c: CheckZeile) => <Statuschip ton={c.maengel > 0 ? "warnung" : "ok"}>{maengelText(c.maengel)}</Statuschip> },
  { title: "Kilometer", key: "km", render: (_: unknown, c: CheckZeile) => <span className={`${s.ziffern} ${s.fest}`}>{c.km === null ? "—" : kmText(c.km)}</span> },
  { title: "Name", key: "name", render: (_: unknown, c: CheckZeile) => c.name || "—" },
];

/** Die Check-Historie (IDA-490): abgeschlossene Checks, neueste zuerst, mit der Zahl der Mängel. */
export function ChecksListe({ zeilen, fahrzeuge, werte, gefiltert }: {
  zeilen: CheckZeile[];
  fahrzeuge: { value: string; label: string }[];
  werte: Record<string, string | null>;
  gefiltert: boolean;
}) {
  return (
    <div className={s.seite}>
      <Seitenkopf titel="Checks" beschreibung={zeilen.length === 1 ? "1 Check" : `${zeilen.length} Checks`} />
      <Filterleiste
        basis="/checks"
        werte={werte}
        wahl={[
          { name: "fahrzeug", beschriftung: "Fahrzeug", alle: "Alle Fahrzeuge", optionen: fahrzeuge },
          { name: "art", beschriftung: "Art", alle: "Jede Art", optionen: CHECK_ARTEN.map((a) => ({ value: a, label: CHECK_ART_WORT[a] })) },
        ]}
      />
      <Kartentabelle<CheckZeile>
        zeileOeffnet
        rowKey="id"
        aria-label="Checks"
        dataSource={zeilen}
        leer={{ nichts: "Noch keine Checks", figur: "fahrzeuge", gefiltert: "Kein Check passt zum Filter.", aktiv: gefiltert }}
        karte={{ titel: "datum", kennzeichen: ["maengel"] }}
        columns={SPALTEN}
      />
    </div>
  );
}
