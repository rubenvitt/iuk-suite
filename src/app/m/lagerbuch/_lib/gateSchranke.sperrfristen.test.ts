import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * IDA-510 (CWE-770): die Sperrliste des Tors wuchs mit jedem gesperrten Absender um einen dauerhaften Eintrag.
 * Sie ist modul-intern; gemessen wird deshalb an der Instanz, die das Modul selbst anlegt. Wer wieder eine nackte
 * `Map` einbaut, legt keine an, und der Test wird rot.
 */
const instanzen = vi.hoisted(() => [] as { anzahl: number }[]);
vi.mock("@/core/ratelimit", async (original) => {
  const echt = await original<typeof import("@/core/ratelimit")>();
  return {
    ...echt,
    Sperrfristen: class extends echt.Sperrfristen {
      constructor(opts: ConstructorParameters<typeof echt.Sperrfristen>[0]) {
        super({ ...opts, maxKeys: 50 });
        instanzen.push(this);
      }
    },
  };
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-30T10:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

it("viele wechselnde Absender: Obergrenze hält, die modulweite Sperre bleibt, Abgelaufenes verschwindet", async () => {
  const { gateFehlversuchBuchen, gateGesperrt } = await import("./gateSchranke");
  expect(instanzen).toHaveLength(1);
  const [fristen] = instanzen;

  // Je sechs Fehlversuche: der Absender ist gesperrt, und nach 30 insgesamt das ganze Tor für eine Minute.
  for (let a = 0; a < 500; a++) for (let i = 0; i < 6; i++) gateFehlversuchBuchen(`cf:10.0.${a >> 8}.${a & 255}`);
  expect(fristen.anzahl).toBe(50);
  expect(gateGesperrt("cf:192.0.2.1")).toBe(60); // ein unbeteiligter Absender: modulweite Sperre nicht verdrängt

  vi.advanceTimersByTime(61_000);
  for (let i = 0; i < 6; i++) gateFehlversuchBuchen("cf:192.0.2.2");
  expect(fristen.anzahl).toBe(1);
});
