"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Modal } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { verschiebe } from "../_lib/reihenfolge";
import { SCHRIFT } from "../_lib/schrift";
import { Ikone } from "./ikonen";

export type ReihenfolgeEintrag = { id: string; name: string; neben?: string };

/**
 * IDA-476 — EINE LISTE VON HAND ORDNEN: der Inhalt eines Fachs (Vorlage, Soll einer Einheit) und die
 * Fächer eines Fachplans.
 *
 * Pfeile statt Ziehen: am Telefon und mit der Tastatur geht ein Pfeil sicher, ein Ziehen in einer
 * Liste, die selbst scrollt, nicht (Falle 11 sieht es nicht einmal im Test). Die Zeilen tragen ihre
 * ID als `key`; so wandert der gedrückte Knopf mit seiner Zeile, und der Fokus bleibt darauf.
 *
 * Gespeichert wird erst mit „Speichern", immer die ganze Liste (`_lib/reihenfolge.ts`).
 */
export function ReihenfolgeDialog({
  offen,
  titel,
  eintraege,
  onSpeichern,
  onSchliessen,
}: {
  offen: boolean;
  titel: string;
  eintraege: ReihenfolgeEintrag[];
  /** Liefert den Fehlersatz oder `null` bei Erfolg. */
  onSpeichern: (ids: string[]) => Promise<string | null>;
  onSchliessen: () => void;
}) {
  return (
    <Modal
      open={offen}
      title={titel}
      footer={null}
      onCancel={onSchliessen}
      destroyOnHidden
    >
      {offen ? <Liste eintraege={eintraege} onSpeichern={onSpeichern} onSchliessen={onSchliessen} /> : null}
    </Modal>
  );
}

function Liste({
  eintraege,
  onSpeichern,
  onSchliessen,
}: {
  eintraege: ReihenfolgeEintrag[];
  onSpeichern: (ids: string[]) => Promise<string | null>;
  onSchliessen: () => void;
}) {
  const [folge, setFolge] = useState(eintraege);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const geaendert = folge.some((e, i) => e.id !== eintraege[i]?.id);

  function speichern(): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await onSpeichern(folge.map((e) => e.id));
      if (ergebnis) setFehler(ergebnis);
      else onSchliessen();
    });
  }

  return (
    <div style={{ display: "grid", gap: SPACE.md }}>
      <ol data-rolle="reihenfolge" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {folge.map((eintrag, i) => (
          <li
            key={eintrag.id}
            data-rolle="reihenfolge-zeile"
            style={{
              display: "grid",
              gridTemplateColumns: "2.5ch minmax(0, 1fr) auto",
              alignItems: "center",
              gap: SPACE.sm,
              paddingBlock: SPACE.xs,
              borderBlockStart: i === 0 ? undefined : "1px solid var(--iuk-linie)",
            }}
          >
            <span style={{ ...SCHRIFT.mono, ...SCHRIFT.neben }}>{i + 1}</span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {eintrag.name}
              {eintrag.neben ? <span style={{ ...SCHRIFT.neben, display: "block" }}>{eintrag.neben}</span> : null}
            </span>
            <span style={{ display: "flex", gap: SPACE.xs }}>
              <Button
                aria-label={`${eintrag.name} nach oben`}
                icon={<Ikone name="nach-oben" groesse={16} />}
                disabled={i === 0 || laeuft}
                onClick={() => setFolge((f) => verschiebe(f, i, -1))}
              />
              <Button
                aria-label={`${eintrag.name} nach unten`}
                icon={<Ikone name="nach-unten" groesse={16} />}
                disabled={i === folge.length - 1 || laeuft}
                onClick={() => setFolge((f) => verschiebe(f, i, 1))}
              />
            </span>
          </li>
        ))}
      </ol>
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      <div style={{ display: "flex", gap: SPACE.sm, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <Button onClick={onSchliessen} disabled={laeuft}>Abbrechen</Button>
        <Button type="primary" loading={laeuft} disabled={!geaendert} onClick={speichern}>Speichern</Button>
      </div>
    </div>
  );
}
