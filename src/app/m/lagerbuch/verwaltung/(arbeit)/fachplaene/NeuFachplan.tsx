"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Modal } from "antd";
import { fachplanAnlegen } from "../../../_actions/fachplaene";
import { Ikone } from "../../../_ui/ikonen";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

type FachplanWerte = {
  name: string;
};

export function NeuFachplan() {
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<FachplanWerte>();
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

  function speichern(werte: FachplanWerte): void {
    setFehler(null);
    form.setFields([{ name: "name", errors: [] }]);
    start(async () => {
      try {
        const ergebnis = await fachplanAnlegen(werte);
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        schliessen();
        // Ein leerer Plan ist nur der Anfang: gleich weiter zu seinen Fächern.
        router.push(verwaltungDetailPfad("fachplaene", ergebnis.wert.id));
      } catch {
        setFehler("Der Fachplan konnte nicht angelegt werden. Versuch es bitte noch einmal.");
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
        Neuer Fachplan
      </Button>
      <Modal
        open={offen}
        title="Neuer Fachplan"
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
        <Form<FachplanWerte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
          onFinish={speichern}
          data-rolle="neuer-fachplan"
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
