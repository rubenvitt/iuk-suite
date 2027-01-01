"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Flex, Form, Input, Modal, Popconfirm } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { fachplanLoeschen, fachplanUmbenennen } from "../../../../_actions/fachplaene";
import { SCHRIFT } from "../../../../_lib/schrift";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

type Werte = { name: string };

/**
 * IDA-441 — Umbenennen und Löschen eines Fachplans im Seitenkopf. Löschen ohne Rot (Falle 3) und
 * nur, solange keine Einheit den Plan nutzt; die Action prüft das ein zweites Mal.
 */
export function FachplanAktionen({
  id,
  name,
  einheiten,
  eigenVon = null,
}: {
  id: string;
  name: string;
  einheiten: number;
  /** IDA-484: der eigene Plan dieser Einheit — Löschen nimmt ihn ihr weg und führt dorthin zurück. */
  eigenVon?: { name: string; href: string } | null;
}) {
  const router = useRouter();
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<Werte>();

  function speichern(werte: Werte): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachplanUmbenennen({ id, name: werte.name });
      if (!ergebnis.ok) {
        markiereFelder(form, ergebnis.feldFehler);
        setFehler(ergebnis.fehler);
        return;
      }
      setOffen(false);
      router.refresh();
    });
  }

  function loeschen(): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachplanLoeschen({ id });
      if (!ergebnis.ok) {
        setFehler(ergebnis.fehler);
        return;
      }
      router.push(eigenVon?.href ?? "/verwaltung/fachplaene");
    });
  }

  return (
    <Flex vertical gap={SPACE.xs} align="end">
      <Flex gap={SPACE.sm} wrap>
        <Button onClick={() => { setFehler(null); form.setFieldsValue({ name }); setOffen(true); }}>
          Umbenennen
        </Button>
        {einheiten === 0 ? (
          <Popconfirm
            title={`Fachplan „${name}“ löschen?`}
            description={eigenVon
              ? `${eigenVon.name} hat danach keinen Fachplan. Die Bezeichnungen an Soll und Geräten bleiben stehen.`
              : "Die Fächer gehen mit. Die Bezeichnungen an Soll und Geräten bleiben stehen."}
            okText="Löschen"
            cancelText="Abbrechen"
            onConfirm={loeschen}
          >
            <Button disabled={laeuft}>Löschen</Button>
          </Popconfirm>
        ) : (
          <span style={SCHRIFT.neben}>Löschen geht erst ohne Einheiten.</span>
        )}
      </Flex>
      {fehler && !offen ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      <Modal
        open={offen}
        title="Fachplan umbenennen"
        okText="Speichern"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={() => setOffen(false)}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<Werte> form={form} layout="vertical" disabled={laeuft} onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)} onFinish={speichern} data-rolle="fachplan-umbenennen">
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}>
            <Input aria-label="Name" autoComplete="off" />
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </Flex>
  );
}
