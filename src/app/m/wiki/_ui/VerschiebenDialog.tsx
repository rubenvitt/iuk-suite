"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Form, Modal, Select } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import { seiteVerschiebenAction } from "../_actions/wiki";
import { flach, mitNachkommen } from "../_lib/baum";
import type { BereichMitBaum } from "../_lib/rahmen";
import s from "./wiki.module.css";

const OBEN = "__oben__";

/**
 * Eine Seite (mit allem darunter) umhängen: unter eine andere Seite, auf die oberste Ebene oder in einen anderen
 * Bereich, in dem die Person schreiben darf. Die Seite selbst und ihre Unterseiten stehen nicht zur Wahl; die Action
 * lehnt Zyklen trotzdem ab.
 */
export function VerschiebenDialog({ seite, bereichId, bereiche, zu }: {
  seite: { id: string; titel: string; elternId: string | null };
  bereichId: string;
  bereiche: BereichMitBaum[];
  zu: () => void;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [offen, setOffen] = useState(true);
  const [ziel, setZiel] = useState(bereichId);
  const [eltern, setEltern] = useState<string>(seite.elternId ?? OBEN);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();

  const zielBereich = bereiche.find((b) => b.id === ziel);
  const gesperrt = ziel === bereichId && zielBereich ? mitNachkommen(zielBereich.baum, seite.id) : new Set<string>();
  const optionen = [
    { value: OBEN, label: "Oberste Ebene" },
    ...(zielBereich ? flach(zielBereich.baum) : [])
      .filter(({ knoten }) => !gesperrt.has(knoten.id))
      .map(({ knoten, tiefe }) => ({ value: knoten.id, label: `${"\u2003".repeat(tiefe)}${knoten.titel}` })),
  ];

  function absenden() {
    starte(async () => {
      const r = await seiteVerschiebenAction(seite.id, { elternId: eltern === OBEN ? null : eltern, ...(ziel !== bereichId ? { bereichId: ziel } : {}) });
      if (!r.ok) {
        setFehler(r.felder?.elternId ?? r.fehler);
        return;
      }
      message.success("Verschoben");
      setOffen(false);
      router.push(r.wert.pfad);
    });
  }

  return (
    <Modal
      open={offen}
      onCancel={() => setOffen(false)}
      afterClose={zu}
      title={`„${seite.titel}“ verschieben`}
      width={flyinBreite(520)}
      rootClassName={s.farben}
      footer={[
        <Button key="ab" onClick={() => setOffen(false)}>Abbrechen</Button>,
        <Button key="ok" type="primary" loading={laeuft} onClick={absenden}>Verschieben</Button>,
      ]}
    >
      <Form layout="vertical" component="div">
        {bereiche.length > 1 && (
          <Form.Item label="Bereich" htmlFor="wiki-verschieben-bereich">
            <Select
              id="wiki-verschieben-bereich"
              value={ziel}
              options={bereiche.map((b) => ({ value: b.id, label: b.name }))}
              onChange={(v: string) => {
                setZiel(v);
                setEltern(OBEN);
                setFehler(null);
              }}
            />
          </Form.Item>
        )}
        <Form.Item label="Unter" htmlFor="wiki-verschieben-eltern" validateStatus={fehler ? "error" : undefined} help={fehler ? <span id="wiki-verschieben-eltern-fehler">{fehler}</span> : undefined}>
          <Select
            id="wiki-verschieben-eltern"
            aria-invalid={fehler ? true : undefined}
            aria-describedby={fehler ? "wiki-verschieben-eltern-fehler" : undefined}
            value={eltern}
            options={optionen}
            onChange={(v: string) => {
              setEltern(v);
              setFehler(null);
            }}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
