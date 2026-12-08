import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AbstimmenDb } from "../../_db/client";
import { testDb } from "../../_lib/testDb";
import { lesbareCodes } from "../../_lib/wahl/abfragen";
import { legeWahlAn, neueCodes } from "../../_lib/wahl/schreiben";
import { ENDZUSTAENDE } from "../zustaende";

/**
 * Die Seite entscheidet, ob es überhaupt einen Stimmzettel gibt. Geprüft gegen die echte Datenbank (Migrationen),
 * nur `getDb` und die Action sind ersetzt.
 */
let db: AbstimmenDb;
vi.mock("../../_db/client", () => ({ getDb: () => db }));
vi.mock("../../_actions/wahl", () => ({ stimmeAbgeben: vi.fn() }));

const { default: StimmzettelSeite } = await import("./page");

type Roh = { $client: { prepare(sql: string): { run(...p: unknown[]): unknown } } };
const sql = (q: string, ...p: unknown[]) => (db as unknown as Roh).$client.prepare(q).run(...p);

const vorher = process.env.AUTH_SECRET;
beforeAll(() => {
  process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen";
});
afterAll(() => {
  if (vorher === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = vorher;
});
beforeEach(() => {
  db = testDb();
});

async function wahl(status: "entwurf" | "offen" | "geschlossen" = "offen") {
  const id = legeWahlAn(db, "sub-a", {
    titel: "Jugendsprecher:in 2027",
    beschreibung: "Zwei Plätze.",
    plaetze: 2,
    reihenfolge: "alphabetisch",
    kandidaten: [{ name: "Clara" }, { name: "Anna", zusatz: "Gruppe Nord" }, { name: "Ben" }],
  });
  const schreibe = await neueCodes(id, 3);
  db.transaction((tx) => schreibe(tx));
  if (status !== "entwurf") sql("UPDATE wahlen SET status = ?, oeffentlicher_schluessel = 'pk' WHERE id = ?", status, id);
  return { id, codes: (await lesbareCodes(db, id)).map((c) => c.code as string) };
}

async function seite(code: string): Promise<string> {
  const el = (await StimmzettelSeite({ params: Promise.resolve({ code }) })) as ReactElement;
  return renderToStaticMarkup(el);
}

async function umleitung(code: string): Promise<string> {
  try {
    await StimmzettelSeite({ params: Promise.resolve({ code }) });
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
  throw new Error("keine Umleitung");
}

describe("Stimmzettel-Seite", () => {
  it("offene Wahl, freier Code: Titel, Beschreibung, Namen in Anzeige-Reihenfolge, Zusage", async () => {
    const { codes } = await wahl();
    const html = await seite(codes[0]);
    expect(html).toContain("Jugendsprecher:in 2027");
    expect(html).toContain("Zwei Plätze.");
    expect(html.indexOf("Anna")).toBeLessThan(html.indexOf("Ben"));
    expect(html.indexOf("Ben")).toBeLessThan(html.indexOf("Clara"));
    expect(html).toContain("Gruppe Nord");
    expect(html).toContain("Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt.");
    expect(html).toContain("Stimme abgeben");
  });

  it("abgetippte Schreibweise → Umleitung auf die eine Form im Pfad", async () => {
    const { codes } = await wahl();
    const getippt = encodeURIComponent(codes[0].toLowerCase().replace(/-/g, " "));
    expect(await umleitung(getippt)).toBe(`/w/${codes[0]}`);
  });

  it("unbekannter oder formloser Code: ruhige Seite, keine Wahl verraten", async () => {
    await wahl();
    for (const code of ["AAAA-AAAA-AAAA", "Unsinn", "%E0%A4%A"]) {
      const html = await seite(code);
      expect(html).toContain("Diesen Code kennen wir nicht.");
      expect(html).not.toContain("Jugendsprecher");
    }
  });

  it("benutzt, ungültig, noch nicht offen, beendet — je mit dem Satz der Action", async () => {
    const { id, codes } = await wahl();
    sql("UPDATE wahl_codes SET verbraucht = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 1", id);
    sql("UPDATE wahl_codes SET ungueltig = 1, lesbar = NULL WHERE wahl_id = ? AND nummer = 2", id);
    expect(await seite(codes[0])).toContain("Dieser Code wurde schon benutzt.");
    expect(await seite(codes[1])).toContain("Dieser Code ist nicht mehr gültig.");
    expect(await seite(codes[0])).not.toContain("Stimme abgeben");

    const entwurf = await wahl("entwurf");
    expect(await seite(entwurf.codes[0])).toContain("Die Wahl hat noch nicht begonnen.");

    const zu = await wahl("geschlossen");
    expect(await seite(zu.codes[0])).toContain("Die Wahl ist beendet.");
  });

  it("abgelaufene Frist zählt als beendet, auch wenn die Datenbank noch „offen“ trägt", async () => {
    const { id, codes } = await wahl();
    sql("UPDATE wahlen SET frist = ? WHERE id = ?", Date.now() - 1000, id);
    expect(await seite(codes[0])).toContain("Die Wahl ist beendet.");
  });
});

describe("Endzustände: derselbe Wortlaut wie in der Action", () => {
  it("jede Überschrift steht wörtlich in `stimmeAbgeben`", () => {
    const action = readFileSync(join(process.cwd(), "src/app/m/abstimmen/_actions/wahl.ts"), "utf8");
    for (const titel of Object.keys(ENDZUSTAENDE)) expect(action, titel).toContain(`"${titel}"`);
  });
});
