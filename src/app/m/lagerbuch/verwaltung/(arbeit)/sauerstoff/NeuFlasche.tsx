"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, InputNumber, Modal, Select } from "antd";
import { flascheSpeichern } from "../../../_actions/sauerstoff";
import { standortMeta } from "../../../_lib/konstanten";
import type { LagerortOption as Lagerort } from "../../../_lib/lesepfade/bz";
import {
  wechselGrenzeBar,
  O2_WECHSEL_MAX_PROZENT,
  O2_WECHSEL_MIN_PROZENT,
  O2_WECHSEL_VORGABE_PROZENT,
} from "../../../_lib/domain/o2";
import { Ikone } from "../../../_ui/ikonen";
import { EntwurfZeile } from "../../../_ui/EntwurfZeile";
import { FachFeld } from "../../../_ui/FachFeld";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";

type Werte = {
  name: string;
  lagerortId: string;
  groesseLiter?: number;
  nennfuelldruckBar: number;
  wechselAbProzent: number;
  fachLabel?: string;
};

const FORM_FELDER = new Set<keyof Werte>([
  "name", "lagerortId", "groesseLiter", "nennfuelldruckBar", "wechselAbProzent", "fachLabel",
]);

function istFormFeld(name: string): name is keyof Werte {
  return FORM_FELDER.has(name as keyof Werte);
}

type LagerortOption = {
  label: string;
  value: string;
};

/** Das Select filtert sichtbar nach seiner Beschriftung, nicht nach der ID. */
export function lagerortFilter(eingabe: string, option?: LagerortOption): boolean {
  return String(option?.label ?? "")
    .toLocaleLowerCase("de-DE")
    .includes(eingabe.trim().toLocaleLowerCase("de-DE"));
}

