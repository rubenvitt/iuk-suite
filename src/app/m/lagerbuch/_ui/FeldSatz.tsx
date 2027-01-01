import { SCHRIFT } from "../_lib/schrift";

/** Der Fehlersatz unter einem Feld, das nicht in einem antd-Formular steht (`useFeldMarkierung`). */
export function FeldSatz({ id, satz }: { id: string; satz?: string }) {
  return satz ? (
    <span id={id} data-rolle="feldfehler" style={{ ...SCHRIFT.neben, color: "var(--lb-ampel-rot-text)" }}>
      {satz}
    </span>
  ) : null;
}
