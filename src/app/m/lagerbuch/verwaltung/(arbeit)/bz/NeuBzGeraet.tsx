"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, AutoComplete, Button, Form, Input, InputNumber, Modal, Select } from "antd";
import { geraetSpeichern } from "../../../_actions/bz";
import { standortMeta } from "../../../_lib/konstanten";
import type { LagerortOption as Lagerort } from "../../../_lib/lesepfade/bz";
import { Ikone } from "../../../_ui/ikonen";
import { EntwurfZeile } from "../../../_ui/EntwurfZeile";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";
import { vorschlagSuche } from "@/core/formular/auswahl";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

type Werte = {
  name: string;
  barcode?: string;
  lagerortId: string;
  fachLabel?: string;
  streifenLot?: string;
  level1Label: string;
  level1Min?: number;
  level1Max?: number;
  level2Label: string;
  level2Min?: number;
  level2Max?: number;
};

export type LagerortOption = {
  value: string;
  label: string;
};

export function NeuBzGeraet({
  lagerorte, faecher = {},
}: { lagerorte: Lagerort[]; faecher?: Record<string, string[]> }) {
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<Werte>();
  // IDA-358: die Eingaben ueberstehen ein Neuladen; liegt ein Entwurf, steht
  // der Dialog danach gleich wieder offen — sonst saehe ihn niemand.
  const entwurf = useFormEntwurf(form, "lagerbuch:neu-bz-geraet");
  const router = useRouter();
  const lagerortId = Form.useWatch("lagerortId", form);

  function oeffnen(): void {
    setFehler(null);
    setOffen(true);
  }

  function schliessen(): void {
    setFehler(null);
    setOffen(false);
    entwurf.verwerfen();
  }

  function speichern(werte: Werte): void {
    setFehler(null);
    start(async () => {
      try {
        const ergebnis = await geraetSpeichern(werte);
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        schliessen();
        router.refresh();
      } catch {
        setFehler("Das BZ-Gerät konnte nicht angelegt werden. Versuch es bitte noch einmal.");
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
        Neues BZ-Gerät
      </Button>
      <Modal
        open={offen || entwurf.wiederhergestellt}
        title="Neues BZ-Gerät"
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
        <Form<Werte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          onFinish={speichern}
          onValuesChange={(geaendert, alle) => {
        loescheMarkierung(form, geaendert);
        entwurf.onValuesChange(geaendert, alle);
      }}
          data-rolle="neues-bz-geraet"
        >
          <EntwurfZeile entwurf={entwurf} />
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}
          >
            <Input aria-label="Name des BZ-Geräts" autoComplete="off" />
          </Form.Item>
          <Form.Item name="barcode" label="Barcode">
            <Input aria-label="Barcode" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="lagerortId"
            label="Standort"
            rules={[{ required: true, message: "Wähl einen Standort." }]}
          >
            <Select<string, LagerortOption>
              aria-label="Standort"
              // DRK-309: wie an jedem anderen Standortfeld auch.
              options={lagerorte.map((lagerort) => ({
                value: lagerort.id,
                label: `${lagerort.name} · ${standortMeta(lagerort)}`,
              }))}
              virtual={false}
            />
          </Form.Item>
          <Form.Item name="fachLabel" label="Fach">
            <AutoComplete
              aria-label="Fach"
              options={(faecher[lagerortId ?? ""] ?? []).map((f) => ({ value: f }))}
              showSearch={vorschlagSuche(faecher[lagerortId ?? ""] ?? [])}
            />
          </Form.Item>
          <Form.Item name="streifenLot" label="Streifen-Lot">
            <Input aria-label="Streifen-Lot" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="level1Label"
            label="Level 1 — Bezeichnung"
            rules={[
              { required: true, whitespace: true, message: "Die Bezeichnung für Level 1 fehlt." },
            ]}
          >
            <Input aria-label="Level-1-Bezeichnung" autoComplete="off" />
          </Form.Item>
          <Form.Item name="level1Min" label="Level 1 — von">
            <InputNumber
              aria-label="Level-1-Untergrenze"
              min={0}
              max={9999}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item name="level1Max" label="Level 1 — bis">
            <InputNumber
              aria-label="Level-1-Obergrenze"
              min={0}
              max={9999}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item
            name="level2Label"
            label="Level 2 — Bezeichnung"
            rules={[
              { required: true, whitespace: true, message: "Die Bezeichnung für Level 2 fehlt." },
            ]}
          >
            <Input aria-label="Level-2-Bezeichnung" autoComplete="off" />
          </Form.Item>
          <Form.Item name="level2Min" label="Level 2 — von">
            <InputNumber
              aria-label="Level-2-Untergrenze"
              min={0}
              max={9999}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item name="level2Max" label="Level 2 — bis">
            <InputNumber
              aria-label="Level-2-Obergrenze"
              min={0}
              max={9999}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
