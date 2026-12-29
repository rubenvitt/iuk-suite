// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactNode } from "react";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { lagerorte, maengel } from "../../_db/schema";
import { VOLLE_REICHWEITE } from "../../_lib/helferBereich";
import { mount, unmount, query, exists, clickElement } from "@/app/m/qr/_lib/test-dom";

/** IDA-490 — nach dem Fahrzeug-QR: „Fahrzeug prüfen“ oder direkt der Lagerbuch-Check. */
const { zugang, basis, db, umleitungen } = vi.hoisted(() => ({
  zugang: { wert: null as unknown },
  basis: { url: "https://fahrzeuge.example.org" as string | null },
  db: { t: null as unknown },
  umleitungen: [] as string[],
}));

vi.mock("next/navigation", () => ({
  redirect: (ziel: string) => { umleitungen.push(ziel); throw new Error(`NEXT_REDIRECT:${ziel}`); },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("../../_db/client", () => ({ getDb: () => db.t }));
vi.mock("../../_lib/helferZugang", () => ({ requireHelferSitzung: async () => zugang.wert }));
vi.mock("@/core/shell/moduleUrl", () => ({ moduleUrl: (k: string) => (k === "fahrzeuge" ? basis.url : null) }));
vi.mock("../../_ui/HelferRahmen", () => ({ HelferRahmen: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("../../_ui/ScanHinweis", () => ({ ScanHinweis: () => <p data-rolle="scan-hinweis" /> }));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({
  kurzname: (s: { typ: string; funkkenner: string }) => `${s.typ} ${s.funkkenner}`,
  bereitgestellteFahrzeuge: () => ({ fahrzeuge: [{ id: "stamm-kdow", typ: "KDOW", funkkenner: "99-10-3", kennzeichen: "UE-RK 9115", aktiv: true }] }),
  einsatzbereitschaft: (id: string) => (id === "stamm-rtw" ? { status: "nicht_einsatzbereit", wort: "nicht einsatzbereit", offen: 1 } : null),
}));

import FahrzeugAuswahl from "./page";

let t: TestDb;
const TOKEN = (bindung: string | null) => ({
  herkunft: "token", tokenId: "tk1", code: "482-137", label: "Karte", laeuftAb: new Date(Date.now() + 3_600_000),
  fahrzeugBindung: bindung, reichweite: VOLLE_REICHWEITE,
});
const sp = (p: Record<string, string>) => ({ searchParams: Promise.resolve(p) });

beforeEach(() => {
  t = migrierteTestDb();
  db.t = t.db;
  basis.url = "https://fahrzeuge.example.org";
  zugang.wert = TOKEN(null);
  umleitungen.length = 0;
  t.db.insert(lagerorte).values([
    { id: "rtw", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "stamm-rtw" },
    { id: "lose", name: "MTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" },
    { id: "tasche", name: "Rucksack", typ: "fahrzeug", aktiv: true, einheitenart: "tasche", stammId: "stamm-x" },
    { id: "kdow-tasche", name: "99-10-3", typ: "fahrzeug", aktiv: true, einheitenart: "tasche", kennung: "UE-RK-9115" },
  ]).run();
});
afterEach(async () => { await unmount(); t.schliessen(); });

describe("/helfer/fahrzeug — Fahrzeug prüfen", () => {
  it("zeigt Fahrzeug und Einsatzbereitschaft, den Kurz-Check als Kachel und die ruhigen Zeilen", async () => {
    await mount(await FahrzeugAuswahl(sp({ fz: "rtw", gescannt: "rtw" })));
    expect(query("[data-rolle='auswahl-einheit']").textContent).toContain("RTW 1");
    expect(query("[data-rolle='einsatz']").textContent).toBe("nicht einsatzbereit");
    const kurz = query("[data-rolle='wahl-kurz']");
    expect(kurz.getAttribute("href")).toBe("/helfer/check?fz=rtw&gescannt=rtw&art=kurz");
    expect(kurz.textContent).toContain("Kurz-Check");
    expect(query("[data-rolle='letzter-check']").textContent).toBe("Noch kein Check");
    expect(query("[data-rolle='wahl-mangel']").getAttribute("href")).toBe("/helfer/fahrzeug/technik?fz=rtw&ziel=melden");
    expect(query("[data-rolle='wahl-technik']").getAttribute("href")).toBe("/helfer/fahrzeug/technik?fz=rtw");
    expect(query("[data-rolle='wahl-technik']").textContent).toBe("Technik prüfen");
  });

  it("die Karte an einer Tasche mit dem Kennzeichen eines Fahrzeugs öffnet dessen Auswahl (IDA-493)", async () => {
    zugang.wert = TOKEN("kdow-tasche");
    await mount(await FahrzeugAuswahl(sp({ fz: "kdow-tasche" })));
    expect(query("[data-rolle='wahl-kurz']").getAttribute("href")).toBe("/helfer/check?fz=kdow-tasche&art=kurz");
    expect(query("[data-rolle='wahl-technik']").getAttribute("href")).toBe("/helfer/fahrzeug/technik?fz=kdow-tasche");
  });

  it("„Mehr“ klappt den Voll-Check auf", async () => {
    await mount(await FahrzeugAuswahl(sp({ fz: "rtw" })));
    const mehr = query<HTMLButtonElement>("[data-rolle='wahl-mehr']");
    expect(mehr.getAttribute("aria-expanded")).toBe("false");
    expect(query("[data-rolle='wahl-mehr-liste']").hidden).toBe(true);
    await clickElement(mehr);
    expect(mehr.getAttribute("aria-expanded")).toBe("true");
    expect(query("[data-rolle='wahl-mehr-liste']").hidden).toBe(false);
    expect(query("[data-rolle='wahl-voll']").getAttribute("href")).toBe("/helfer/check?fz=rtw&art=voll");
  });

  it("nennt offene Mängel an Fahrzeug und Ausrüstung zusammen an „Mangel melden“", async () => {
    t.db.insert(maengel).values({
      id: "m1", lagerortId: "rtw", punkte: ["Etwas anderes"], beschreibung: "x", quelleTyp: "token", quelleId: "tk1",
      fotos: 0, createdAt: new Date(),
    } as typeof maengel.$inferInsert).run();
    await mount(await FahrzeugAuswahl(sp({ fz: "rtw" })));
    expect(query("[data-rolle='wahl-mangel']").textContent).toContain("2 offen");
  });

  it.each([
    ["ohne Verknüpfung", "lose"],
    ["eine Tasche", "tasche"],
  ])("%s geht direkt in den Lagerbuch-Check", async (_, fz) => {
    await expect(FahrzeugAuswahl(sp({ fz }))).rejects.toThrow("NEXT_REDIRECT");
    expect(umleitungen).toEqual([`/helfer/check?fz=${fz}`]);
  });

  it("ohne Adresse der Fahrzeugverwaltung geht es direkt in den Lagerbuch-Check", async () => {
    basis.url = null;
    await expect(FahrzeugAuswahl(sp({ fz: "rtw" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(umleitungen).toEqual(["/helfer/check?fz=rtw"]);
  });

  it("die Bindung der Karte geht vor ?fz=", async () => {
    zugang.wert = TOKEN("rtw");
    await mount(await FahrzeugAuswahl(sp({ fz: "lose" })));
    expect(query("[data-rolle='wahl-technik']").getAttribute("href")).toBe("/helfer/fahrzeug/technik?fz=rtw");
    expect(exists("[data-rolle='scan-hinweis']")).toBe(false);
  });

  it("eine unbekannte Einheit geht in den Lagerbuch-Check, der die Fahrzeugwahl zeigt", async () => {
    await expect(FahrzeugAuswahl(sp({ fz: "gibt-es-nicht" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(umleitungen).toEqual(["/helfer/check?fz=gibt-es-nicht"]);
  });
});
