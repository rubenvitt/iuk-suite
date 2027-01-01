import { beforeEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { migriereModule } from "@/core/test-datenbank";
import { SEITE_VERALTET } from "@/core/formular/fehler";

const DIR = "./.data/einsatzbuch-actions-stammdaten-test";
let gruppen: string[] | null = null;
let host = "einsatzbuch.localtest.me";
// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeUpload: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);
vi.mock("@/core/auth", () => ({ auth: async () => (gruppen ? { user: { sub: "s1", name: "Jana", groups: gruppen } } : null) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("einsatzbuch");
  gruppen = null;
  host = "einsatzbuch.localtest.me";
});

const FZ = { typ: "RTW", kennung: "11-83-1", ruf: "Rotkreuz Uelzen 11-83-1", standort: "Uelzen", aktiv: true };

describe("Stammdaten-Actions", () => {
  it("ohne Gruppe, als Suite-Admin oder über fremden Host: Forbidden, nichts geschrieben", async () => {
    const { fahrzeugSpeichernAction } = await import("./stammdaten");
    const { getDb } = await import("../_db/client");
    const { listeFahrzeuge } = await import("../_lib/stammdaten/daten");
    await expect(fahrzeugSpeichernAction(null, FZ)).rejects.toThrow("Forbidden");
    gruppen = ["admin"];
    await expect(fahrzeugSpeichernAction(null, FZ)).rejects.toThrow("Forbidden");
    gruppen = ["einsatzbuch-nutzer"]; host = "feedback.localtest.me";
    await expect(fahrzeugSpeichernAction(null, FZ)).rejects.toThrow("Forbidden");
    expect(listeFahrzeuge(getDb())).toEqual([]);
  });
  it("mit Gruppe: anlegen, doppelte Kennung als Feldfehler, ungültige Eingabe als Feldfehler", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { fahrzeugSpeichernAction } = await import("./stammdaten");
    const erst = await fahrzeugSpeichernAction(null, FZ);
    expect(erst.ok).toBe(true);
    expect(await fahrzeugSpeichernAction(null, FZ)).toEqual({ ok: false, fehler: "Diese Kennung gibt es schon.", feldFehler: { kennung: "Diese Kennung gibt es schon." } });
    const leer = await fahrzeugSpeichernAction(null, { ...FZ, kennung: "" });
    expect(leer.ok ? null : leer.feldFehler?.kennung).toBe("Kennung fehlt");
  });
  it("Stichwort mit Reihenfolge 10000: deutscher Feldfehler, nichts geschrieben (das Formular klemmt nicht mehr)", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { stichwortSpeichernAction } = await import("./stammdaten");
    const { getDb } = await import("../_db/client");
    const { listeStichworte } = await import("../_lib/stammdaten/daten");
    const r = await stichwortSpeichernAction(null, { gruppe: "MANV", name: "MANV 5", reihenfolge: 10000, aktiv: true });
    expect(r.ok ? null : r.feldFehler?.reihenfolge).toBe("Reihenfolge liegt außerhalb von 0 bis 9999");
    expect(listeStichworte(getDb())).toEqual([]);
  });
  it("die Audit-Zeile trägt die handelnde Person", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { fahrzeugSpeichernAction } = await import("./stammdaten");
    const { getDb } = await import("../_db/client");
    const { sql } = await import("drizzle-orm");
    await fahrzeugSpeichernAction(null, FZ);
    const [zeile] = getDb().all(sql`SELECT actor FROM audit_outbox WHERE object_type = 'fahrzeug'`) as { actor: string }[];
    expect(JSON.parse(zeile.actor)).toMatchObject({ kind: "user", id: "s1" });
  });
  it("CSV: Vorschau schreibt nichts, Übernehmen schreibt", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { csvVorschauAction, csvUebernehmenAction } = await import("./stammdaten");
    const { getDb } = await import("../_db/client");
    const { listeStichworte } = await import("../_lib/stammdaten/daten");
    const text = "gruppe;name;reihenfolge\nMANV;MANV 5;1\nMANV;MANV 10;2";
    const vorschau = await csvVorschauAction("stichworte", text);
    expect(vorschau.ok && vorschau.wert.map((z) => z.klasse)).toEqual(["neu", "neu"]);
    expect(listeStichworte(getDb())).toEqual([]);
    expect(await csvUebernehmenAction("stichworte", text)).toEqual({ ok: true, wert: { neu: 2, geaendert: 0, unveraendert: 0, fehler: 0 } });
    expect(await csvVorschauAction("stichworte", "falsch")).toEqual({ ok: false, fehler: "Die Kopfzeile muss genau „gruppe;name;reihenfolge“ lauten." });
  });
  it("IDA-494 — CSV mit Fund: weder Vorschau noch Übernehmen", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { csvVorschauAction, csvUebernehmenAction } = await import("./stammdaten");
    av.pruefeUpload.mockResolvedValueOnce({ grund: "fund", status: 422, fehler: "Schadsoftware" }).mockResolvedValueOnce({ grund: "fund", status: 422, fehler: "Schadsoftware" });
    expect(await csvVorschauAction("stichworte", "x")).toEqual({ ok: false, fehler: "Schadsoftware" });
    expect(await csvUebernehmenAction("stichworte", "x")).toEqual({ ok: false, fehler: "Schadsoftware" });
  });
  it("aktivSetzenAction mit unbekannter Art oder ID", async () => {
    gruppen = ["einsatzbuch-nutzer"];
    const { aktivSetzenAction } = await import("./stammdaten");
    expect(await aktivSetzenAction("fahrzeuge", "nix", false)).toEqual({ ok: false, fehler: "Diesen Eintrag gibt es nicht mehr. Bitte lade die Seite neu." });
    expect(await aktivSetzenAction("unsinn" as never, "nix", false)).toEqual({ ok: false, fehler: SEITE_VERALTET });
  });
});
