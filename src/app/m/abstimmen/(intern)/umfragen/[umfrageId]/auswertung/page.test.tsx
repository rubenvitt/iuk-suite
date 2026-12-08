import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AbstimmenDb } from "../../../../_db/client";
import { umfrageAntworten } from "../../../../_db/schema";
import { testDb } from "../../../../_lib/testDb";
import type { Frage } from "../../../../_lib/umfrage/fragen";
import { antwortZeile, legeUmfrageAn } from "../../../../_lib/umfrage/schreiben";

const h = vi.hoisted(() => ({ db: null as unknown as AbstimmenDb, auth: vi.fn(), denied: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "intern:3000", "x-forwarded-host": "abstimmen.localtest.me" }) }));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("@/core/audit/server", () => ({ auditDenied: h.denied, auditActor: (v: { id?: string } | undefined) => ({ kind: "user", id: v?.id }) }));
vi.mock("../../../../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/core/shell/Seitenkopf", () => ({ Seitenkopf: ({ titel, aktionen }: { titel: string; aktionen?: React.ReactNode }) => <header><h1>{titel}</h1>{aktionen}</header> }));
vi.mock("@/core/charts/BarChart", () => ({ BarChart: ({ data }: { data: unknown[] }) => <div data-testid="balken" data-n={data.length} /> }));

const { default: Seite } = await import("./page");

const BESITZ = { user: { id: "sub-besitz", name: "Besitz", email: "b@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremd", email: "f@example.org", groups: ["abstimmen-nutzer"] } };

const FRAGEN: Frage[] = [
  { id: "f1", art: "skala", titel: "Gesamtnote", pflicht: false, skala: { bis: 5 } },
  { id: "ab", art: "abschnitt", titel: "Zum Schluss", pflicht: false },
  { id: "f2", art: "langtext", titel: "Was noch?", pflicht: false },
  { id: "f3", art: "zahl", titel: "Wie viele Gäste?", pflicht: false },
];

beforeEach(() => {
  h.db = testDb();
  h.auth.mockReset().mockResolvedValue(BESITZ);
  h.denied.mockReset();
});

function anlegen(antworten: Record<string, unknown>[]) {
  const id = legeUmfrageAn(h.db, "sub-besitz", { titel: "Rückblick", fragen: FRAGEN });
  if (antworten.length) h.db.insert(umfrageAntworten).values(antworten.map((x) => antwortZeile(id, x as never))).run();
  return id;
}
const seite = async (id: string) => renderToStaticMarkup((await Seite({ params: Promise.resolve({ umfrageId: id }) })) as ReactElement);

describe("Auswertung einer Umfrage", () => {
  it("zeigt N Antworten, den Mittelwert der Skala und Min/Median/Max der Zahl", async () => {
    const html = await seite(anlegen([
      { f1: 4, f2: "Schön", f3: 10 }, { f1: 5, f2: "Laut", f3: 20 }, { f1: 3, f2: "Gut", f3: 30 },
    ]));
    expect(html).toContain("3 Antworten");
    expect(html).toContain("Ø 4");
    expect(html).toContain("Kleinster Wert");
    expect(html).toMatch(/Median<\/dt><dd>20</);
    expect(html).toContain("Zum Schluss");
    expect(html).not.toContain("erahnen");
    expect(html).toContain("/umfragen/");
    expect(html).toContain("export.xlsx");
  });

  it("Freitexte erscheinen durchmischt und ohne Tag", async () => {
    const html = await seite(anlegen([{ f2: "Alpha" }, { f2: "Beta" }, { f2: "Gamma" }]));
    for (const t of ["Alpha", "Beta", "Gamma"]) expect(html).toContain(t);
    expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("bei weniger als drei Antworten steht der Hinweis, bei keiner ein ruhiger Leerzustand", async () => {
    expect(await seite(anlegen([{ f1: 4 }, { f1: 5 }]))).toContain("erahnen");
    const leer = await seite(anlegen([]));
    expect(leer).toContain("0 Antworten");
    expect(leer).toContain("Noch keine Antworten");
    expect(leer).not.toContain("erahnen");
    expect(leer).toContain("export.xlsx");
  });

  it("fremde Person → 404 mit Audit", async () => {
    const id = anlegen([{ f1: 4 }]);
    h.auth.mockResolvedValue(FREMD);
    await expect(seite(id)).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(h.denied).toHaveBeenCalledTimes(1);
  });
});
