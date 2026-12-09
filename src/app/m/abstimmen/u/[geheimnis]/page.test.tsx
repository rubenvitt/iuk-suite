import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AbstimmenDb } from "../../_db/client";
import { testDb } from "../../_lib/testDb";
import { ladeUmfrage } from "../../_lib/umfrage/abfragen";
import type { Frage } from "../../_lib/umfrage/fragen";
import { legeUmfrageAn } from "../../_lib/umfrage/schreiben";

/**
 * Die Seite entscheidet, ob die Fragen überhaupt zu sehen sind. Geprüft gegen die echte Datenbank (Migrationen),
 * nur `getDb` und die Action sind ersetzt. Zusage: Entwurf und beendet zeigen NUR den Zustand, nie eine Frage.
 */
let db: AbstimmenDb;
vi.mock("../../_db/client", () => ({ getDb: () => db }));
vi.mock("../../_actions/umfrage", () => ({ antwortAbgeben: vi.fn() }));

const { default: UmfrageSeite } = await import("./page");

type Roh = { $client: { prepare(sql: string): { run(...p: unknown[]): unknown } } };
const sql = (q: string, ...p: unknown[]) => (db as unknown as Roh).$client.prepare(q).run(...p);

const FRAGEN: Frage[] = [
  { id: "f1", art: "einfach", titel: "Wie war die Übung?", pflicht: true, optionen: [{ id: "a", text: "Lehrreich" }, { id: "b", text: "Zäh" }] },
  { id: "f2", art: "langtext", titel: "Was nehmen wir mit?", pflicht: false },
];

beforeEach(() => {
  db = testDb();
});

function umfrage(status: "entwurf" | "offen" | "geschlossen", frist: number | null = null) {
  const id = legeUmfrageAn(db, "sub-a", { titel: "Übung im Herbst", einleitung: "Drei Fragen.", abschluss: "Danke!", fragen: FRAGEN, frist });
  sql("UPDATE umfragen SET status = ? WHERE id = ?", status, id);
  return ladeUmfrage(db, id)!.geheimnis;
}

async function seite(geheimnis: string): Promise<string> {
  const el = (await UmfrageSeite({ params: Promise.resolve({ geheimnis }) })) as ReactElement;
  return renderToStaticMarkup(el);
}

describe("Umfrage-Seite", () => {
  it("offen: Titel, Einleitung, Fragen, Pflicht, Zusage und Knopf", async () => {
    const html = await seite(umfrage("offen"));
    expect(html).toContain("Übung im Herbst");
    expect(html).toContain("Drei Fragen.");
    expect(html).toContain("Wie war die Übung?");
    expect(html).toContain("Lehrreich");
    expect(html).toContain("Pflicht");
    expect(html).toContain("Anonym — kein Name, kein Gerät, keine Uhrzeit.");
    expect(html).toContain("Antworten absenden");
    expect(html).not.toContain("Danke!");
  });

  it("offen mit Frist: nennt das Ende", async () => {
    const html = await seite(umfrage("offen", Date.now() + 86_400_000));
    expect(html).toMatch(/Offen bis .+ Uhr\./);
  });

  it("Entwurf: nur der Zustand, keine Frage", async () => {
    const geheimnis = umfrage("entwurf");
    const html = await seite(geheimnis);
    expect(html).toContain("Diese Umfrage ist noch nicht freigegeben.");
    // Relativ, damit „Neu laden“ auch unter `/m/abstimmen/u/…` trifft.
    expect(html).toContain(`href="${geheimnis}"`);
    for (const verboten of ["Übung im Herbst", "Wie war die Übung?", "Lehrreich", "Drei Fragen.", "Antworten absenden"]) {
      expect(html).not.toContain(verboten);
    }
  });

  it("geschlossen: nur der Zustand, keine Frage", async () => {
    const html = await seite(umfrage("geschlossen"));
    expect(html).toContain("Diese Umfrage ist beendet.");
    expect(html).not.toContain("Wie war die Übung?");
    expect(html).not.toContain("Antworten absenden");
  });

  it("abgelaufene Frist zählt als beendet, auch wenn die Datenbank noch „offen“ trägt", async () => {
    const g = umfrage("offen", Date.now() + 60_000);
    sql("UPDATE umfragen SET frist = ? WHERE geheimnis = ?", Date.now() - 1000, g);
    const html = await seite(g);
    expect(html).toContain("Diese Umfrage ist beendet.");
    expect(html).not.toContain("Wie war die Übung?");
  });

  it("unbekanntes oder formloses Geheimnis: ruhige Seite, keine Umfrage verraten", async () => {
    umfrage("offen");
    for (const g of ["x".repeat(24), "kurz", "%E0%A4%A"]) {
      const html = await seite(g);
      expect(html).toContain("Diese Umfrage gibt es nicht.");
      expect(html).not.toContain("Übung im Herbst");
    }
  });
});
