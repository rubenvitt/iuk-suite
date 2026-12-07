"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Flex, Progress } from "antd";
import type { TableProps } from "antd";
import {
  Kartentabelle,
  filterAktiv,
  type Filterwert,
  type FilterZustand,
  nachJaNein,
  nachText,
  nachZahl,
  useEntprellt,
  wendeFilterAn,
  zustandsFilter,
} from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import { standortZeile } from "../../../_lib/konstanten";
import type { LagerortOption as Lagerort } from "../../../_lib/lesepfade/bz";
import { ampelTon, o2VerfallText } from "../../../_lib/format";
import { SCHRIFT } from "../../../_lib/schrift";
import { falte } from "../../../_lib/suche";
import type { O2FlascheZeile } from "../../../_lib/lesepfade/o2";
import { Chip } from "../../../_ui/Chip";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { Trefferanzeige } from "../../../_ui/Trefferanzeige";
import { NeuFlasche } from "./NeuFlasche";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";

/**
 * Die Client-Grenze bekommt keine Date-Instanz. Der Server formatiert den
 * Zeitpunkt fertig; alle verbleibenden Werte sind JSON-sichere Skalare.
 */
export type SauerstoffAnzeigeZeile = Omit<O2FlascheZeile, "letzteMessung"> & {
  letzteMessungText: string | null;
};

/** SUCHFELDMENGE 4 VON 6: Name · Lagerort. */
export function sucheTrifft(z: SauerstoffAnzeigeZeile, begriff: string): boolean {
  const q = falte(begriff.trim());
  return !q || falte(`${z.name} ${standortZeile(z.lagerortStandort)}`).includes(q);
}

/**
 * DIE BEIDEN HAKEN VON FRUEHER SIND SPALTENFILTER GEWORDEN.
 *
 * Ueber der Tabelle standen „nur niedriger Druck" und „inaktive ausblenden" —
 * beides Praedikate ueber der Zeile, und ein Praedikat ueber der Zeile ist ein
 * Spaltenfilter. Sie sitzen jetzt im Kopf der Spalte, deren Chip sie meinen.
 */
const FUELLSTAND_FILTER = zustandsFilter<SauerstoffAnzeigeZeile>([
  {
    wert: "niedrig",
    text: "Wechsel fällig",
    trifft: (zeile) => zeile.status?.wechseln === true,
  },
  {
    wert: "ohneMessung",
    text: "keine Messung",
    trifft: (zeile) => zeile.status === null,
  },
]);

/** IDA-448: Verfall der Flasche am Platz — abgelaufen, bald, oder noch gar nicht erfasst. */
const VERFALL_FILTER = zustandsFilter<SauerstoffAnzeigeZeile>([
  { wert: "abgelaufen", text: "abgelaufen", trifft: (zeile) => zeile.verfallStatus?.abgelaufen === true },
  { wert: "bald", text: "läuft bald ab", trifft: (zeile) => zeile.verfallStatus?.ampel === "gelb" },
  { wert: "ohne", text: "nicht erfasst", trifft: (zeile) => zeile.verfall === null },
]);

/**
 * IDA-448 — der Verfall der Flasche, die gerade am Platz steht. Geteilt mit dem Reiter „Sauerstoff"
 * am Fahrzeugblatt. Ohne Datum ein grauer Chip: der nächste Check fragt danach.
 */
export function VerfallZelle({ zeile }: {
  zeile: Pick<SauerstoffAnzeigeZeile, "verfall" | "verfallStatus">;
}) {
  if (zeile.verfall === null || zeile.verfallStatus === null) {
    return <Chip ton="grau">Verfall nicht erfasst</Chip>;
  }
  return (
    <Chip
      ton={ampelTon(zeile.verfallStatus.ampel)}
      zeichen={zeile.verfallStatus.abgelaufen ? "warnung" : undefined}
    >
      {o2VerfallText(zeile.verfallStatus, zeile.verfall)}
    </Chip>
  );
}

