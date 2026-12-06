"use client";

import { AutoComplete, Form } from "antd";

/**
 * IDA-441 — DAS FACH EINES GERÄTS ODER EINER FLASCHE auf ihrer Einheit. Steht nur da, wenn der
 * gewählte Standort eine Einheit ist (Fahrzeug oder Tasche): im Handlager gibt es keine Fächer.
 * Vorgeschlagen werden die Fächer der Einheit im Laufweg (`faecher` an der Standort-Option); frei
 * schreiben darf man trotzdem, denn nicht jedes Fach steht schon im Fachplan.
 *
 * PFLICHT auf einer Einheit (Gesprächsnotiz 05.12.); die Action prüft es ein zweites Mal.
 */
export function FachFeld({
  lagerorte,
  lagerortId,
  name = "fachLabel",
  wo = "das Gerät",
}: {
  lagerorte: readonly { id: string; typ: "lager" | "fahrzeug"; faecher?: string[] }[];
  lagerortId: string | undefined;
  name?: string;
  /** „das Gerät“ / „die Flasche“ — für den Hilfetext. */
  wo?: string;
}) {
  const ort = lagerorte.find((o) => o.id === lagerortId);
  if (!ort || ort.typ !== "fahrzeug") return null;
  return (
    <Form.Item
      name={name}
      label="Fach"
      rules={[{ required: true, whitespace: true, message: "Fach angeben" }]}
      extra={`Wo ${wo} auf der Einheit liegt — danach richtet sich der Laufweg im Check.`}
    >
      <AutoComplete
        aria-label="Fach"
        options={(ort.faecher ?? []).map((f) => ({ value: f }))}
        filterOption={(eingabe, option) => String(option?.value ?? "")
          .toLocaleLowerCase("de-DE").includes(eingabe.trim().toLocaleLowerCase("de-DE"))}
      />
    </Form.Item>
  );
}
