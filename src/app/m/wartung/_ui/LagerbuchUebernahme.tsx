"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Checkbox, Form, Modal } from "antd";
import { lagerbuchUebernehmenAction } from "../_actions/verwaltung";
import type { Ergebnis } from "../_lib/typen";
import { NICHT_GESPEICHERT } from "./useAktion";
import { OrtText } from "./teile";
import { Chipwahl, PlanWahl, type ArtAuswahl } from "./auswahl";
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
 * das Lagerbuch Name, Ort und Fach; Gruppe und Wartungsplan wählt man hier einmal für alle markierten.
 */
export function LagerbuchUebernahme({
  geraete, gruppen, arten, gewaehlt, onSchliessen,
}: {
  geraete: UebernehmbaresGeraet[];
  gruppen: { id: string; name: string }[];
  arten: ArtAuswahl[];
  gewaehlt: string | null;
  onSchliessen: () => void;
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [ids, setIds] = useState<string[]>([]);
  const [gruppeId, setGruppeId] = useState(gewaehlt ?? gruppen[0]?.id ?? "");
  const [artId, setArtId] = useState<string | null>(null);
  const [fehler, setFehler] = useState<Record<string, string>>({});
  const [laeuft, starte] = useTransition();
  const sperre = useRef(false);
  const feld = (f: string) => (fehler[f] ? { validateStatus: "error" as const, help: fehler[f] } : {});

  const weg = (f: string) => setFehler((alt) => Object.fromEntries(Object.entries(alt).filter(([k]) => k !== f)));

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
          if (!r.feldFehler || Object.keys(r.feldFehler).some((k) => !["ids", "artId", ...(gruppen.length > 1 ? ["gruppeId"] : [])].includes(k))) message.error(r.fehler);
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
      width={640}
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
            <Chipwahl name="Gruppe" optionen={gruppen} wert={gruppeId} onChange={(g) => { setGruppeId(g); weg("gruppeId"); }} />
          </Form.Item>
        )}
        <Form.Item label="Geräte" {...feld("ids")}>
          <Checkbox.Group value={ids} onChange={(v) => { setIds(v as string[]); weg("ids"); }} style={{ display: "grid", gap: 8 }}>
            {geraete.map((g) => (
              <Checkbox key={g.id} value={g.id} data-lagerbuch={g.id}>
                <span>{g.name}</span>
                <div className={s.neben}><OrtText ortArt={g.ortArt} ort={g.ort} fach={g.fach} /></div>
              </Checkbox>
            ))}
          </Checkbox.Group>
        </Form.Item>
        <Form.Item label="Wartungsplan" {...feld("artId")}>
          <PlanWahl arten={arten} wert={artId} onChange={(a) => { setArtId(a); weg("artId"); }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