const STATUS_FILTER = zustandsFilter<SauerstoffAnzeigeZeile>([
  { wert: "aktiv", text: "aktiv", trifft: (zeile) => zeile.aktiv },
  { wert: "inaktiv", text: "inaktiv", trifft: (zeile) => !zeile.aktiv },
]);

/**
 * Füllstand als Balken und Chip, darunter der Wechselhinweis. Geteilt mit dem
 * Reiter „Sauerstoff" am Fahrzeugblatt — dieselbe Ampel an beiden Stellen.
 */
export function FuellstandZelle({ status }: { status: SauerstoffAnzeigeZeile["status"] }) {
  if (status === null) return <Chip ton="grau">keine Messung</Chip>;
  return (
    // IDA-393: der Wechselhinweis steht UNTER Balken und Prozent, nicht daneben.
    <Flex vertical gap={SPACE.xs} align="flex-start">
      <span style={{ display: "inline-flex", alignItems: "center", gap: SPACE.sm }}>
        <Progress
          percent={status.prozent}
          showInfo={false}
          style={{ width: 80 }}
        />
        <Chip ton={ampelTon(status.ampel)}>
          {status.prozent} %
        </Chip>
      </span>
      {/* ⚠️ DER HINWEIS NENNT SEINEN GRENZWERT (DRK-308). Er ist je Flasche
          einstellbar; ohne die Zahl daneben liesse ein roter Chip offen, ab
          wann er gilt, und man muesste die Stammdaten aufschlagen, um ihn zu
          verstehen. */}
      {status.wechseln ? (
        <Chip ton="rot" zeichen="warnung">
          Wechsel fällig – ab {status.wechselAbBar} bar
        </Chip>
      ) : null}
    </Flex>
  );
}

const SPALTEN: NonNullable<TableProps<SauerstoffAnzeigeZeile>["columns"]> = [
  {
    title: "Flasche",
    dataIndex: "name",
    sorter: nachText<SauerstoffAnzeigeZeile>((zeile) => zeile.name),
    // IDA-393: der Standort steht UNTER dem Namen — nebeneinander war die Spalte 427px breit.
    render: (wert: string, zeile) => (
      <>
        <Link
          href={verwaltungDetailPfad("sauerstoff", zeile.id)}
          style={{ fontWeight: 600 }}
        >
          {wert}
        </Link>
        <div style={SCHRIFT.neben}>{standortZeile(zeile.lagerortStandort)}</div>
      </>
    ),
  },
  {
    // IDA-393: direkt hinter dem Namen, damit „inaktiv" bei 1280px nicht hinter dem Rand liegt.
    title: "Status",
    dataIndex: "aktiv",
    sorter: nachJaNein<SauerstoffAnzeigeZeile>((zeile) => zeile.aktiv),
    filters: STATUS_FILTER.filters,
    onFilter: STATUS_FILTER.onFilter,
    render: (wert: boolean) => wert ? null : <Chip ton="grau">inaktiv</Chip>,
  },
  {
    title: "Druck",
    dataIndex: "letzterDruck",
    align: "right",
    // Gezeigt wird „120 bar", sortiert wird ueber die nackte Zahl.
    sorter: nachZahl<SauerstoffAnzeigeZeile>((zeile) => zeile.letzterDruck),
    render: (wert: number | null) => (
      <span style={SCHRIFT.mono}>{wert === null ? "–" : `${wert} bar`}</span>
    ),
  },
  {
    title: "Füllstand",
    dataIndex: "status",
    sorter: nachZahl<SauerstoffAnzeigeZeile>((zeile) => zeile.status?.prozent),
    filters: FUELLSTAND_FILTER.filters,
    onFilter: FUELLSTAND_FILTER.onFilter,
    render: (_: unknown, zeile) => <FuellstandZelle status={zeile.status} />,
  },
  {
    title: "Verfall",
    dataIndex: "verfallStatus",
    sorter: nachText<SauerstoffAnzeigeZeile>((zeile) => zeile.verfall ?? ""),
    filters: VERFALL_FILTER.filters,
    onFilter: VERFALL_FILTER.onFilter,
    render: (_: unknown, zeile) => <VerfallZelle zeile={zeile} />,
  },
  {
    title: "Herkunft",
    dataIndex: "herkunft",
    filters: [
      { text: "aus Check", value: "check" },
      { text: "manuell", value: "manuell" },
    ],
    onFilter: (wert: Filterwert, zeile: SauerstoffAnzeigeZeile) =>
      zeile.herkunft === wert,
    render: (wert: SauerstoffAnzeigeZeile["herkunft"]) => wert === null ? (
      <span style={SCHRIFT.neben}>—</span>
    ) : (
      <Chip ton="grau">{wert === "check" ? "aus Check" : "manuell"}</Chip>
    ),
  },
  {
    title: "Größe",
    dataIndex: "groesseLiter",
    sorter: nachZahl<SauerstoffAnzeigeZeile>((zeile) => zeile.groesseLiter),
    render: (wert: number | null, zeile) => (
      // IDA-393: eine Angabe je Zeile statt einer 260px langen Kette.
      <div style={SCHRIFT.neben}>
        {wert === null ? null : <div>{wert} l</div>}
        <div>Nenndruck {zeile.nennfuelldruckBar} bar</div>
        <div>Wechsel ab {zeile.wechselAbProzent} %</div>
      </div>
    ),
  },
];

