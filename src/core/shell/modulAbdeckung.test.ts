import { describe, it, expect, afterEach, vi } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { adminGroupsFor } from "@/core/groups";
import { MODULES, requiredGroupsFor } from "@/core/registry";
import { modulEintraege } from "@/core/shell/launcherEintraege";

/**
 * JEDES MODUL STEHT IM APP-UMSCHALTER — oder hier, mit Grund.
 *
 * Ein neues Modul unter `src/app/m/` braucht einen Eintrag in `MODULES` mit `showInSwitcher: true`
 * und einen Bereich in `APP_BEREICHE` (geprüft in `launcherAuswahl.test.ts`), sonst fehlt es in „Alle Apps & Dienste“, im App-Umschalter
 * und auf der Portal-Startseite. Wer ein Modul bewusst herausnimmt, trägt es hier ein.
 */
const NICHT_IM_UMSCHALTER: Record<string, string> = {
  mcp: "keine Seiten, nur der Endpunkt für MCP-Werkzeuge",
  beta: "Testmodul für e2e",
  kioskdemo: "Testmodul für e2e",
};

const MODUL_DIR = join(process.cwd(), "src/app/m");

afterEach(() => vi.unstubAllEnvs());

describe("Modulabdeckung des App-Umschalters", () => {
  const ordner = readdirSync(MODUL_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("("))
    .map((e) => e.name);

  it("jeder Ordner unter src/app/m ist ein registriertes Modul", () => {
    const keys = new Set(MODULES.map((m) => m.key));
    expect(ordner.filter((o) => !keys.has(o))).toEqual([]);
  });

  it("jedes Modul steht im Umschalter oder ist begründet ausgenommen", () => {
    const fehlt = MODULES.filter((m) => !m.showInSwitcher && !(m.key in NICHT_IM_UMSCHALTER)).map((m) => m.key);
    expect(fehlt).toEqual([]);
    const unnoetig = MODULES.filter((m) => m.showInSwitcher && m.key in NICHT_IM_UMSCHALTER).map((m) => m.key);
    expect(unnoetig).toEqual([]);
  });

  it("mit allen Gruppen erscheint jedes Umschalter-Modul als Eintrag", () => {
    vi.stubEnv("PORT", "3000");
    const alleGruppen = [...new Set(MODULES.flatMap((m) => [...requiredGroupsFor(m), ...adminGroupsFor(m)]))];
    const sichtbar = new Set(modulEintraege(alleGruppen).map((e) => e.key));
    const fehlt = MODULES.filter((m) => m.showInSwitcher && !sichtbar.has(m.key)).map((m) => m.key);
    expect(fehlt).toEqual([]);
  });
});
