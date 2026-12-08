import { beforeEach, describe, expect, it, vi } from "vitest";
import { blattZellen, blattnamen, entpackeMappe, mappenBytes } from "@/core/export/test-mappe";
import type { AbstimmenDb } from "../../../../_db/client";
import { umfrageAntworten } from "../../../../_db/schema";
import { mischeStabil } from "../../../../_lib/mischen";
import { testDb } from "../../../../_lib/testDb";
import type { Frage } from "../../../../_lib/umfrage/fragen";
import { antwortZeile, legeUmfrageAn } from "../../../../_lib/umfrage/schreiben";

const h = vi.hoisted(() => ({ db: null as unknown as AbstimmenDb, auth: vi.fn(), denied: vi.fn(), geliefert: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("../../../../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/core/audit/server", () => ({
  auditActor: (v: { id?: string } | undefined) => ({ kind: "user", id: v?.id }),
  auditDenied: h.denied,
  auditDelivery: async (_m: string, _a: string, typ: string, _w: unknown, op: (t: (r: string) => void) => Promise<Response>) => {
    return op((ref) => h.geliefert(typ, ref));
  },
}));

import { GET } from "./route";

const BESITZ = { user: { id: "sub-besitz", name: "Besitz", email: "b@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremd", email: "f@example.org", groups: ["abstimmen-nutzer"] } };
const ADMIN = { user: { id: "sub-admin", name: "Admin", email: "a@example.org", groups: ["abstimmen-admin"] } };

const FRAGEN: Frage[] = [
  { id: "f1", art: "einfach", titel: "Wie fandest du es?", pflicht: true, optionen: [{ id: "o1", text: "Gut" }, { id: "o2", text: "Mäßig" }] },
  { id: "ab", art: "abschnitt", titel: "Teil zwei", pflicht: false },
  { id: "f2", art: "mehrfach", titel: "Was hat gefallen?", pflicht: false, optionen: [{ id: "m1", text: "Essen" }, { id: "m2", text: "Musik" }, { id: "m3", text: "Ort" }] },
  { id: "f3", art: "skala", titel: "Gesamtnote", pflicht: false, skala: { bis: 5 } },
  { id: "f4", art: "langtext", titel: "Was noch?", pflicht: false },
];

beforeEach(() => {
  h.db = testDb();
  h.auth.mockReset().mockResolvedValue(BESITZ);
  h.denied.mockReset();
  h.geliefert.mockReset();
});

function anlegen(antworten: Record<string, unknown>[]) {
  const id = legeUmfrageAn(h.db, "sub-besitz", { titel: "Rückblick Sommerfest", fragen: FRAGEN });
  const jetzt = Date.parse("2026-12-01T10:00:00Z");
  if (antworten.length) h.db.insert(umfrageAntworten).values(antworten.map((a) => antwortZeile(id, a as never, jetzt))).run();
  return id;
}

const hole = (id: string, host = "abstimmen.localtest.me") =>
  GET(new Request(`http://intern/m/abstimmen/umfragen/${id}/export.xlsx`, { headers: { host } }), { params: Promise.resolve({ umfrageId: id }) });

const DREI = [
  { f1: "o1", f2: ["m1", "m3"], f3: 4, f4: "Zuerst" },
  { f1: "o2", f3: 2, f4: "Danach" },
  { f1: "o1", f2: ["m2"], f4: "Zuletzt" },
];

describe("GET …/umfragen/<id>/export.xlsx", () => {
  it("Blatt „Antworten“: Kopf in Fragenreihenfolge ohne Abschnitt, hinten „Tag“, je Antwort eine Zeile", async () => {
    const id = anlegen(DREI);
    const r = await hole(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/filename="umfrage-R_ckblick_Sommerfest-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const bytes = await mappenBytes(r);
    expect(blattnamen(bytes)).toEqual(["Antworten"]);
    const z = blattZellen(bytes);
    expect(z).toHaveLength(4);
    expect(z[0]).toEqual(["Wie fandest du es?", "Was hat gefallen?", "Gesamtnote", "Was noch?", "Tag"]);
    const zeilen = z.slice(1);
    expect(zeilen).toContainEqual(["Gut", "Essen; Ort", 4, "Zuerst", "2026-12-01"]);
    expect(zeilen).toContainEqual(["Mäßig", null, 2, "Danach", "2026-12-01"]);
    expect(zeilen).toContainEqual(["Gut", "Musik", null, "Zuletzt", "2026-12-01"]);
  });

  it("Zeilen stehen in mischeStabil-Reihenfolge, nicht in Eingangsreihenfolge", async () => {
    const id = anlegen(DREI);
    const ids = h.db.select({ id: umfrageAntworten.id, a: umfrageAntworten.antworten }).from(umfrageAntworten).all();
    const erwartet = mischeStabil(ids, (x) => x.id).map((x) => (JSON.parse(x.a) as { f4: string }).f4);
    const z = blattZellen(await mappenBytes(await hole(id))).slice(1);
    expect(z.map((r) => r[3])).toEqual(erwartet);
  });

  it("„Sonstiges“: mit Text als „Sonstiges: …“, ohne Text als „Sonstiges“, daneben die Optionstexte", async () => {
    const fragen: Frage[] = [
      { id: "s", art: "einfach", titel: "Wie?", pflicht: false, sonstiges: true, optionen: [{ id: "a", text: "Eins" }, { id: "b", text: "Zwei" }] },
      { id: "l", art: "liste", titel: "Welche?", pflicht: false, sonstiges: true, optionen: [{ id: "x", text: "Ix" }, { id: "y", text: "Ypsilon" }] },
    ];
    const id = legeUmfrageAn(h.db, "sub-besitz", { titel: "Sonst", fragen });
    const jetzt = Date.parse("2026-12-01T10:00:00Z");
    const antworten = [
      { s: { option: "sonstiges", sonstiges: "etwas ganz anderes" }, l: { option: "sonstiges", sonstiges: "" } },
      { s: "a", l: "y" },
    ];
    h.db.insert(umfrageAntworten).values(antworten.map((a) => antwortZeile(id, a as never, jetzt))).run();
    const z = blattZellen(await mappenBytes(await hole(id))).slice(1);
    expect(z).toContainEqual(["Sonstiges: etwas ganz anderes", "Sonstiges", "2026-12-01"]);
    expect(z).toContainEqual(["Eins", "Ypsilon", "2026-12-01"]);
  });

  it("Freitext mit =, +, -, @ am Anfang bleibt Text und wird nie zur Formel", async () => {
    const boese = ["=HYPERLINK(\"http://boese.example\",\"klick\")", "+1+1", "-2+3", "@SUMME(A1)", "=cmd|' /C calc'!A0"];
    const id = anlegen(boese.map((f4) => ({ f1: "o1", f4 })));
    const bytes = await mappenBytes(await hole(id));
    const z = blattZellen(bytes).slice(1);
    // Als Zeichenkette zurückgelesen, unverändert — und nicht als berechneter Wert.
    expect(z.map((r) => r[3]).sort()).toEqual([...boese].sort());
    // Die Mappe selbst enthält keine Formelzelle (`<f>`) und keinen Zellentyp „Formelergebnis“.
    for (const [pfad, xml] of entpackeMappe(bytes)) {
      if (pfad.startsWith("xl/worksheets/")) {
        expect(xml, pfad).not.toMatch(/<f[\s>]/);
        expect(xml, pfad).not.toMatch(/t="str"/);
      }
    }
  });

  it("ohne Antworten: 200 und nur die Kopfzeile", async () => {
    const z = blattZellen(await mappenBytes(await hole(anlegen([]))));
    expect(z).toHaveLength(1);
    expect(z[0]?.at(-1)).toBe("Tag");
  });

  it("meldet die Lieferung mit fester Art und der Umfrage-Kennung", async () => {
    const id = anlegen([]);
    await hole(id);
    expect(h.geliefert).toHaveBeenCalledWith("umfrage_export", id);
  });

  it("fremde Person → 404 mit Audit; Modul-Admin darf", async () => {
    const id = anlegen(DREI);
    h.auth.mockResolvedValue(FREMD);
    expect((await hole(id)).status).toBe(404);
    expect(h.denied).toHaveBeenCalledTimes(1);
    expect(h.geliefert).not.toHaveBeenCalled();
    h.auth.mockResolvedValue(ADMIN);
    expect((await hole(id)).status).toBe(200);
  });

  it("ohne Sitzung, ohne Gruppe, fremder Host oder unbekannte Umfrage → 404", async () => {
    const id = anlegen(DREI);
    h.auth.mockResolvedValue(null);
    expect((await hole(id)).status).toBe(404);
    h.auth.mockResolvedValue({ user: { ...BESITZ.user, groups: [] } });
    expect((await hole(id)).status).toBe(404);
    h.auth.mockResolvedValue(BESITZ);
    expect((await hole(id, "portal.localtest.me")).status).toBe(404);
    expect((await hole("gibt-es-nicht")).status).toBe(404);
  });
});