export function NeuFlasche({
  lagerorte,
  vorgabeLagerortId,
  ausloeser = "primaer",
}: {
  lagerorte: Lagerort[];
  /** Wie bei `NeuGeraet`: belegt den Standort vor, eigener Entwurfsschlüssel je Ort. */
  vorgabeLagerortId?: string;
  /** `neutral`: ein einfacher Knopf statt der Primäraktion. */
  ausloeser?: "primaer" | "neutral";
}) {
  const vorgabeOrt = vorgabeLagerortId && lagerorte.some((o) => o.id === vorgabeLagerortId)
    ? vorgabeLagerortId
    : undefined;
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<Werte>();
  // IDA-358: die Eingaben ueberstehen ein Neuladen; liegt ein Entwurf, steht
  // der Dialog danach gleich wieder offen — sonst saehe ihn niemand.
  const entwurf = useFormEntwurf(
    form,
    vorgabeLagerortId ? `lagerbuch:neu-flasche:${vorgabeLagerortId}` : "lagerbuch:neu-flasche",
  );
  const router = useRouter();
  /**
   * ⚠️ DIE BAR-ZAHL WIRD BEI JEDER EINGABE NEU GERECHNET, nicht einmal beim
   * Öffnen (DRK-308). Sie hängt an BEIDEN Feldern — wer den Nennfülldruck von
   * 200 auf 300 stellt, ändert damit auch, was „25 %" in bar bedeutet. Ein
   * einmal gerechneter Wert wäre beim Öffnen richtig und danach still falsch,
   * und genau diese Zahl liest jemand später am Manometer ab.
   */
  const nenn = Form.useWatch("nennfuelldruckBar", form);
  const prozent = Form.useWatch("wechselAbProzent", form);
  const lagerortId = Form.useWatch("lagerortId", form);

  const oeffnen = () => {
    setFehler(null);
    form.setFields([]);
    setOffen(true);
  };

  const schliessen = () => {
    setFehler(null);
    setOffen(false);
    entwurf.verwerfen();
  };

  const speichern = (werte: Werte) => {
    setFehler(null);
    start(async () => {
      try {
        const ergebnis = await flascheSpeichern({ ...werte, fachLabel: werte.fachLabel?.trim() || undefined });
        if (!ergebnis.ok) {
          if (ergebnis.feldFehler) {
            form.setFields(Object.entries(ergebnis.feldFehler)
              .filter((eintrag): eintrag is [keyof Werte, string] => istFormFeld(eintrag[0]))
              .map(([name, text]) => ({ name, errors: [text] })));
          }
          setFehler(ergebnis.fehler);
          return;
        }
        schliessen();
        router.refresh();
      } catch {
        setFehler("Sauerstoffflasche konnte nicht angelegt werden.");
      }
    });
  };

  return (
    <>
      <Button
        type={ausloeser === "primaer" ? "primary" : "default"}
        icon={<Ikone name="plus" groesse={16} />}
        onClick={oeffnen}
      >
        Neue Sauerstoffflasche
      </Button>
      <Modal
        open={offen || entwurf.wiederhergestellt}
        title="Neue Sauerstoffflasche"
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
          initialValues={{ lagerortId: vorgabeOrt }}
          onFinish={speichern}
          onValuesChange={entwurf.onValuesChange}
          data-rolle="neue-o2-flasche"
        >
          <EntwurfZeile entwurf={entwurf} />
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, whitespace: true, message: "Name angeben" }]}
          >
            <Input aria-label="Name der Sauerstoffflasche" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="lagerortId"
            label="Standort"
            rules={[{ required: true, message: "Standort wählen" }]}
          >
            <Select<string, LagerortOption>
              aria-label="Standort"
              showSearch
              filterOption={lagerortFilter}
              // DRK-309: eine Flasche hängt an einer Einheit wie ein Gerät.
              options={lagerorte.map((lagerort) => ({
                value: lagerort.id,
                label: `${lagerort.name} · ${standortMeta(lagerort)}`,
              }))}
              virtual={false}
            />
          </Form.Item>
          <FachFeld lagerorte={lagerorte} lagerortId={lagerortId} wo="die Flasche" />
          <Form.Item name="groesseLiter" label="Größe in Litern (optional)">
            <InputNumber
              aria-label="Größe in Litern"
              min={1}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item
            name="nennfuelldruckBar"
            label="Nennfülldruck in bar"
            rules={[
              { required: true, message: "Nennfülldruck angeben" },
              { type: "number", min: 1, message: "Nennfülldruck muss größer als 0 sein" },
            ]}
          >
            <InputNumber
              aria-label="Nennfülldruck in bar"
              min={1}
              precision={0}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item
            name="wechselAbProzent"
            label="Wechselhinweis ab (% vom Nennfülldruck)"
            initialValue={O2_WECHSEL_VORGABE_PROZENT}
            rules={[
              { required: true, message: "Grenzwert angeben" },
              {
                type: "number",
                min: O2_WECHSEL_MIN_PROZENT,
                max: O2_WECHSEL_MAX_PROZENT,
                message: `Zwischen ${O2_WECHSEL_MIN_PROZENT} und ${O2_WECHSEL_MAX_PROZENT} %`,
              },
            ]}
            extra={
              typeof nenn === "number" && nenn > 0 && typeof prozent === "number"
                ? `Der Hinweis erscheint ab ${wechselGrenzeBar(nenn, prozent)} bar und darunter.`
                : "Die Vorgabe sind 25 % — bei 200 bar Nennfülldruck sind das 50 bar."
            }
          >
            <InputNumber
              aria-label="Wechselhinweis ab Prozent vom Nennfülldruck"
              min={O2_WECHSEL_MIN_PROZENT}
              max={O2_WECHSEL_MAX_PROZENT}
              precision={0}
              // ⚠️ `suffix`, NICHT `addonAfter`: das ist in antd 6 abgekündigt
              // (Doku: „please use Space.Compact instead"). Es geht durch den
              // Typecheck und meldet sich nur in der Konsole — dieselbe Klasse wie
              // `width` auf `Drawer` (Falle 13).
              suffix="%"
              style={{ width: "100%" }}
            />
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
