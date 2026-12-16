"use client";

import { useState } from "react";
import { Button, DatePicker, Flex, Select } from "antd";
import dayjs from "dayjs";
import { blatt, datierterDateiname } from "@/core/export";
import { xlsxHerunterladen } from "@/core/export/client";
import { Kartentabelle, nachText, nachZahl } from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { SCHRIFT } from "../../../_lib/schrift";
import {
  herkunftText,
  mengeText,
  VERBRAUCH_BLATTNAME,
  VERBRAUCH_DATEINAME,
  VERBRAUCH_FEHLERTEXT,
  VERBRAUCH_SPALTEN,
  type VerbrauchAnzeige,
} from "../../../_lib/verbrauchExport";
import { useUrlFilter } from "../../../_ui/useUrlFilter";
import s from "../../../_ui/verwaltung.module.css";

export type OrtOption = { value: string; label: string };

/**
 * IDA-479 — DIE VERBRAUCHSLISTE. Client-Insel, weil Datumswahl, Spaltenrender und Excel es sind;
 * die Seite darüber reicht nur serialisierbare Zeilen herein (Falle 9).
 *
 * Ort und Zeitraum gehen über die URL: ein anderer Zeitraum braucht andere Summen vom Server.
 */
export function VerbrauchFlaeche({
  ort, von, bis, orte, zeilen, hinweise, leertext,
}: {
  ort: string;
  von: string;
  bis: string;
  orte: OrtOption[];
  zeilen: VerbrauchAnzeige[];
  hinweise: string[];
  leertext: string;
}) {
  const setzen = useUrlFilter();
  const [fehler, setFehler] = useState<string | null>(null);
  const schreibe = (teil: Partial<{ ort: string; von: string; bis: string }>) =>
    setzen({ ort, von, bis, ...teil });
  const hatFilter = Boolean(ort || von || bis);

  function excelLaden(): void {
    setFehler(null);
    const basis = [VERBRAUCH_DATEINAME, von, bis].filter(Boolean).join("-");
    void xlsxHerunterladen(datierterDateiname(basis, new Date()), [
      blatt(VERBRAUCH_BLATTNAME, VERBRAUCH_SPALTEN, zeilen),
    ]).catch(() => setFehler(VERBRAUCH_FEHLERTEXT));
  }

  return (
    <Flex vertical gap={SPACE.md}>
      <Flex gap={SPACE.md} wrap align="center">
        <Select<string>
          showSearch
          allowClear
          optionFilterProp="label"
          value={ort || undefined}
          onChange={(wert) => schreibe({ ort: wert ?? "" })}
          placeholder="Alle Orte"
          aria-label="Ort"
          style={{ minWidth: 220, maxWidth: "100%" }}
          options={orte}
          virtual={false}
        />
        <DatePicker
          popupAlign={WAEHLER_IM_BILD}
          value={von ? dayjs(von) : null}
          format="DD.MM.YYYY"
          aria-label="Zeitraum von"
          placeholder="von"
          disabledDate={(datum) => (bis ? datum.isAfter(dayjs(bis)) : false)}
          onChange={(datum) => schreibe({ von: datum ? datum.format("YYYY-MM-DD") : "" })}
        />
        <DatePicker
          popupAlign={WAEHLER_IM_BILD}
          value={bis ? dayjs(bis) : null}
          format="DD.MM.YYYY"
          aria-label="Zeitraum bis"
          placeholder="bis"
          disabledDate={(datum) => (von ? datum.isBefore(dayjs(von)) : false)}
          onChange={(datum) => schreibe({ bis: datum ? datum.format("YYYY-MM-DD") : "" })}
        />
        {hatFilter ? <Button onClick={() => setzen({})}>Zurücksetzen</Button> : null}
        <Button onClick={excelLaden} disabled={zeilen.length === 0}>Als Excel</Button>
      </Flex>
      {[...hinweise, ...(fehler ? [fehler] : [])].map((hinweis, index) => (
        <div
          key={`${index}:${hinweis}`}
          className={s.infobox}
          style={SCHRIFT.neben}
          data-rolle="filterhinweis"
        >
          {hinweis}
        </div>
      ))}
      <Kartentabelle<VerbrauchAnzeige>
        rowKey="id"
        aria-label="Verbrauch je Ort und Artikel"
        dataSource={zeilen}
        leer={{ nichts: leertext }}
        karte={{ titel: "artikel", kennzeichen: ["menge"] }}
        columns={[
          {
            key: "ort", title: "Ort", dataIndex: "ortLabel",
            sorter: nachText<VerbrauchAnzeige>((z) => z.ortLabel),
          },
          {
            key: "herkunft", title: "Erfasst bei", dataIndex: "art",
            render: (_: unknown, z: VerbrauchAnzeige) => herkunftText(z.art),
          },
          {
            key: "artikel", title: "Artikel", dataIndex: "artikelName",
            sorter: nachText<VerbrauchAnzeige>((z) => z.artikelName),
          },
          {
            key: "menge", title: "Verbraucht", dataIndex: "menge", align: "right",
            sorter: nachZahl<VerbrauchAnzeige>((z) => z.menge),
            render: (_: unknown, z: VerbrauchAnzeige) => mengeText(z),
          },
        ]}
      />
    </Flex>
  );
}
