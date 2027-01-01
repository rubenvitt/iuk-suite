"use client";

import { useRef, useState, useTransition } from "react";
import { Alert, Button, Dropdown, Flex, Form, Input, Modal } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import {
  deleteTemplate,
  renameTemplate,
  setTemplateAktiv,
} from "../../../../_actions/templates";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Ikone } from "../../../../_ui/ikonen";
import { LoeschDialog } from "../../../../_ui/LoeschDialog";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

const UMBENENNEN_FEHLER = "Die Vorlage konnte nicht umbenannt werden. Versuch es bitte noch einmal.";
const STATUS_FEHLER = "Der Status der Vorlage konnte nicht geändert werden. Versuch es bitte noch einmal.";
const LOESCH_FEHLER = "Die Vorlage konnte nicht gelöscht werden. Versuch es bitte noch einmal.";

type UmbenennenWerte = { name: string };

/**
 * DIE AKTIONEN EINER VORLAGE im Seitenkopf (IDA-239), seit IDA-538 ein einziges Menü: übertragen
 * wird dort, wo die Fahrzeuge der Vorlage stehen (`_ui/fachblatt/VerbundeneEinheiten.tsx`). Löschen
 * steht zuletzt und ohne Rot (Falle 3) — ob gelöscht wird, entscheidet der Dialog, der den Namen
 * abfragt. Fehler stehen direkt unter dem Knopf.
 */
export function TemplateAktionen({
  id,
  name,
  aktiv,
  fahrzeuge,
}: {
  id: string;
  name: string;
  aktiv: boolean;
  fahrzeuge: number;
}) {
  const router = useRouter();
  const [aktuellerName, setAktuellerName] = useState(name);
  const [istAktiv, setIstAktiv] = useState(aktiv);
  const [umbenennenOffen, setUmbenennenOffen] = useState(false);
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, startTransition] = useTransition();
  const laufendRef = useRef(false);
  const [form] = Form.useForm<UmbenennenWerte>();

  function einmalig(aktion: () => Promise<void>): void {
    if (laufendRef.current) return;
    laufendRef.current = true;
    startTransition(async () => {
      try {
        await aktion();
      } finally {
        laufendRef.current = false;
      }
    });
  }

  function umbenennenOeffnen(): void {
    setFehler(null);
    form.setFields([]);
    form.setFieldsValue({ name: aktuellerName });
    setUmbenennenOffen(true);
  }

  function nameSpeichern(werte: UmbenennenWerte): void {
    einmalig(async () => {
      const naechsterName = werte.name.trim();
      setFehler(null);
      form.setFields([]);
      try {
        const ergebnis = await renameTemplate({ id, name: naechsterName });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        setAktuellerName(naechsterName);
        setUmbenennenOffen(false);
      } catch {
        setFehler(UMBENENNEN_FEHLER);
      }
    });
  }

  function statusAendern(naechsterStatus: boolean): void {
    einmalig(async () => {
      setFehler(null);
      try {
        const ergebnis = await setTemplateAktiv({ id, aktiv: naechsterStatus });
        if (!ergebnis.ok) {
          setFehler(ergebnis.fehler);
          return;
        }
        setIstAktiv(naechsterStatus);
      } catch {
        setFehler(STATUS_FEHLER);
      }
    });
  }

  async function loeschen(): Promise<void> {
    try {
      const ergebnis = await deleteTemplate({ id });
      if (!ergebnis.ok) throw new Error(LOESCH_FEHLER);
    } catch {
      throw new Error(LOESCH_FEHLER);
    }
    router.push("/verwaltung/vorlagen");
  }

  return (
    <div style={{ display: "grid", gap: SPACE.sm, justifyItems: "end" }}>
      <Flex gap={SPACE.sm} wrap align="center" justify="flex-end">
        <Dropdown
          trigger={["click"]}
          disabled={laeuft}
          menu={{
            items: [
              {
                key: "umbenennen",
                icon: <Ikone name="stift" groesse={16} />,
                label: "Umbenennen",
                onClick: umbenennenOeffnen,
              },
              {
                key: "status",
                label: istAktiv ? "Deaktivieren" : "Aktivieren",
                onClick: () => statusAendern(!istAktiv),
              },
              { type: "divider" },
              {
                key: "loeschen",
                icon: <Ikone name="papierkorb" groesse={16} />,
                label: "Vorlage löschen",
                onClick: () => setLoeschenOffen(true),
              },
            ],
          }}
        >
          {/* KEIN `size` (Falle 4) — 44px wie der Knopf daneben. */}
          <Button
            aria-label="Weitere Aktionen"
            icon={<Icons8Ikone name="more" groesse={18} />}
          />
        </Dropdown>
      </Flex>

      {fehler && !umbenennenOffen
        ? <Alert type="warning" showIcon={false} title={fehler} />
        : null}

      <LoeschDialog
        offen={loeschenOffen}
        name={aktuellerName}
        typLabel="Vorlage"
        hinweis={
          `${fahrzeuge} Einheit(en) werden von dieser Vorlage gelöst; ihre Positionen bleiben ` +
          "als individuelle Bestückung erhalten."
        }
        pruefen={async () => ({ loeschbar: true })}
        onLoeschen={loeschen}
        onSchliessen={() => setLoeschenOffen(false)}
      />

      <Modal
        open={umbenennenOffen}
        title="Vorlage umbenennen"
        okText="Speichern"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={() => {
          if (!laufendRef.current) {
            setFehler(null);
            setUmbenennenOffen(false);
          }
        }}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        {fehler
          ? <Alert type="warning" showIcon={false} title={fehler} />
          : null}
        <Form<UmbenennenWerte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
          onFinish={nameSpeichern}
        >
          <Form.Item name="name" label="Name">
            <Input aria-label="Name der Vorlage" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
