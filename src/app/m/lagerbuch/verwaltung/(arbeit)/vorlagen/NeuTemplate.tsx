"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Modal } from "antd";
import { createTemplate } from "../../../_actions/templates";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { Ikone } from "../../../_ui/ikonen";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

type TemplateWerte = {
  name: string;
};

export function NeuTemplate() {
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<TemplateWerte>();
  const router = useRouter();

  function oeffnen(): void {
    setFehler(null);
    setOffen(true);
  }

  function schliessen(): void {
    setFehler(null);
    setOffen(false);
    form.resetFields();
  }

  function speichern(werte: TemplateWerte): void {
    setFehler(null);
    form.setFields([{ name: "name", errors: [] }]);
    start(async () => {
      try {
        const ergebnis = await createTemplate(werte);
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        schliessen();
        router.push(verwaltungDetailPfad("vorlagen", ergebnis.wert.id));
      } catch {
        setFehler("Die Vorlage konnte nicht angelegt werden. Versuch es bitte noch einmal.");
      }
    });
  }

  return (
    <>
      <Button
        type="primary"
        icon={<Ikone name="plus" groesse={16} />}
        onClick={oeffnen}
      >
        Neue Vorlage
      </Button>
      <Modal
        open={offen}
        title="Neue Vorlage"
        okText="Anlegen"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        // Waehrend des Speicherns kein Weg nach draussen: sonst laeuft ein
        // spaeterer `setFehler` gegen einen geschlossenen Dialog, und `oeffnen()`
        // raeumt die Meldung beim naechsten Versuch weg (Modulform aus NeuFahrzeug).
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={schliessen}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<TemplateWerte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
          onFinish={speichern}
          data-rolle="neue-vorlage"
        >
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}
          >
            <Input aria-label="Name" autoComplete="off" />
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
