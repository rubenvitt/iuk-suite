"use client";

import { useState, useTransition } from "react";
import { Alert, App, Button, Form, InputNumber, Modal } from "antd";
import { stelleAufStueckUm } from "../_actions/packung";
import { PACKUNG_MENGE_MAX, PACKUNG_MENGE_MIN, STUECK } from "../_lib/packung";
import { EinheitEingabe } from "./EinheitEingabe";

type Werte = { faktor: number | null; einheit: string };

/**
 * IDA-445 — „AUF STÜCK UMSTELLEN" an einem Artikel ohne Packung.
 *
 * Der Dialog sagt vorher, was passiert, mit den Zahlen dieses Artikels: der Bestand überall, das
 * Soll an Einheiten und Vorlagen und der Mindestbestand werden mit dem Faktor multipliziert, alte
 * Buchungen und Checks bleiben in der alten Einheit stehen. Der Vorgang lässt sich nicht
 * zurücknehmen; die Packung bleibt danach in den Stammdaten änderbar.
 */
export function AufStueckUmstellen({
  artikel, onFertig,
}: {
  artikel: { id: string; name: string; einheit: string; bestand: number; mindestbestand: number };
  onFertig: () => unknown;
}) {
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<Werte>();
  const faktor = Form.useWatch("faktor", form) ?? null;
  const neu = (Form.useWatch("einheit", form) ?? "").trim() || STUECK;
  const { message } = App.useApp();

  function schliessen() {
    setOffen(false);
    setFehler(null);
  }

  function umstellen(werte: Werte) {
    setFehler(null);
    start(async () => {
      try {
        const r = await stelleAufStueckUm({ artikelId: artikel.id, faktor: werte.faktor, einheit: werte.einheit });
        if (!r.ok) {
          if (r.feldFehler) {
            form.setFields(Object.entries(r.feldFehler)
              .filter(([name]) => name === "faktor" || name === "einheit")
              .map(([name, text]) => ({ name: name as keyof Werte, errors: [text] })));
          }
          setFehler(r.fehler);
          return;
        }
        schliessen();
        void message.success(`„${artikel.name}“ wird jetzt in ${werte.einheit.trim() || STUECK} gezählt.`);
        await onFertig();
      } catch {
        setFehler("Die Umstellung hat nicht geklappt. Bitte noch einmal versuchen.");
      }
    });
  }

  const gueltig = faktor !== null && Number.isInteger(faktor)
    && faktor >= PACKUNG_MENGE_MIN && faktor <= PACKUNG_MENGE_MAX;

  return (
    <>
      <Button onClick={() => setOffen(true)} data-rolle="auf-stueck-oeffnen">
        Auf Stück umstellen
      </Button>
      <Modal
        open={offen}
        title={`„${artikel.name}“ auf Stück umstellen`}
        okText="Umstellen"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={schliessen}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<Werte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          initialValues={{ faktor: null, einheit: STUECK }}
          onFinish={umstellen}
          data-rolle="auf-stueck-form"
        >
          <p>
            Heute wird „{artikel.name}“ in {artikel.einheit} gezählt. Danach zählst du in Stück, und
            neben dem Zähler steht „+1 {artikel.einheit}“.
          </p>
          <Form.Item
            name="faktor"
            label={`Wie viele Stück sind in einer ${artikel.einheit}?`}
            rules={[{ required: true, message: "Bitte die Zahl angeben." }]}
          >
            <InputNumber
              min={PACKUNG_MENGE_MIN}
              max={PACKUNG_MENGE_MAX}
              precision={0}
              aria-label="Stück je Packung"
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item
            name="einheit"
            label="Neue Einheit"
            rules={[{ required: true, whitespace: true, message: "Bitte eine Einheit angeben." }]}
          >
            <EinheitEingabe aria-label="Neue Einheit" />
          </Form.Item>
          <div data-rolle="auf-stueck-folgen">
            {gueltig ? (
              <ul>
                <li>Bestand im Handlager: {artikel.bestand} {artikel.einheit} werden {artikel.bestand * faktor} {neu}.</li>
                <li>Der Bestand auf den Einheiten und in der Entnahmebox wird genauso umgerechnet.</li>
                <li>Soll und „OK bis“ an allen Einheiten und Vorlagen werden mit {faktor} multipliziert.</li>
                <li>Mindestbestand: {artikel.mindestbestand} {artikel.einheit} werden {artikel.mindestbestand * faktor} {neu}.</li>
              </ul>
            ) : (
              <p>Bestand, Soll und Mindestbestand werden mit dieser Zahl multipliziert.</p>
            )}
            <p>
              Alte Buchungen und Checks bleiben in {artikel.einheit} stehen. Die Umstellung lässt
              sich nicht zurücknehmen.
            </p>
          </div>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
