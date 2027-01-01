"use client";

import { useState } from "react";
import { Checkbox, Form, Input, Modal, Radio } from "antd";
import { einsatzSetzenAction } from "../../_actions/technik";
import { EINSATZ_STATUS, EINSATZ_TEXT_FELD, EINSATZ_WORT, type EinsatzEingabe, type EinsatzStand, type EinsatzStatus } from "../../_lib/technik/typen";
import { feldHilfe, useAktion } from "../akte/useAktion";

const GROSS: Record<(typeof EINSATZ_STATUS)[number], string> = {
  einsatzbereit: "Einsatzbereit",
  eingeschraenkt: "Eingeschränkt",
  ungeklaert: "Ungeklärt",
  nicht_einsatzbereit: "Nicht einsatzbereit",
};

/**
 * „Einsatzbereitschaft ändern“ (IDA-490), aus Akte und Fahrzeugliste. Jede Person mit Zugang darf jeden
 * Status setzen; geprüft wird auf dem Server (`setzeEinsatz`), dessen Feldfehler stehen am Feld. Das Textfeld
 * erscheint nur, wo der Status einen Text trägt; die Bestätigung nur bei einer Freigabe aus „nicht
 * einsatzbereit“. `vorschlag` wählt den Status vor (Freigabe nach dem letzten Mangel). Der Name ist mit dem aus der Anmeldung vorbelegt.
 */
export function EinsatzDialog({ fahrzeugId, fahrzeugName, einsatz, name, vorschlag, schliessen }: {
  fahrzeugId: string; fahrzeugName: string; einsatz: EinsatzStand; name: string; vorschlag?: { status: EinsatzStatus; text: string | null }; schliessen: () => void;
}) {
  const [w, setW] = useState<EinsatzEingabe>({ status: (vorschlag ?? einsatz).status, text: (vorschlag ?? einsatz).text ?? "", name, bestaetigt: false });
  const { laeuft, feldFehler, fuehreAus } = useAktion(w, (feld) => `fz-einsatz-${feld}`);
  const feld = EINSATZ_TEXT_FELD[w.status];
  const freigabe = einsatz.status === "nicht_einsatzbereit" && w.status !== "nicht_einsatzbereit";

  return (
    <Modal
      open
      title={`Einsatzbereitschaft ändern: ${fahrzeugName}`}
      okText="Speichern"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      onCancel={schliessen}
      onOk={() => fuehreAus(() => einsatzSetzenAction(fahrzeugId, w), `${fahrzeugName}: ${EINSATZ_WORT[w.status]}.`, schliessen)}
      destroyOnHidden
    >
      <Form layout="vertical" component="div">
        <Form.Item label="Status" required {...feldHilfe(feldFehler, "status")}>
          <Radio.Group
            aria-label="Status"
            value={w.status}
            onChange={(e) => setW({ ...w, status: e.target.value, bestaetigt: false })}
            style={{ display: "grid", gap: 4 }}
            options={EINSATZ_STATUS.map((s) => ({ value: s, label: GROSS[s] }))}
          />
        </Form.Item>
        {feld && (
          <Form.Item label={feld.titel} htmlFor="fz-einsatz-text" required={feld.pflicht} {...feldHilfe(feldFehler, "text")}>
            <Input.TextArea id="fz-einsatz-text" rows={2} maxLength={300} value={w.text} onChange={(e) => setW({ ...w, text: e.target.value })} />
          </Form.Item>
        )}
        <Form.Item label="Name" htmlFor="fz-einsatz-name" required {...feldHilfe(feldFehler, "name")}>
          <Input id="fz-einsatz-name" maxLength={120} autoComplete="name" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} />
        </Form.Item>
        {freigabe && (
          <Form.Item required {...feldHilfe(feldFehler, "bestaetigt")}>
            <Checkbox id="fz-einsatz-bestaetigt" checked={w.bestaetigt} onChange={(e) => setW({ ...w, bestaetigt: e.target.checked })}>
              Ich gebe das Fahrzeug frei.
            </Checkbox>
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
