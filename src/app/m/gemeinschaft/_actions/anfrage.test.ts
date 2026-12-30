import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testDb, type TestDb } from "../_lib/testDb";

/* IDA-341: Turnstile an der Bar-Anfrage — Reihenfolge der Schranken und Wiederholung einer Sendung. */

const h = vi.hoisted(() => ({
  db: null as unknown as TestDb,
  viewer: null as null | { id: string; groups: string[] },
  ip: "203.0.113.1",
  turnstile: vi.fn<(token: string, aktion: string) => Promise<boolean>>(async () => true),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": h.ip }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/core/auth", () => ({ auth: async () => (h.viewer ? { user: h.viewer } : null) }));
vi.mock("@/core/turnstile/server", () => ({ pruefeTurnstile: h.turnstile }));
vi.mock("../_lib/zugang", () => ({ requireGemeinschaftHostAktion: async () => {} }));
vi.mock("../_db/client", () => ({ getDb: () => h.db }));

let anfrageSendenAction: typeof import("./anfrage").anfrageSendenAction;

const SENDUNG = "0b6f7c1e-3d2a-4c55-9a8e-1f2e3d4c5b6a";
const eingabe = (mehr: Record<string, unknown> = {}) => ({
  vonTag: "2026-12-05", vonUhr: "18:00", bisTag: "2026-12-05", bisUhr: "23:00", anlass: "Geburtstag", personen: "30",
  person: "Gast Beispiel", kontakt: "0151 2345678", hinweis: "", webseite: "", ...mehr,
});

beforeEach(async () => {
  vi.resetModules(); // die Zähler je Absender sind Modulzustand
  ({ anfrageSendenAction } = await import("./anfrage"));
  h.viewer = null;
  h.ip = "203.0.113.1";
  vi.useFakeTimers({ now: new Date("2026-11-10T12:00:00Z"), toFake: ["Date"] });
  h.db = testDb();
  h.turnstile.mockReset();
  h.turnstile.mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

describe("anfrageSendenAction mit Turnstile (IDA-341)", () => {
  it("prüft das Token mit der Aktion der Bar und legt die Anfrage an", async () => {
    const r = await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "tok" }));
    expect(r.ok).toBe(true);
    expect(h.turnstile).toHaveBeenCalledWith("tok", "bar_anfrage");
  });

  it("speichert nichts, wenn die Prüfung scheitert", async () => {
    h.turnstile.mockResolvedValue(false);
    const r = await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "tok" }));
    expect(r).toEqual({ ok: false, fehler: expect.stringContaining("automatische Einsendungen") });
    h.turnstile.mockResolvedValue(true);
    expect((await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "neu" }))).ok).toBe(true);
  });

  it("gibt einer schon angelegten Sendung ihren Statuslink, ohne erneut zu prüfen", async () => {
    const erst = await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "tok" }));
    h.turnstile.mockClear();
    h.turnstile.mockResolvedValue(false);
    const noch = await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "tok" }));
    expect(noch).toEqual(erst);
    expect(h.turnstile).not.toHaveBeenCalled();
  });

  it("verbraucht den Zähler je Absender nicht für Sendungen ohne gültiges Token", async () => {
    h.turnstile.mockResolvedValue(false);
    for (let i = 0; i < 20; i++) await anfrageSendenAction(eingabe({ turnstile: "falsch" }));
    h.turnstile.mockResolvedValue(true);
    expect((await anfrageSendenAction(eingabe({ sendung: SENDUNG, turnstile: "tok" }))).ok).toBe(true);
  });

  it("fragt beim Honigtopf nicht bei Cloudflare nach", async () => {
    const r = await anfrageSendenAction(eingabe({ webseite: "http://spam.example" }));
    expect(r.ok).toBe(true);
    expect(h.turnstile).not.toHaveBeenCalled();
  });
});

describe("Budgets ohne Sperre für alle (IDA-514)", () => {
  /** Wie viele von `n` Anfragen durchkommen; `ip` je Versuch. */
  async function angenommen(n: number, ip: (i: number) => string): Promise<number> {
    let ok = 0;
    for (let i = 0; i < n; i++) {
      h.ip = ip(i);
      if ((await anfrageSendenAction(eingabe())).ok) ok++;
    }
    return ok;
  }

  it("ein IPv6-/48 mit ständig neuen Adressen und Unternetzen schließt die Bar nicht", async () => {
    expect(await angenommen(80, (i) => `2001:db8:1:${(i * 256).toString(16)}::${i + 1}`)).toBe(10);
    h.ip = "203.0.113.9";
    expect((await anfrageSendenAction(eingabe())).ok).toBe(true);
  });

  it("vier Absender aus verschiedenen Netzen schließen die Bar nicht", async () => {
    expect(await angenommen(80, (i) => `198.51.${i % 4}.7`)).toBe(24);
    h.ip = "203.0.113.9";
    expect((await anfrageSendenAction(eingabe())).ok).toBe(true);
  });

  it("ist das Gesamtbudget erreicht, fragen Angemeldete weiter an, begrenzt je Konto", async () => {
    expect(await angenommen(90, (i) => `198.51.${i % 15}.7`)).toBe(60);
    h.ip = "203.0.113.9";
    expect(await anfrageSendenAction(eingabe())).toEqual({ ok: false, fehler: expect.stringContaining("sehr viele Anfragen") });
    h.viewer = { id: "sub-1", groups: [] };
    expect(await angenommen(20, () => "203.0.113.9")).toBe(15);
    h.viewer = { id: "sub-2", groups: [] };
    expect((await anfrageSendenAction(eingabe())).ok).toBe(true);
  });

  it("eine abgelehnte Anfrage verbraucht nichts", async () => {
    const { legeSperrzeitAn } = await import("../_lib/vermietung");
    legeSperrzeitAn(h.db, { von: Date.parse("2026-12-05T10:00:00Z"), bis: Date.parse("2026-12-06T10:00:00Z"), grund: "Umbau" }, Date.now());
    expect(await angenommen(10, () => "203.0.113.1")).toBe(0);
    expect((await anfrageSendenAction(eingabe({ vonTag: "2026-12-12", bisTag: "2026-12-12" }))).ok).toBe(true);
  });
});
