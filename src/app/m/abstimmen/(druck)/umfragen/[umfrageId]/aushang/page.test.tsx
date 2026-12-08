import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AbstimmenDb } from "../../../../_db/client";
import { testDb } from "../../../../_lib/testDb";
import { ladeUmfrage } from "../../../../_lib/umfrage/abfragen";
import { legeUmfrageAn } from "../../../../_lib/umfrage/schreiben";

/**
 * Der Aushang zeigt das Geheimnis der Umfrage. Zusagen: nur Besitzer:in (oder Modul-Admin) sieht ihn, eine fremde
 * Umfrage endet wie eine fehlende im 404 mit Audit-Zeile; die Adresse im QR kommt aus den Kopfzeilen.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as AbstimmenDb,
  auth: vi.fn(),
  denied: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "intern:3000", "x-forwarded-host": "abstimmen.localtest.me", "x-forwarded-proto": "https" }),
}));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("@/core/audit/server", () => ({ auditDenied: h.denied, auditActor: (v: { id?: string } | undefined) => ({ kind: "user", id: v?.id }) }));
vi.mock("../../../../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/core/shell/Seitenkopf", () => ({ Seitenkopf: ({ titel, beschreibung }: { titel: string; beschreibung?: string }) => <h1 title={beschreibung}>{titel}</h1> }));
vi.mock("../../../../_ui/DruckKnopf", () => ({ DruckKnopf: () => null }));

const { default: Aushang } = await import("./page");

const BESITZ = { user: { id: "sub-besitz", name: "Besitz", email: "b@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremd", email: "f@example.org", groups: ["abstimmen-nutzer"] } };

beforeEach(() => {
  h.db = testDb();
  h.auth.mockReset();
  h.denied.mockReset();
});

function anlegen() {
  const id = legeUmfrageAn(h.db, "sub-besitz", {
    titel: "Rückblick Sommerfest",
    fragen: [{ id: "f1", art: "janein", titel: "Kommst du wieder?", pflicht: true }],
  });
  return { id, geheimnis: ladeUmfrage(h.db, id)!.geheimnis };
}

async function seite(umfrageId: string): Promise<string> {
  const el = (await Aushang({ params: Promise.resolve({ umfrageId }) })) as ReactElement;
  return renderToStaticMarkup(el);
}

async function status404(umfrageId: string): Promise<boolean> {
  try {
    await seite(umfrageId);
    return false;
  } catch (e) {
    return String((e as { digest?: string }).digest ?? "").includes("404");
  }
}

describe("Aushang einer Umfrage", () => {
  it("Besitzer:in: Titel, öffentliche Adresse aus den Kopfzeilen, QR, Hinweis auf den Entwurf", async () => {
    h.auth.mockResolvedValue(BESITZ);
    const { id, geheimnis } = anlegen();
    const html = await seite(id);
    expect(html).toContain("Rückblick Sommerfest");
    expect(html).toContain(`https://abstimmen.localtest.me/u/${geheimnis}`);
    expect(html).not.toContain("intern:3000");
    expect(html).toContain("<svg");
    expect(html).toContain("1 Frage");
    expect(html).toContain("noch ein Entwurf");
  });

  it("fremde Umfrage: 404 und Audit-Zeile, kein Geheimnis", async () => {
    h.auth.mockResolvedValue(FREMD);
    const { id } = anlegen();
    expect(await status404(id)).toBe(true);
    expect(h.denied).toHaveBeenCalledWith("abstimmen", expect.objectContaining({ id: "sub-fremd" }));
  });

  it("unbekannte Umfrage: 404", async () => {
    h.auth.mockResolvedValue(BESITZ);
    expect(await status404("gibt-es-nicht")).toBe(true);
  });
});
