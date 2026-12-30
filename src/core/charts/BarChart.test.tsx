// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BarChart } from "./BarChart";

/**
 * jsdom kennt kein Layout — `clientWidth`/`clientHeight` sind dort immer 0
 * (daran misst Recharts seit 3.11.3, vorher an `getBoundingClientRect()`).
 * Recharts' `ResponsiveContainer` misst daran seine tatsächliche Größe
 * und würde bei 0×0 eine Layout-Warnung (`console.warn`, "The width(0) and height(0) of chart should be greater than 0…") auslösen —
 * ein Umgebungsartefakt, kein Fehler im Wrapper. Ein fester Größen-Stub gibt
 * dem Container eine plausible Größe (analog zu den matchMedia/ResizeObserver-
 * Stubs in vitest.setup.ts) und hält die Testausgabe pristine, ohne echte
 * Warnungen zu unterdrücken.
 */
const groesse = { clientWidth: 800, clientHeight: 280 };

beforeAll(() => {
  for (const [name, wert] of Object.entries(groesse)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => wert });
  }
});

afterAll(() => {
  // Der eigene Eintrag verdeckt nur den von `Element.prototype`.
  for (const name of Object.keys(groesse)) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});

describe("BarChart", () => {
  it("rendert ohne Absturz", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);

    await act(async () => {
      root.render(<BarChart data={[{ x: "q1", y: 2.5 }]} xKey="x" yKey="y" domain={[1, 6]} />);
    });

    expect(host.querySelector(".recharts-wrapper")).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
