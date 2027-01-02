"use client";

import Link from "next/link";
import { Button, type TableProps } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Kartentabelle, Zellentext } from "@/core/tabelle";
import { HERKUNFT_WORT, MELDUNG_STATUS, MELDUNG_STATUS_WORT, type MeldungZeile } from "../../_lib/technik/typen";
import { Filterleiste } from "./Filterleiste";
import { MeldungStatusChip, zeitText } from "./teile";
import s from "./technik.module.css";

type Spalten = NonNullable<TableProps<MeldungZeile>["columns"]>;

const SPALTEN: Spalten = [
  { title: "Fahrzeug", key: "fahrzeug", render: (_: unknown, m: MeldungZeile) => <span className={s.fest}>{m.fahrzeug}</span> },
  {
    // Herkunft und Prüfpunkt stehen klein unter Datum und Kurzbeschreibung: sieben Spalten ragten bei
    // 1280px über den Rahmen (`e2e/tabellen-desktop.spec.ts`); darum auch die schmaleren Zellentexte.
    title: "Gemeldet", key: "datum",
    render: (_: unknown, m: MeldungZeile) => (
      <span className={s.zelle}>
        <span className={`${s.ziffern} ${s.fest}`}>{zeitText(m.gemeldetAm)}</span>
        <span className={s.unter}>{HERKUNFT_WORT[m.herkunft]}</span>
      </span>
    ),
  },
  {
    title: "Kurzbeschreibung", key: "kurz",
    render: (_: unknown, m: MeldungZeile) => (
      <span className={s.zelle}>
        <Link href={`/meldungen/${m.id}`} style={{ color: "inherit", fontWeight: 600 }}><Zellentext text={m.kurz} style={{ maxWidth: "32ch" }} /></Link>
        <span className={s.unter}>{m.punktTitel ?? "freier Eintrag"}</span>
      </span>
    ),
  },
  { title: "Status", key: "status", render: (_: unknown, m: MeldungZeile) => <MeldungStatusChip status={m.status} /> },
  { title: "Zuständig", key: "zustaendig", render: (_: unknown, m: MeldungZeile) => (m.zustaendig ? <Zellentext text={m.zustaendig} style={{ maxWidth: "16ch" }} /> : "—") },
];

/**
 * Die Meldungsliste (IDA-490): Mängel an den Fahrzeugen, neueste zuerst. Filter in der Adresse, gefiltert
 * auf dem Server (`Filterleiste`); die Insel bekommt fertige Zeilen. Ein Klick in die Zeile öffnet die Meldung
 * (IDA-552).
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
      <Seitenkopf titel="Meldungen" beschreibung={`${offen} nicht erledigt`} aktionen={<Button type="primary" href="/melden">Mangel melden</Button>} />
      <Filterleiste
        basis="/meldungen"
        werte={werte}
        wahl={[
          { name: "fahrzeug", beschriftung: "Fahrzeug", alle: "Alle Fahrzeuge", optionen: fahrzeuge },
          { name: "status", beschriftung: "Status", alle: "Jeder Status", optionen: MELDUNG_STATUS.map((x) => ({ value: x, label: MELDUNG_STATUS_WORT[x] })) },
        ]}
      />
      <Kartentabelle<MeldungZeile>
        zeileOeffnet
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
