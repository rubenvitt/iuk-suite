import type { ReactNode } from "react";
import type { Statuston } from "@/core/status/Statuschip";
import type { AmpelTon } from "../_lib/format";
import { Ikone, type IkonName } from "./ikonen";

/**
 * EIN ZUSTAND IN DER VERWALTUNG IST TEXT, KEINE PLAKETTE (IDA-538). Bis hier trug jede Zeile bunte
 * Pillen; wo alles leuchtet, fällt nichts auf. Rot bleibt, was abgelaufen ist oder fehlt, und es steht
 * als Wort da. Der Helferweg hat eigene Chips (`helfer.module.css`).
 *
 * `title` trägt im Journal die rohe Kennung der Quelle (`_db/quelle.ts`).
 */
export const TON: Readonly<Record<AmpelTon, Statuston>> = {
  ok: "ok",
  gelb: "warnung",
  rot: "fehler",
  grau: "neutral",
};

const FARBE: Readonly<Record<AmpelTon, string | undefined>> = {
  ok: undefined, gelb: undefined, grau: "var(--lb-stahl)", rot: "var(--lb-ampel-rot-text)",
};

export function Chip({ ton, zeichen, title, children }: {
  ton: AmpelTon; zeichen?: IkonName; title?: string; children: ReactNode;
}) {
  return (
    <span data-statuschip={TON[ton]} title={title} style={{ color: FARBE[ton], fontWeight: ton === "rot" ? 600 : undefined }}>
      {zeichen && ton === "rot" ? <span aria-hidden="true" style={{ marginInlineEnd: 4, verticalAlign: "-2px" }}><Ikone name={zeichen} groesse={14} /></span> : null}
      {children}
    </span>
  );
}
