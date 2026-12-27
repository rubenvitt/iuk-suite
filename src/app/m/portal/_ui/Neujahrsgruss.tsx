import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";

/**
 * Kleiner Gruß zum Jahreswechsel über den Diensten — eine Zeile Text, kein Bedienelement, keine
 * Animation. Ob er dran ist, entscheidet die Seite (`neujahrsJahr`). Reine Server Component, kein antd.
 */
export function Neujahrsgruss({ jahr }: { jahr: number }) {
  return (
    <p data-testid="portal-neujahr" style={{ ...SCHRIFT.neben, color: "var(--iuk-gedaempft)", marginBlock: `0 ${SPACE.lg}px` }}>
      🎆 Ein gutes neues Jahr {jahr}!
    </p>
  );
}
