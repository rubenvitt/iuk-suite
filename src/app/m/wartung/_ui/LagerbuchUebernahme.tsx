"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Checkbox, Form, Modal, Radio, Select } from "antd";
import { lagerbuchUebernehmenAction } from "../_actions/verwaltung";
import type { Ergebnis } from "../_lib/typen";
import { NICHT_GESPEICHERT } from "./useAktion";
import { OrtText } from "./teile";
import s from "./wartung.module.css";

/** Ein Gerät des Lagerbuchs, das noch keine Akte hat (`_lib/lagerbuch.ts`, `uebernehmbare`). */
export interface UebernehmbaresGeraet {
  id: string;
  name: string;
  ortArt: "lager" | "fahrzeug";
  ort: string;
  fach: string;
}

/**
 * IDA-477, der „Haken“: Geräte des Lagerbuchs, die keine Medizingeräte sind, als Akten übernehmen. Danach führt
 * das Lagerbuch Name, Ort und Fach; Gruppe und Art wählt man hier einmal für alle markierten.
 */
export function LagerbuchUebernahme({
  geraete, gruppen, arten, gewaehlt, onSchliessen,
}: {
  geraete: UebernehmbaresGeraet[];
  gruppen: { id: string; name: string }[];
  arten: { id: string; einzahl: string }[];
  gewaehlt: string | null;
  onSchliessen: () => void;
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [ids, setIds] = useState<string[]>([]);
  const [gruppeId, setGruppeId] = useState(gewaehlt ?? gruppen[0]?.id ?? "");
  const [artId, setArtId] = useState<string | undefined>(undefined);
  const [fehler, setFehler] = useState<Record<string, string>>({});
  const [laeuft, starte] = useTransition();
  const sperre = useRef(false);
  const feld = (f: string) => (fehler[f] ? { validateStatus: "error" as const, help: fehler[f] } : {});

  const uebernehmen = () => {
    if (sperre.current || !artId) return;
    sperre.current = true;
    starte(async () => {
      try {
        const r: Ergebnis = await lagerbuchUebernehmenAction({ ids, gruppeId, artId });
        if (r.ok) {
          message.success(ids.length === 1 ? "Gerät übernommen." : `${ids.length} Geräte übernommen.`);
          onSchliessen();
          router.refresh();
        } else {
          setFehler(r.feldFehler ?? {});
          if (!r.feldFehler) message.error(r.fehler);
        }
      } catch {
        message.error(NICHT_GESPEICHERT);
      } finally {
        sperre.current = false;
      }
    });
  };

  return (
    <Modal
      open
      title="Aus dem Lagerbuch"
      okText="Übernehmen"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      okButtonProps={{ disabled: ids.length === 0 || !artId || !gruppeId }}
      onCancel={onSchliessen}
      onOk={uebernehmen}
      destroyOnHidden
    >
      <Form layout="vertical" component="div">
        {gruppen.length > 1 && (
          <Form.Item label="Gruppe" {...feld("gruppeId")}>
            <Radio.Group value={gruppeId} onChange={(e) => setGruppeId(e.target.value)} options={gruppen.map((g) => ({ value: g.id, label: g.name }))} />
          </Form.Item>
        )}
        <Form.Item label="Geräteart" htmlFor="gw-lb-art" {...feld("artId")}>
          <Select id="gw-lb-art" value={artId} onChange={setArtId} options={arten.map((a) => ({ value: a.id, label: a.einzahl }))} />
        </Form.Item>
        <Form.Item label="Geräte" {...feld("ids")}>
          <Checkbox.Group value={ids} onChange={(v) => setIds(v as string[])} style={{ display: "grid", gap: 8 }}>
            {geraete.map((g) => (
              <Checkbox key={g.id} value={g.id} data-lagerbuch={g.id}>
                <span>{g.name}</span>
                <div className={s.neben}><OrtText ortArt={g.ortArt} ort={g.ort} fach={g.fach} /></div>
              </Checkbox>
            ))}
          </Checkbox.Group>
        </Form.Item>
      </Form>
    </Modal>
  );
}
