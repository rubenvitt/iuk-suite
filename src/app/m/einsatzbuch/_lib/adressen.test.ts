import { describe, expect, it, vi } from "vitest";
import { plzVerzeichnis } from "../_db/schema";
import { adressenZurPlz, FRISCH_TAGE, holeVonOpenPlz, schreibeAus, type Abruf } from "./adressen";
import { testDb } from "./testDb";

const TAG = 86_400_000;

/** Eine Quelle wie die OpenPLZ API: `strassen` in Seiten zu 50, Orte auf einer Seite. */
function quelle(orte: string[], strassen: { name: string; locality: string }[]): ReturnType<typeof vi.fn<Abruf>> {
  return vi.fn<Abruf>(async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/Localities")) return Response.json(orte.map((name) => ({ name, postalCode: u.searchParams.get("postalCode") })));
    const nr = Number(u.searchParams.get("page"));
    const seiten = Math.max(1, Math.ceil(strassen.length / 50));
    return Response.json(strassen.slice((nr - 1) * 50, nr * 50), { headers: { "x-total-pages": String(seiten) } });
  });
}

describe("schreibeAus", () => {
  it("schreibt Str. und str. am Wortende aus", () => {
    expect(schreibeAus("Bahnhofstr.")).toBe("Bahnhofstraße");
    expect(schreibeAus("Abt-Heyno-Str.")).toBe("Abt-Heyno-Straße");
    expect(schreibeAus("Str. des 17. Juni")).toBe("Straße des 17. Juni");
    expect(schreibeAus("Am Alten Kreishaus")).toBe("Am Alten Kreishaus");
  });
});

describe("holeVonOpenPlz", () => {
  it("holt alle Seiten, sortiert und nimmt die Orte der Straßen dazu", async () => {
    const strassen = Array.from({ length: 120 }, (_, i) => ({ name: `Weg ${String(i).padStart(3, "0")}`, locality: i < 100 ? "Uelzen" : "Oldenstadt" }));
    strassen.push({ name: "Bahnhofstr.", locality: "Uelzen" }, { name: "Bahnhofstr.", locality: "Uelzen" });
    const abruf = quelle(["Uelzen"], strassen);
    const a = await holeVonOpenPlz("29525", abruf);
    expect(abruf).toHaveBeenCalledTimes(1 + 3);
    expect(a?.orte).toEqual(["Oldenstadt", "Uelzen"]);
    expect(a?.strassen).toHaveLength(121);
    expect(a?.strassen[0]).toEqual({ name: "Bahnhofstraße", ort: "Uelzen" });
  });

  it("fehlt eine Seite, gibt es kein halbes Verzeichnis", async () => {
    const abruf = vi.fn<Abruf>(async (url) =>
      url.includes("page=2") ? new Response("", { status: 503 }) : Response.json([{ name: "A", locality: "B" }], { headers: { "x-total-pages": "2" } }),
    );
    expect(await holeVonOpenPlz("29525", abruf)).toBeNull();
  });
});

describe("adressenZurPlz", () => {
  it("fragt die Quelle einmal und dann aus dem Zwischenspeicher, bis er alt ist", async () => {
    const db = testDb();
    const abruf = quelle(["Uelzen"], [{ name: "Bahnhofstr.", locality: "Uelzen" }]);
    const jetzt = new Date("2026-12-19T08:00:00Z");
    const erst = await adressenZurPlz(db, "29525", jetzt, abruf);
    expect(erst).toEqual({ plz: "29525", orte: ["Uelzen"], strassen: [{ name: "Bahnhofstraße", ort: "Uelzen" }] });
    expect(abruf).toHaveBeenCalledTimes(2);
    await adressenZurPlz(db, "29525", new Date(jetzt.getTime() + (FRISCH_TAGE - 1) * TAG), abruf);
    expect(abruf).toHaveBeenCalledTimes(2);
    await adressenZurPlz(db, "29525", new Date(jetzt.getTime() + (FRISCH_TAGE + 1) * TAG), abruf);
    expect(abruf).toHaveBeenCalledTimes(4);
  });

  it("antwortet die Quelle nicht, gilt der alte Stand; ohne ihn null", async () => {
    const db = testDb();
    const weg = vi.fn<Abruf>(async () => { throw new Error("offline"); });
    expect(await adressenZurPlz(db, "29525", new Date(), weg)).toBeNull();
    const alt = { plz: "29525", orte: ["Uelzen"], strassen: [{ name: "Achterstraße", ort: "Uelzen" }] };
    db.insert(plzVerzeichnis).values({ plz: "29525", inhalt: JSON.stringify(alt), abgerufenAm: new Date("2025-01-01T00:00:00Z") }).run();
    expect(await adressenZurPlz(db, "29525", new Date(), weg)).toEqual(alt);
  });

  it("zwei gleichzeitige Fragen teilen sich einen Abruf", async () => {
    const db = testDb();
    const abruf = quelle(["Uelzen"], [{ name: "Achterstr.", locality: "Uelzen" }]);
    await Promise.all([adressenZurPlz(db, "29525", new Date(), abruf), adressenZurPlz(db, "29525", new Date(), abruf)]);
    expect(abruf).toHaveBeenCalledTimes(2);
  });

  it("lehnt alles ab, was keine Postleitzahl ist", async () => {
    await expect(adressenZurPlz(testDb(), "2952", new Date(), vi.fn<Abruf>())).rejects.toThrow();
  });
});
