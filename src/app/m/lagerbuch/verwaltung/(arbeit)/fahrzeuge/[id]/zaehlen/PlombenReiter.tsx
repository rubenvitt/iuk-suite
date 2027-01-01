"use client";

/**
 * DER REITER „Plomben" (Spec 6.5, 6.12.3) — die aktiven Plomben der Einheit,
 * je eine Eingabe für die neue Nummer; „Plombe anlegen" wirkt sofort.
 *
 * IDA-457: die neue Nummer ist immer frei. Bis dahin war sie gesperrt, solange
 * das Fach der Plombe nicht ganz gezählt war — die Plombe bezeugte ihr Fach.
 * Seitdem deckt sie nichts ab (`_lib/plombe.ts`); das Fach sagt nur, wo sie sitzt.
 */

import { useState } from "react";
import { Alert, Button, Form, Input, Modal, Select } from "antd";
import { plombeAnlegen } from "../../../../../_actions/plomben";
import type { VerwaltungscheckDaten } from "../../../../../_lib/lesepfade/verwaltungscheck";
import type { ZaehlZustand } from "../../../../../_lib/verwaltungscheck";
import { Chip } from "../../../../../_ui/Chip";
import { Ikone } from "../../../../../_ui/ikonen";
import type { ReiterProps } from "./reiter";
import { useSofort } from "./useSofort";
import k from "./zaehlen.module.css";
import { loescheMarkierung } from "../../../../../_ui/feldFehler";

function mitNummer(z: ZaehlZustand, plombeId: string, nummer: string): ZaehlZustand {
  const plomben = { ...z.plomben };
  // Leer heißt unverändert (Spec 6.5) — dann gehört der Schlüssel nicht in den Entwurf.
  if (nummer === "") delete plomben[plombeId];
  else plomben[plombeId] = nummer;
  return { ...z, plomben };
}

export function PlombenReiter({ daten, zustand, aendere, gesperrt }: ReiterProps) {
  return (
    <div className={k.liste}>
      <div className={k.kopfzeile}>
        <PlombeAnlegen daten={daten} gesperrt={gesperrt} />
      </div>
      {daten.plomben.length === 0 ? (
        <p className={k.hinweis} data-rolle="plomben-leer">Noch keine Plombe angelegt.</p>
      ) : daten.plomben.map((pl) => {
        return (
          <div key={pl.id} className={k.karte} data-rolle="plombe" data-plombe={pl.id}>
            <div className={k.name}>{pl.bezeichnung}</div>
            <p className={k.merkmale}>
              <span>{pl.fachLabel === null ? "kein Fach" : `Fach ${pl.fachLabel}`}</span>
              {pl.gesetzt ? <Chip ton="ok">{pl.gesetzt}</Chip> : <Chip ton="gelb">steht nicht</Chip>}
            </p>
            <Input
              aria-label={`Neue Nummer ${pl.bezeichnung}`}
              placeholder="Neue Nummer"
              maxLength={64}
              autoComplete="off"
              disabled={gesperrt}
              value={zustand.plomben[pl.id] ?? ""}
              onChange={(e) => {
                const nummer = e.target.value;
                aendere((z) => mitNummer(z, pl.id, nummer));
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

type AnlegenWerte = { bezeichnung?: string; fachLabel?: string };

/**
 * „Plombe anlegen" — sofort über `plombeAnlegen` (Stammdaten, Spec 6.5).
 * Das Fach kommt aus den Fächern des Solls und sagt, wo die Plombe sitzt
 * (wie im `PlombenEditor` des Fahrzeugblatts).
 */
function PlombeAnlegen({ daten, gesperrt }: { daten: VerwaltungscheckDaten; gesperrt: boolean }) {
  const [form] = Form.useForm<AnlegenWerte>();
  const [offen, setOffen] = useState(false);
  const sofort = useSofort("Die Plombe konnte nicht angelegt werden. Versuch es bitte noch einmal.", form);
  const faecher = [...new Set(daten.positionen.flatMap((p) => (p.fachLabel === null ? [] : [p.fachLabel])))];

  function schliessen() {
    if (sofort.laeuft) return;
    form.resetFields();
    sofort.setFehler(null);
    setOffen(false);
  }

  function anlegen(w: AnlegenWerte) {
    void sofort.ausfuehren(
      () => plombeAnlegen({
        lagerortId: daten.fahrzeug.id, bezeichnung: w.bezeichnung?.trim() ?? "", fachLabel: w.fachLabel ?? null,
      }),
      () => { form.resetFields(); setOffen(false); },
    );
  }

  return (
    <>
      <Button icon={<Ikone name="plus" groesse={16} />} disabled={gesperrt} onClick={() => setOffen(true)}>
        Plombe anlegen
      </Button>
      <Modal
        open={offen}
        title="Plombe anlegen"
        okText="Anlegen"
        cancelText="Abbrechen"
        confirmLoading={sofort.laeuft}
        onOk={() => form.submit()}
        onCancel={schliessen}
        destroyOnHidden
      >
        <Form<AnlegenWerte> form={form}
          onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
          layout="vertical" onFinish={anlegen} disabled={sofort.laeuft}>
          <Form.Item
            name="bezeichnung"
            label="Bezeichnung"
            rules={[{ required: true, whitespace: true, message: "Die Bezeichnung fehlt." }]}
          >
            <Input aria-label="Bezeichnung" placeholder="Behälter, z. B. Medizinkoffer" maxLength={120} />
          </Form.Item>
          <Form.Item name="fachLabel" label="Fach">
            <Select
              aria-label="Fach"
              popupMatchSelectWidth={false}
              allowClear
              placeholder="Kein Fach"
              options={faecher.map((f) => ({ value: f, label: `Fach ${f}` }))}
            />
          </Form.Item>
        </Form>
        {sofort.fehler ? <Alert type="warning" showIcon={false} title={sofort.fehler} /> : null}
      </Modal>
    </>
  );
}
