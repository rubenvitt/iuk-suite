"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Form, Input, Modal } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import { bereichAendernAction, bereichAnlegenAction } from "../_actions/wiki";
import { NAME_MAX } from "../_lib/eingabe";
import { bereichPfad } from "../_lib/pfade";
import s from "./wiki.module.css";

/**
 * Bereich anlegen (ohne `bereich`) oder umbenennen (mit). Nur für Modul-Admins erreichbar; die Action prüft es noch
 * einmal. Nach dem Anlegen geht es in den neuen Bereich.
 */
export function BereichDialog({ offen, zu, bereich }: { offen: boolean; zu: () => void; bereich?: { id: string; name: string } }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [name, setName] = useState(bereich?.name ?? "");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();

  function absenden() {
    if (!name.trim()) {
      setFehler("Bitte einen Namen eingeben.");
      return;
    }
    starte(async () => {
      if (bereich) {
        const r = await bereichAendernAction(bereich.id, { name });
        if (!r.ok) return setFehler(r.felder?.name ?? r.fehler);
        message.success("Gespeichert");
        zu();
        return;
      }
      const r = await bereichAnlegenAction({ name });
      if (!r.ok) return setFehler(r.felder?.name ?? r.fehler);
      setName("");
      zu();
      router.push(bereichPfad(r.wert.slug));
    });
  }

  return (
    <Modal
      open={offen}
      onCancel={zu}
      title={bereich ? "Bereich umbenennen" : "Bereich anlegen"}
      width={flyinBreite(480)}
      rootClassName={s.farben}
      destroyOnHidden
      footer={[
        <Button key="ab" onClick={zu}>Abbrechen</Button>,
        <Button key="ok" type="primary" loading={laeuft} onClick={absenden}>{bereich ? "Speichern" : "Anlegen"}</Button>,
      ]}
    >
      <Form layout="vertical" onFinish={absenden}>
        <Form.Item label="Name" required validateStatus={fehler ? "error" : undefined} help={fehler ?? undefined} htmlFor="wiki-bereich-name">
          <Input
            id="wiki-bereich-name"
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => {
              setName(e.target.value);
              setFehler(null);
            }}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