export function SauerstoffListe({
  zeilen,
  lagerorte,
}: {
  zeilen: SauerstoffAnzeigeZeile[];
  lagerorte: Lagerort[];
}) {
  const [suche, setSuche] = useState("");
  // Das FELD bleibt unentprellt, entprellt wird die Ableitung.
  const sucheNachlauf = useEntprellt(suche);
  /**
   * ⚠️ DER ZUSTAND WIRD GEMERKT, NICHT DIE LISTE (Falle 15). `onChange` feuert
   * nur bei Bedienung DER TABELLE — tippt jemand daneben in die Suche, filtert
   * antd zwar neu, meldet es aber nicht. Die angezeigte Menge folgt deshalb aus
   * dem Zustand, bei jeder Aenderung neu.
   */
  const [spaltenFilter, setSpaltenFilter] = useState<FilterZustand>({});

  const gefiltert = useMemo(
    () => zeilen.filter((zeile) => sucheTrifft(zeile, sucheNachlauf)),
    [zeilen, sucheNachlauf],
  );

  // Was WIRKLICH in der Tabelle steht: Suche UND Spaltenfilter. antd wendet
  // dieselben Praedikate danach noch einmal an — beide Schritte sind idempotent.
  const angezeigt = wendeFilterAn(gefiltert, SPALTEN, spaltenFilter);
  const hatFilter = sucheNachlauf.trim() !== "" || filterAktiv(spaltenFilter);

  return (
    <>
      <Flex gap={SPACE.md} wrap align="center" style={{ marginBlockEnd: SPACE.md }}>
        <Suchfeld
          wert={suche}
          onWert={setSuche}
          platzhalter="Flasche oder Lagerort suchen…"
        />
        <Trefferanzeige gezeigt={angezeigt.length} gesamt={zeilen.length} />
        <NeuFlasche lagerorte={lagerorte} />
      </Flex>

      <Kartentabelle<SauerstoffAnzeigeZeile>
        rowKey="id"
        aria-label="Sauerstoffflaschen"
        dataSource={gefiltert}
        filter={spaltenFilter}
        onFilter={setSpaltenFilter}
        leer={{
          nichts: "Noch keine Sauerstoffflaschen",
          figur: "lagerbuch",
          gefiltert: "Keine Sauerstoffflasche passt zu den Filtern.",
          // ⚠️ `hatFilter` SCHLIESST DIE SUCHE MIT EIN, die dieses Bauteil
          // nicht sieht — ohne den Wink hielte es eine leergesuchte Liste
          // für eine leere Datenbank.
          aktiv: hatFilter,
        }}
        // Füllstand und Wechselhinweis unter dem Namen, über die volle Kartenbreite —
        // in der Merkmalsspalte wurde „Wechsel fällig – ab 50 bar" bei 320px abgeschnitten.
        karte={{ unterTitel: ["status"] }}
        columns={SPALTEN}
      />
    </>
  );
}
