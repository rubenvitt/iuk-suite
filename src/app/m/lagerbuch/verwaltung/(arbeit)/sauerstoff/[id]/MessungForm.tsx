"use client";

import { useRef, useState, useTransition } from "react";
import { Alert, Button, Form, Input, InputNumber } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { messungErfassen } from "../../../../_actions/sauerstoff";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";
import { EntwurfZeile } from "../../../../_ui/EntwurfZeile";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

const MESSUNG_FEHLER = "Die Messung konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

type MessungWerte = {
  druckBar: number;
  kommentar?: string;
};

const FORM_FELDER = new Set<keyof MessungWerte>(["druckBar", "kommentar"]);

export function MessungForm({ flascheId }: { flascheId: string }) {
  const [form] = Form.useForm<MessungWerte>();
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, startTransition] = useTransition();
  const laufendRef = useRef(false);
  // IDA-358: Druck und Kommentar ueberstehen ein Neuladen; geloescht wird der
  // Entwurf erst nach bestaetigtem Erfolg (`verwerfen` setzt dabei zurueck).
  const entwurf = useFormEntwurf(form, `lagerbuch:o2-messung:${flascheId}`);

  function absenden(werte: MessungWerte): void {
    if (laufendRef.current) return;
    laufendRef.current = true;
    setFehler(null);
    setMeldung(null);
    form.setFields(Array.from(FORM_FELDER, (name) => ({ name, errors: [] })));
    startTransition(async () => {
      try {
        const ergebnis = await messungErfassen({
          flascheId,
          druckBar: werte.druckBar,
          kommentar: werte.kommentar?.trim() || undefined,
        });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        entwurf.verwerfen();
        setMeldung("Messung erfasst.");
      } catch {
        setFehler(MESSUNG_FEHLER);
      } finally {
        laufendRef.current = false;
      }
    });
  }

  return (
    <>
      <EntwurfZeile entwurf={entwurf} />
      <Form<MessungWerte>
        form={form}
        layout="inline"
        disabled={laeuft}
        onFinish={absenden}
        onValuesChange={(geaendert, alle) => {
          loescheMarkierung(form, geaendert);
          entwurf.onValuesChange(geaendert, alle);
        }}
      >
        <Form.Item
          name="druckBar"
          label="Druck (bar)"
          rules={[{ required: true, message: "Der Druck fehlt." }]}
        >
          <InputNumber<number>
            min={0}
            precision={0}
            aria-label="Druck (bar)"
          />
        </Form.Item>
        <Form.Item name="kommentar" label="Kommentar" style={{ maxWidth: "100%" }}>
          <Input
            aria-label="Kommentar"
            placeholder="optional"
            style={{ width: 220, maxWidth: "100%" }}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={laeuft}>
          Messung speichern
        </Button>
        {meldung ? (
          <Alert
            type="success"
            showIcon={false}
            title={meldung}
            style={{ marginInlineStart: SPACE.md }}
          />
        ) : null}
        {fehler ? (
          <Alert
            type="warning"
            showIcon={false}
            title={fehler}
            style={{ marginInlineStart: SPACE.md }}
          />
        ) : null}
      </Form>
    </>
  );
}
