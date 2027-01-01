"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Form, Input, Modal } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import { bereichAendernAction, bereichAnlegenAction } from "../_actions/wiki";
import { NAME_MAX, SLUG_MAX } from "../_lib/eingabe";
import { anker } from "../_lib/markdown/anker";
import { bereichPfad } from "../_lib/pfade";
import s from "./wiki.module.css";

/**
 * Bereich anlegen (ohne `bereich`) oder umbenennen (mit), dort auch die Adresse; die bisherige leitet dann um. Nur für Modul-Admins erreichbar; die Action prüft es noch
 * einmal. Nach dem Anlegen geht es in den neuen Bereich.
 */
export function BereichDialog({ offen, zu, bereich }: { offen: boolean; zu: () => void; bereich?: { id: string; name: string; slug: string } }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [name, setName] = useState(bereich?.name ?? "");
  const [adresse, setAdresse] = useState(bereich?.slug ?? "");
  const [fehler, setFehler] = useState<string | null>(null);
  const [adressFehler, setAdressFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();

  function absenden() {
    if (!name.trim()) {
      setFehler("Bitte einen Namen eingeben.");
      return;
    }
    const slug = anker(adresse);
    if (bereich && !slug) {
      setAdressFehler("Bitte eine Adresse eingeben.");
      return;
    }
    starte(async () => {
      if (bereich) {
        const r = await bereichAendernAction(bereich.id, { name, ...(slug !== bereich.slug ? { slug } : {}) });
        if (!r.ok) {
          if (r.felder?.slug) setAdressFehler(r.felder.slug);
          else setFehler(r.felder?.name ?? r.fehler);
          return;
        }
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
        <Form.Item label="Name" required validateStatus={fehler ? "error" : undefined} help={fehler ? <span id="wiki-bereich-name-fehler">{fehler}</span> : undefined} htmlFor="wiki-bereich-name">
          <Input
            id="wiki-bereich-name"
            aria-invalid={fehler ? true : undefined}
            aria-describedby={fehler ? "wiki-bereich-name-fehler" : undefined}
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => {
              setName(e.target.value);
              setFehler(null);
            }}
          />
        </Form.Item>
        {bereich && (
          <Form.Item label="Adresse" required validateStatus={adressFehler ? "error" : undefined} help={adressFehler ? <span id="wiki-bereich-adresse-fehler">{adressFehler}</span> : undefined} htmlFor="wiki-bereich-adresse">
            <Input
              id="wiki-bereich-adresse"
            aria-invalid={adressFehler ? true : undefined}
            aria-describedby={adressFehler ? "wiki-bereich-adresse-fehler" : undefined}
              prefix="/b/"
              value={adresse}
              maxLength={SLUG_MAX}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                setAdresse(e.target.value);
                setAdressFehler(null);
              }}
              onBlur={() => setAdresse((a) => anker(a))}
            />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
