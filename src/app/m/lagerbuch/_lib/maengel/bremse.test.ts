import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => { vi.resetModules(); });

it("deckelt je Karte und über alle Karten zusammen (IDA-508)", async () => {
  const { kartenMeldungErlaubt } = await import("./bremse");
  expect(Array.from({ length: 11 }, () => kartenMeldungErlaubt("a")).filter(Boolean)).toHaveLength(10);
  const rest = Array.from({ length: 80 }, (_, i) => kartenMeldungErlaubt(`k${i}`)).filter(Boolean);
  expect(rest).toHaveLength(50); // 60 je Stunde insgesamt, 10 davon über Karte a
});
