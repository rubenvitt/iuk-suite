"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Checkbox, DatePicker, Form, Input, Modal } from "antd";
import type { Dayjs } from "dayjs";
import { geraetSpeichern } from "../../../_actions/geraete";
import type { LagerortOption as Lagerort } from "../../../_lib/lesepfade/bz";
import { HIORG_ID_MAX } from "../../../_lib/grenzen";
import { Ikone } from "../../../_ui/ikonen";
import { EntwurfZeile } from "../../../_ui/EntwurfZeile";
import { FachFeld } from "../../../_ui/FachFeld";
import { GERAET_KLASSEN, PillenFeld, standortWerte } from "../../../_ui/Pillen";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

type Werte = {
  typ: "medizin" | "objekt";
  name: string;
  barcode?: string;
  hiorgId?: string;
  lagerortId: string;
  anmerkung?: string;
  mtkFaellig?: Dayjs | null;
  beschreibung?: string;
  ablaufdatum?: Dayjs | null;
  selbsttest?: boolean;
  immerPruefen?: boolean;
  fachLabel?: string;
};

export function tag(datum: Dayjs | null | undefined): string | undefined {
  return datum ? datum.format("YYYY-MM-DD") : undefined;
}

export function NeuGeraet({
  lagerorte,
  vorgabeLagerortId,
}: {
  lagerorte: Lagerort[];
  /**
   * Verwaltungscheck: „Gerät hier anlegen" am Fahrzeugblatt belegt den Standort
   * vor. Ein Id, den es in `lagerorte` nicht gibt, bleibt unbeachtet (sonst
   * zeigte das Select die rohe Id). Der Entwurf bekommt einen eigenen
   * Schlüssel je Ort, damit zwei Blätter sich nicht überschreiben.
   */
  vorgabeLagerortId?: string;
}) {
  const vorgabeOrt = vorgabeLagerortId && lagerorte.some((o) => o.id === vorgabeLagerortId)
    ? vorgabeLagerortId
    : undefined;
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const submitLaeuft = useRef(false);
  const [form] = Form.useForm<Werte>();
  // IDA-358: die Eingaben ueberstehen ein Neuladen; liegt ein Entwurf, steht
  // der Dialog danach gleich wieder offen — sonst saehe ihn niemand.
  const entwurf = useFormEntwurf(
    form,
    vorgabeLagerortId ? `lagerbuch:neu-geraet:${vorgabeLagerortId}` : "lagerbuch:neu-geraet",
  );
  const router = useRouter();
  const typ = Form.useWatch("typ", form) ?? "medizin";
  const lagerortId = Form.useWatch("lagerortId", form);

  function oeffnen(): void {
    setFehler(null);
    entwurf.verwerfen();
    setOffen(true);
  }

  function schliessen(): void {
    if (submitLaeuft.current) return;
    setFehler(null);
    setOffen(false);
    entwurf.verwerfen();
  }

  function speichern(werte: Werte): void {
    if (submitLaeuft.current) return;
    submitLaeuft.current = true;
    setLaeuft(true);
    setFehler(null);

    void (async () => {
      try {
        const gemeinsam = {
          typ: werte.typ,
          name: werte.name,
          barcode: werte.barcode?.trim() || undefined,
          hiorgId: werte.hiorgId?.trim() || undefined,
          lagerortId: werte.lagerortId,
          anmerkung: werte.anmerkung?.trim() || undefined,
          selbsttest: werte.selbsttest === true,
          immerPruefen: werte.immerPruefen === true,
          // IDA-441: Pflicht auf einer Einheit; im Lager gibt es das Feld nicht.
          fachLabel: werte.fachLabel?.trim() || undefined,
        };
        const payload = werte.typ === "medizin"
          ? { ...gemeinsam, mtkFaellig: tag(werte.mtkFaellig) }
          : {
              ...gemeinsam,
              beschreibung: werte.beschreibung?.trim() || undefined,
              ablaufdatum: tag(werte.ablaufdatum),
            };
        const ergebnis = await geraetSpeichern(payload);
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        setOffen(false);
        entwurf.verwerfen();
        router.refresh();
      } catch {
        setFehler("Das Gerät konnte nicht angelegt werden. Versuch es bitte noch einmal.");
      } finally {
        submitLaeuft.current = false;
        setLaeuft(false);
      }
    })();
  }

  return (
    <>
      <Button
        icon={<Ikone name="plus" groesse={16} />}
        onClick={oeffnen}
      >
        Neues Gerät
      </Button>
      <Modal
        open={offen || entwurf.wiederhergestellt}
        title="Neues Gerät"
        okText="Gerät anlegen"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        okButtonProps={{ disabled: laeuft }}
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
          initialValues={{ typ: "medizin", lagerortId: vorgabeOrt }}
          onFinish={speichern}
          onValuesChange={(geaendert, alle) => {
        loescheMarkierung(form, geaendert);
        entwurf.onValuesChange(geaendert, alle);
      }}
          data-rolle="neues-geraet"
        >
          <EntwurfZeile entwurf={entwurf} />
          <Form.Item
            name="typ"
            label="Klasse"
            rules={[{ required: true, message: "Wähl die Klasse des Geräts." }]}
          >
            <PillenFeld name="Klasse" werte={GERAET_KLASSEN} />
          </Form.Item>
          <Form.Item
            name="name"
            label="Bezeichnung"
            rules={[{ required: true, whitespace: true, message: "Die Bezeichnung fehlt." }]}
          >
            <Input placeholder="z. B. Corpuls C3" autoComplete="off" />
          </Form.Item>
          <Form.Item name="barcode" label="Barcode">
            <Input placeholder="Barcode / Seriennummer" autoComplete="off" />
          </Form.Item>
          <Form.Item name="hiorgId" label="HiOrg-ID">
            <Input aria-label="HiOrg-ID" placeholder="z. B. 123K12345" maxLength={HIORG_ID_MAX} autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="lagerortId"
            label="Standort"
            rules={[{ required: true, message: "Wähl einen Standort." }]}
          >
            <PillenFeld name="Standort" werte={standortWerte(lagerorte)} />
          </Form.Item>
          <FachFeld lagerorte={lagerorte} lagerortId={lagerortId} />
          {typ === "medizin" ? (
            <Form.Item name="mtkFaellig" label="Nächste MTK">
              <DatePicker
                popupAlign={WAEHLER_IM_BILD}
                aria-label="Nächste MTK"
                format="YYYY-MM-DD"
                allowClear
                style={{ width: "100%" }}
              />
            </Form.Item>
          ) : (
            <>
              <Form.Item name="beschreibung" label="Beschreibung">
                <Input.TextArea
                  aria-label="Beschreibung"
                  placeholder="z. B. Spineboard mit Gurtspinne"
                  autoSize={{ minRows: 2, maxRows: 5 }}
                />
              </Form.Item>
              <Form.Item name="ablaufdatum" label="Ablaufdatum">
                <DatePicker
                  popupAlign={WAEHLER_IM_BILD}
                  aria-label="Ablaufdatum"
                  format="YYYY-MM-DD"
                  allowClear
                  style={{ width: "100%" }}
                />
              </Form.Item>
            </>
          )}
          <Form.Item name="anmerkung" label="Anmerkung">
            <Input.TextArea aria-label="Anmerkung" autoSize={{ minRows: 2, maxRows: 5 }} />
          </Form.Item>
          {/* IDA-411: z. B. corpuls C3 oder AED — der Check fragt dann „Selbsttest bestanden?“. */}
          <Form.Item name="selbsttest" valuePropName="checked">
            <Checkbox>Im Check nach dem Selbsttest fragen</Checkbox>
          </Form.Item>
          {/* IDA-447: sonst ist das Gerät im Kurzcheck im Wechsel dran, vier je Check. */}
          <Form.Item name="immerPruefen" valuePropName="checked">
            <Checkbox>Im Kurzcheck jedes Mal prüfen</Checkbox>
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
