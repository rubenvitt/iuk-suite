"use client";

import { useState } from "react";
import { Modal, Select } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import type { Verweisziel } from "../_lib/verweise";
import s from "./wiki.module.css";

/**
 * Eine Seite für `[[Titel]]` wählen: erst die des eigenen Bereichs, dann die der anderen. Eingefügt wird erst, wenn der
 * Dialog zu ist, sonst nähme er dem Textfeld den Fokus wieder weg (Falle 24).
 */
export function SeitenWahl({ offen, zu, ziele, ohne, waehle }: {
  offen: boolean;
  zu: () => void;
  ziele: readonly Verweisziel[];
  /** Pfad der Seite, die gerade bearbeitet wird. */
  ohne?: string;
  waehle: (z: Verweisziel) => void;
}) {
  const [gewaehlt, setGewaehlt] = useState<Verweisziel | null>(null);
  const andere = ziele.filter((z) => z.pfad !== ohne);
  const bereiche = [...new Set([...andere.filter((z) => z.hier), ...andere.filter((z) => !z.hier)].map((z) => z.bereich))];

  return (
    <Modal
      open={offen}
      onCancel={zu}
      title="Seite verlinken"
      footer={null}
      width={flyinBreite(480)}
      rootClassName={s.farben}
      destroyOnHidden
      focusable={{ focusTriggerAfterClose: false }}
      afterClose={() => {
        if (gewaehlt) waehle(gewaehlt);
        setGewaehlt(null);
      }}
    >
      <Select
        showSearch={{ optionFilterProp: "label" }}
        autoFocus
        aria-label="Seite"
        placeholder="Seite suchen"
        style={{ width: "100%" }}
        notFoundContent="Keine Seite gefunden"
        value={gewaehlt?.pfad}
        options={bereiche.map((b) => ({
          label: b,
          title: b,
          options: andere.filter((z) => z.bereich === b).map((z) => ({ value: z.pfad, label: z.titel })),
        }))}
        onChange={(pfad: string) => {
          setGewaehlt(andere.find((z) => z.pfad === pfad) ?? null);
          zu();
        }}
      />
    </Modal>
  );
}
