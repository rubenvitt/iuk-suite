// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dayjs from "dayjs";
import { afterEach, describe, expect, it } from "vitest";

import { mount, unmount } from "@/app/m/qr/_lib/test-dom";
import { ausWanduhr, setzeAktiveZeitzone, STANDARD_ZEITZONE } from "@/core/zeit";
import { alsDayjs, ausDayjs } from "./datum";
import { Zeitfelder } from "./Zeitfelder";

/**
 * ZEITFELDER (IDA-418): Beginn und Ende je als Datum und Uhrzeit, Werte in Millisekunden der
 * SUITE-ZONE — nicht der Zone des Browsers. Herkunft Schichtplanung, mitbenutzt von `veranstaltungen`.
 */

afterEach(async () => {
  await unmount();
  setzeAktiveZeitzone(STANDARD_ZEITZONE);
  delete document.documentElement.dataset.zeitzone;
});

const feld = (label: string) => {
  const el = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!el) throw new Error(`kein Feld „${label}“`);
  return el;
};

describe("Brücke Dayjs ↔ Suite-Zone", () => {
  it("ein Dayjs ist nur Wanduhr: dieselben Ziffern, egal welche Suite-Zone gilt", () => {
    for (const zone of ["Europe/Berlin", "UTC", "America/New_York"]) {
      setzeAktiveZeitzone(zone);
      const ms = ausWanduhr({ jahr: 2026, monat: 11, tag: 14, stunde: 8, minute: 0 });
      expect(alsDayjs(ms).format("DD.MM.YYYY HH:mm")).toBe("14.11.2026 08:00");
      expect(ausDayjs(dayjs(new Date(2026, 10, 14, 8, 0)))).toBe(ms);
    }
  });
});

describe("Zeitfelder", () => {
  it("zeigt Beginn und Ende in der Suite-Zone", async () => {
    document.documentElement.dataset.zeitzone = "Europe/Berlin";
    await mount(<Zeitfelder wert={{ von: Date.UTC(2026, 10, 14, 7), bis: Date.UTC(2026, 10, 14, 15) }} onChange={() => {}} />);
    expect(feld("Beginn Datum").value).toBe("14.11.2026");
    expect(feld("Beginn Uhrzeit").value).toBe("08:00");
    expect(feld("Ende Datum").value).toBe("14.11.2026");
    expect(feld("Ende Uhrzeit").value).toBe("16:00");
  });

  it("ohne Wert sind die Uhrzeiten gesperrt, bis ein Datum steht", async () => {
    await mount(<Zeitfelder wert={{ von: null, bis: null }} onChange={() => {}} />);
    expect(feld("Beginn Uhrzeit").disabled).toBe(true);
    expect(feld("Ende Uhrzeit").disabled).toBe(true);
  });

  it("verweist mit fehlerId auf die Meldung und markiert die Felder als ungültig", async () => {
    await mount(<Zeitfelder wert={{ von: null, bis: null }} onChange={() => {}} fehlerId="zeitraum-fehler" pflicht />);
    expect(feld("Beginn Datum").getAttribute("aria-describedby")).toBe("zeitraum-fehler");
    expect(feld("Beginn Datum").getAttribute("aria-invalid")).toBe("true");
    expect(feld("Beginn Datum").getAttribute("aria-required")).toBe("true");
  });

  it("bringt sein Raster selbst mit, nicht das Stylesheet eines Moduls", () => {
    const quelle = readFileSync(join(__dirname, "Zeitfelder.tsx"), "utf8");
    expect(quelle).toContain('from "./zeitfelder.module.css"');
    expect(quelle).not.toMatch(/@\/app\/m\//);
  });
});
