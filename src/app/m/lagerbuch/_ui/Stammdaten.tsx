"use client";

import { cloneElement, useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Alert, Button, Space } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { SCHRIFT } from "../_lib/schrift";
import { Abschnitt } from "./fachblatt/Liste";
import { FeldSatz } from "./FeldSatz";
import { fokusNachSpeichern, useFeldMarkierung } from "./feldFehler";

/** Die Angaben eines Geräts: direkt änderbar, ein Knopf zum Speichern (IDA-538). */
export function Stammdaten({ children, laeuft, gespeichert, onSpeichern, fehler }: {
  children: ReactNode;
  laeuft: boolean;
  gespeichert: boolean;
  onSpeichern: () => void;
  fehler: string | null;
}) {
  const formular = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fehler) return;
    fokusNachSpeichern(() => {
      formular.current?.querySelector<HTMLElement>("input[aria-invalid='true'], [data-ungueltig] button")?.focus();
    });
  }, [fehler]);

  return (
    <Abschnitt titel="Angaben">
      <form
        data-rolle="stammdaten-form"
        onSubmit={(ereignis) => {
          ereignis.preventDefault();
          onSpeichern();
        }}
        style={{ display: "grid", gap: SPACE.md }}
      >
        <div
          ref={formular}
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(210px, 100%), 1fr))", gap: SPACE.md }}
        >
          {children}
        </div>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} role="alert" /> : null}
        <Space wrap>
          <Button type="primary" htmlType="submit" loading={laeuft}>Speichern</Button>
          <span role="status">{gespeichert ? "Gespeichert" : ""}</span>
        </Space>
      </form>
    </Abschnitt>
  );
}

/** Ein Feld mit Namen und Fehlersatz. `breit`: eine Pillenwahl über die ganze Zeile. */
export function StammdatenEingabe({ label, fehler, breit = false, children }: {
  label: string;
  fehler?: string;
  breit?: boolean;
  children: ReactElement;
}) {
  const marke = useFeldMarkierung(fehler);
  const Huelle = breit ? "div" : "label";
  return (
    <div style={{ display: "grid", gap: SPACE.xs, alignContent: "start", ...(breit ? { gridColumn: "1 / -1" } : {}) }}>
      <Huelle style={{ display: "grid", gap: SPACE.xs }}>
        <span style={SCHRIFT.feldname}>{label}</span>
        {cloneElement(children, marke.eingabe)}
      </Huelle>
      <FeldSatz {...marke} />
    </div>
  );
}
