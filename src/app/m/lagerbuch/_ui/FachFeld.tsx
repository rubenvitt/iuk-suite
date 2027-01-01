"use client";

import { Form, Input } from "antd";
import { PillenFeld } from "./Pillen";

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
  className,
}: {
  lagerorte: readonly { id: string; typ: "lager" | "fahrzeug"; faecher?: string[] }[];
  lagerortId: string | undefined;
  name?: string;
  className?: string;
}) {
  const ort = lagerorte.find((o) => o.id === lagerortId);
  if (!ort || ort.typ !== "fahrzeug") return null;
  return (
    <Form.Item
      name={name}
      className={className}
      label="Fach"
      rules={[{ required: true, whitespace: true, message: "Das Fach fehlt." }]}
    >
      {(ort.faecher ?? []).length > 0
        ? <PillenFeld name="Fach" werte={ort.faecher!.map((f) => ({ wert: f, text: f }))} />
        : <Input aria-label="Fach" autoComplete="off" />}
    </Form.Item>
  );
}
