import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** IDA-516 — ob der Takt überhaupt startet. Je Fall ein frisches Modul, denn `gestartet` ist prozessweit. */
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubEnv("SUITE_FAELLIG_NTFY_SERVER", "https://ntfy.example.org");
  vi.stubEnv("SUITE_FAELLIG_NTFY_TOKEN", "tk_beispielbeispielbeispielbeis");
  vi.stubEnv("POCKET_ID_ISSUER", "https://id.example.test");
  vi.stubEnv("POCKET_ID_API_KEY", "");
  vi.stubEnv("SUITE_LOKAL_HTTP", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function zeitgeber(): Promise<number> {
  const { starteFaelligkeitenTakt } = await import("./takt");
  starteFaelligkeitenTakt();
  starteFaelligkeitenTakt();
  return vi.getTimerCount();
}

describe("starteFaelligkeitenTakt", () => {
  it("im Betrieb ohne Verzeichnis startet kein Push, mit EINER Warnung", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await zeitgeber()).toBe(0);
    expect(warnung).toHaveBeenCalledTimes(1);
  });

  it("im Betrieb mit Verzeichnis und lokal ohne startet er", async () => {
    expect(await zeitgeber()).toBe(3);
    vi.clearAllTimers();
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("POCKET_ID_API_KEY", "schluessel");
    expect(await zeitgeber()).toBe(3);
  });
});
