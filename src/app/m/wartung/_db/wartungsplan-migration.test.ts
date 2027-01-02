import { afterAll, describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import { START } from "../_lib/startbestand";

/** „Quartalsprüfung“, die es seit `0010_wartungsplan.sql` nicht mehr gibt. */
const QUARTAL = "d06ab9f8-8d7d-55c8-a1ab-17e081c17795";

/**
 * `0010_wartungsplan.sql` (IDA-520) macht aus Prüfarten, die man selbst erledigt, Schritte mit eigenem Takt. Kein
 * Gerät darf dabei einen Termin, eine Abwahl oder einen Nachweis verlieren.
 */
const ORDNER = "src/app/m/wartung/_db/migrations";
const tmp = mkdtempSync(join(tmpdir(), "wartung-0010-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function bisVor(tag: string): string {
  const ziel = join(tmp, tag);
  cpSync(ORDNER, ziel, { recursive: true });
  const journal = JSON.parse(readFileSync(join(ziel, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  for (const e of journal.entries) if (e.tag >= tag) rmSync(join(ziel, `${e.tag}.sql`));
  journal.entries = journal.entries.filter((e) => e.tag < tag);
  writeFileSync(join(ziel, "meta/_journal.json"), JSON.stringify(journal));
  return ziel;
}

const UPDATES = "32466009-ee1f-53d2-960e-056b43941d2a";
const ANMELDEN = "5b2ecd2f-04b4-5dfd-a8b8-5fa80efa7790";
const ZUBEHOER = "8c69de22-77e3-595e-8be8-181b490493f9";
const JAHR = "00000000-0000-4000-8000-0000000000a1";
const NACHHER = "00000000-0000-4000-8000-0000000000a2";
const NIE = "00000000-0000-4000-8000-0000000000a3";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function vorher() {
  const roh = openModuleDatabase(":memory:");
  const db = drizzle(roh);
  migrate(db, { migrationsFolder: bisVor("0010") });
  const geraet = roh.prepare(`INSERT INTO geraet (id, gruppe_id, art_id, name, ort_art, ort, aktiv, angelegt_am, aktualisiert_am) VALUES (?, ?, ?, ?, 'lager', 'Lager', ?, ?, 1)`);
  geraet.run("ap1", START.gruppe.iuk, START.art.it, "AP 01", 1, 10);
  geraet.run("ap2", START.gruppe.iuk, START.art.it, "ap-01", 1, 20);
  geraet.run("alt", START.gruppe.iuk, START.art.it, "AP01", 0, 5);
  geraet.run("oel", START.gruppe.iuk, START.art.it, "Gerät Öl", 1, 30);
  geraet.run("nix", START.gruppe.iuk, START.art.it, "???", 1, 30);
  geraet.run("weg", START.gruppe.iuk, START.art.it, "Geräte", 1, 30);
  geraet.run("box", START.gruppe.technik, START.art.kiste, "Kiste 1", 1, 40);
  const art = roh.prepare("INSERT INTO pruefart (id, name, wer, monate, stunden, position, anlass) VALUES (?, ?, 'intern', ?, NULL, ?, ?)");
  art.run(JAHR, "Jahresprüfung", 12, 10, null);
  art.run(NACHHER, "Nach Benutzung", null, 11, "rueckkehr");
  art.run(NIE, "Nirgends", 24, 12, null);
  roh.prepare("INSERT INTO art_pruefart (art_id, pruefart_id) VALUES (?, ?)").run(START.art.it, JAHR);
  const zu = roh.prepare("INSERT INTO checkpunkt_pruefart (checkpunkt_id, pruefart_id) VALUES (?, ?)");
  zu.run(ANMELDEN, QUARTAL);
  zu.run(ANMELDEN, NACHHER);
  zu.run(ZUBEHOER, NIE);
  const ab = roh.prepare("INSERT INTO geraet_pruefart (geraet_id, pruefart_id, an, monate, stunden) VALUES (?, ?, ?, ?, NULL)");
  ab.run("ap2", QUARTAL, 1, 6);
  ab.run("ap2", JAHR, 0, null);
  ab.run("ap2", START.pruefart.dguv, 1, 24);
  ab.run("oel", NACHHER, 1, null);
  const e = roh.prepare("INSERT INTO eintrag (id, geraet_id, typ, pruefart_id, titel, am, angelegt_am) VALUES (?, ?, ?, ?, ?, ?, ?)");
  e.run("e-quartal", "ap1", "pruefung", QUARTAL, "Quartalsprüfung", "2026-12-30", 100);
  e.run("e-dguv", "ap1", "erledigt", START.pruefart.dguv, "Elektroprüfung", "2026-04-14", 90);
  e.run("e-box", "box", "pruefung", QUARTAL, "Quartalsprüfung", "2026-11-01", 80);
  roh.prepare("DELETE FROM audit_outbox").run();
  // Spätere Migrationen legen wieder Pläne an und stünden damit im Protokoll.
  migrate(db, { migrationsFolder: bisVor("0012_bz_sauerstoff") });
  return roh;
}

describe("Migration 0010: Wartungsplan", () => {
  const roh = vorher();
  const schritte = (artId: string) => roh.prepare(
    "SELECT id, text, monate, anlass, geraet_id AS geraet, seit IS NOT NULL AS neu FROM checkpunkt WHERE art_id = ? ORDER BY position, geraet_id IS NOT NULL, monate",
  ).all(artId) as { id: string; text: string; monate: number | null; anlass: string | null; geraet: string | null; neu: number }[];

  it("macht aus Punkt und Prüfart je einen Schritt mit Takt", () => {
    const it = schritte(START.art.it);
    expect(it.map(({ text, monate, anlass, geraet, neu }) => [text, monate, anlass, geraet, neu])).toEqual([
      ["Startet und meldet sich an", 3, null, null, 0],
      ["Startet und meldet sich an", null, "rueckkehr", "oel", 0],
      ["Updates eingespielt", 3, null, null, 0],
      ["Updates eingespielt", 12, null, null, 0],
      ["Updates eingespielt", null, "rueckkehr", "oel", 0],
      // Gehörte zu einer Prüfung, die nirgends galt: bleibt im Plan, zählt aber erst ab heute.
      ["Netzteil und Zubehör vollständig", 24, null, null, 1],
    ]);
    expect(it[0].id).toBe(ANMELDEN);
    expect(it[2].id).toBe(UPDATES);
    for (const s of it) expect(s.id === ANMELDEN || s.id === UPDATES || s.id === ZUBEHOER || UUID.test(s.id)).toBe(true);
    expect(new Set(it.map((s) => s.id)).size).toBe(it.length);
  });

  it("behält die Abweichungen der Geräte", () => {
    expect(roh.prepare(`SELECT c.text, c.monate AS plan, d.an, d.monate FROM geraet_schritt d JOIN checkpunkt c ON c.id = d.checkpunkt_id WHERE d.geraet_id = 'ap2' ORDER BY c.position, c.monate`).all()).toEqual([
      { text: "Startet und meldet sich an", plan: 3, an: 1, monate: 6 },
      { text: "Updates eingespielt", plan: 3, an: 1, monate: 6 },
      { text: "Updates eingespielt", plan: 12, an: 0, monate: null },
    ]);
    expect(roh.prepare("SELECT geraet_id, pruefart_id, monate FROM geraet_pruefart").all()).toEqual([{ geraet_id: "ap2", pruefart_id: START.pruefart.dguv, monate: 24 }]);
  });

  it("schreibt jede Erledigung ihren Schritten zu", () => {
    expect(roh.prepare("SELECT s.eintrag_id AS e, c.text, c.monate FROM eintrag_schritt s JOIN checkpunkt c ON c.id = s.checkpunkt_id ORDER BY e, c.position").all()).toEqual([
      { e: "e-box", text: "Durchzählen", monate: 3 },
      { e: "e-quartal", text: "Startet und meldet sich an", monate: 3 },
      { e: "e-quartal", text: "Updates eingespielt", monate: 3 },
    ]);
    expect(roh.prepare("SELECT id, titel, pruefart_id FROM eintrag ORDER BY id").all()).toEqual([
      { id: "e-box", titel: "Quartalsprüfung", pruefart_id: null },
      { id: "e-dguv", titel: "Elektroprüfung", pruefart_id: START.pruefart.dguv },
      { id: "e-quartal", titel: "Quartalsprüfung", pruefart_id: null },
    ]);
  });

  it("lässt im Katalog nur die Prüfungen anderer", () => {
    expect(roh.prepare("SELECT DISTINCT wer FROM pruefart ORDER BY wer").all()).toEqual([{ wer: "elektrofachkraft" }, { wer: "fachfirma" }]);
  });

  it("vergibt eindeutige Kurzadressen", () => {
    expect(Object.fromEntries((roh.prepare("SELECT id, kurz FROM geraet").all() as { id: string; kurz: string | null }[]).map((g) => [g.id, g.kurz]))).toEqual({
      ap1: "ap01", ap2: "ap01-2", alt: "ap01-3", oel: "geraetoel", nix: null, weg: "geraete-1", box: "kiste1",
    });
  });

  it("hinterlässt keine Reste und nichts im Protokoll, danach protokollieren die Trigger wieder", () => {
    expect(roh.prepare("SELECT name FROM sqlite_master WHERE (name LIKE '\\_\\_%' ESCAPE '\\' AND name <> '__drizzle_migrations') OR name = 'checkpunkt_pruefart'").all()).toEqual([]);
    expect(roh.pragma("foreign_key_check")).toEqual([]);
    expect(roh.prepare("SELECT count(*) AS n FROM audit_outbox").get()).toEqual({ n: 0 });
    roh.prepare("UPDATE checkpunkt SET monate = 6 WHERE id = ?").run(ANMELDEN);
    roh.prepare("UPDATE geraet SET kurz = 'x' WHERE id = 'ap1'").run();
    roh.prepare("DELETE FROM geraet WHERE id = 'oel'").run();
    expect(roh.prepare("SELECT object_type AS t, count(*) AS n FROM audit_outbox GROUP BY 1 ORDER BY 1").all()).toEqual([{ t: "checkpunkt", n: 3 }, { t: "geraet", n: 2 }]);
  });
});
