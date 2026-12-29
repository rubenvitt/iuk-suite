"use client";

import Link from "next/link";
import { type TableProps } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Kartentabelle, Zellentext } from "@/core/tabelle";
import { HERKUNFT_WORT, MELDUNG_STATUS, MELDUNG_STATUS_WORT, type MeldungZeile } from "../../_lib/technik/typen";
import { Filterleiste } from "./Filterleiste";
import { MeldungStatusChip, zeitText } from "./teile";
import s from "./technik.module.css";

type Spalten = NonNullable<TableProps<MeldungZeile>["columns"]>;

const SPALTEN: Spalten = [
  { title: "Fahrzeug", key: "fahrzeug", render: (_: unknown, m: MeldungZeile) => <span className={s.fest}>{m.fahrzeug}</span> },
  { title: "Datum", key: "datum", render: (_: unknown, m: MeldungZeile) => <span className={`${s.ziffern} ${s.fest}`}>{zeitText(m.gemeldetAm)}</span> },
  { title: "Herkunft", key: "herkunft", render: (_: unknown, m: MeldungZeile) => HERKUNFT_WORT[m.herkunft] },
  { title: "Prüfpunkt", key: "punkt", render: (_: unknown, m: MeldungZeile) => m.punktTitel ?? <span className={s.neben}>freier Eintrag</span> },
  {
    title: "Kurzbeschreibung", key: "kurz",
    render: (_: unknown, m: MeldungZeile) => <Link href={`/meldungen/${m.id}`} style={{ color: "inherit", fontWeight: 600 }}><Zellentext text={m.kurz} /></Link>,
  },
  { title: "Status", key: "status", render: (_: unknown, m: MeldungZeile) => <MeldungStatusChip status={m.status} /> },
  { title: "Zuständig", key: "zustaendig", render: (_: unknown, m: MeldungZeile) => m.zustaendig ?? "—" },
];

/**
 * Die Meldungsliste (IDA-490): Mängel an den Fahrzeugen, neueste zuerst. Filter in der Adresse, gefiltert
 * auf dem Server (`Filterleiste`); die Insel bekommt fertige Zeilen. Ein Klick auf die Kurzbeschreibung öffnet
 * die Meldung.
 */
export function MeldungenListe({ zeilen, fahrzeuge, werte, gefiltert }: {
  zeilen: MeldungZeile[];
  fahrzeuge: { value: string; label: string }[];
  werte: Record<string, string | null>;
  gefiltert: boolean;
}) {
  const offen = zeilen.filter((m) => m.status !== "erledigt").length;
  return (
    <div className={s.seite}>
      <Seitenkopf titel="Meldungen" beschreibung={`${offen} nicht erledigt`} />
      <Filterleiste
        basis="/meldungen"
        werte={werte}
        wahl={[
          { name: "fahrzeug", beschriftung: "Fahrzeug", alle: "Alle Fahrzeuge", optionen: fahrzeuge },
          { name: "status", beschriftung: "Status", alle: "Jeder Status", optionen: MELDUNG_STATUS.map((x) => ({ value: x, label: MELDUNG_STATUS_WORT[x] })) },
        ]}
      />
      <Kartentabelle<MeldungZeile>
        rowKey="id"
        aria-label="Meldungen"
        dataSource={zeilen}
        leer={{ nichts: "Noch keine Meldungen", figur: "erledigt", gefiltert: "Keine Meldung passt zum Filter.", aktiv: gefiltert }}
        karte={{ titel: "kurz", kennzeichen: ["status"] }}
        columns={SPALTEN}
      />
    </div>
  );
}
