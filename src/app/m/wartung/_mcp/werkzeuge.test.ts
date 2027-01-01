import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFile, mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { DirectoryResult } from "@/core/directory";

const t = vi.hoisted(() => ({ db: null as unknown as import("../_lib/testDb").TestDb, verweigert: 0 }));
// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeUpload: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);
vi.mock("../_db/client", () => ({ getDb: () => t.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({ bereitgestellteFahrzeuge: () => ({ fahrzeuge: [] }) }));
vi.mock("@/core/audit/server", async (orig) => ({
  ...(await orig<typeof import("@/core/audit/server")>()),
  auditDenied: () => { t.verweigert += 1; },
}));

import { bauServer } from "@/app/m/mcp/_lib/server";
import type { McpPerson } from "@/app/m/mcp/_lib/token";
import { eq } from "drizzle-orm";
import { art, eintrag, geraet, mangel, unterlage, verwalter } from "../_db/schema";
import { entnehmen } from "../_lib/ausleihe";
import { ladeInhalt } from "../_lib/daten";
import { geraetAktiv, geraetAnlegen, inhaltSpeichern, neueId } from "../_lib/schreiben";
import { merkePerson, verwalterHinzufuegen } from "../_lib/personen";
import { START } from "../_lib/startbestand";
import { testDb } from "../_lib/testDb";
import { beginneEingang, haengeAn } from "../_lib/eingang";
import { stundenEintragenVorgang, unterlageHochladenVorgang } from "../_lib/vorgaenge";
import { wartungMcp } from "./werkzeuge";

const OHNE_VERZEICHNIS: DirectoryResult = { status: "unconfigured", people: [] };

const person = (sub: string, groups: string[], name = "Helfer A"): McpPerson => ({ sub, name, email: null, groups });
const NUTZER = person("sub-helfer", ["wartung-nutzer"]);
const VERWALTER = person("sub-technik", ["wartung-nutzer"], "Verwalter Technik");
const ADMIN = person("sub-admin", ["wartung-admin"], "Admin");

async function verbinde(p: McpPerson) {
  const server = bauServer(p, [wartungMcp]);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  const namen = (await client.listTools()).tools.map((w) => w.name);
  const rufe = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { namen, rufe };
}

const text = (r: CallToolResult) => (r.content[0] as { text: string }).text;
const json = <T = unknown>(r: CallToolResult) => JSON.parse(text(r)) as T;

const ANFANG = { jetzt: 1, heute: "1970-01-01" };
let stromerzeuger: string;
let akkuIuk: string;

beforeEach(() => {
  t.db = testDb();
  t.verweigert = 0;
  merkePerson(t.db, "sub-technik", "Verwalter Technik");
  verwalterHinzufuegen(t.db, START.gruppe.technik, "sub-technik", 1, OHNE_VERZEICHNIS);
  const basis = { hersteller: "", typ: "", seriennr: "", hiorgId: "", hinweise: "", pruefanleitung: "", ortArt: "lager" as const, ort: "Halle", fahrzeugId: null, fach: "" };
  stromerzeuger = geraetAnlegen(t.db, { ...basis, vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.stromerzeuger, name: "Stromerzeuger 8 kVA", stunden: 100 }, ANFANG);
  akkuIuk = geraetAnlegen(t.db, { ...basis, vorlage: null, gruppeId: START.gruppe.iuk, artId: START.art.stromerzeuger, name: "Stromerzeuger I&K", stunden: 5 }, ANFANG);
});

describe("Gerätewartung im MCP-Server: Werkzeuge je Stufe", () => {
  it("ohne Modulzugang gibt es kein einziges Werkzeug", async () => {
    expect((await verbinde(person("sub-x", ["helfer-nutzer"]))).namen).toEqual([]);
  });

  it("Nutzer sehen nur Lesen, Prüfen, Einsatz, Stunden und Mangel melden", async () => {
    expect((await verbinde(NUTZER)).namen.sort()).toEqual([
      "wartung_einsatz_vermerken", "wartung_faellig", "wartung_geraet", "wartung_geraete", "wartung_mangel_melden", "wartung_pruefung_abschliessen",
      "wartung_stunden_eintragen",
    ]);
  });

  it("Verwalter sehen dazu die Pflege, aber keine Gruppenverwaltung; Admins alles", async () => {
    const v = (await verbinde(VERWALTER)).namen;
    expect(v).toContain("wartung_geraet_anlegen");
    expect(v.filter((n) => /gruppe_|verwalter_|personen_/.test(n))).toEqual([]);
    const a = (await verbinde(ADMIN)).namen;
    expect(a).toEqual(expect.arrayContaining(["wartung_gruppe_loeschen", ...v]));
    expect(a.every((n) => n.startsWith("wartung_"))).toBe(true);
  });

  it("keine Personen und keine Rechtevergabe (Grundregel des MCP-Servers)", async () => {
    expect((await verbinde(ADMIN)).namen.filter((n) => /verwalter|person/.test(n))).toEqual([]);
  });
});

describe("keine personenbezogenen Daten in den Antworten", () => {
  it("weder Melder, Prüfer, Beheber noch Verwalter tauchen auf", async () => {
    const helfer = await verbinde(NUTZER);
    const am = json<{ checkliste: { id: string }[] }>(await helfer.rufe("wartung_geraet", { geraet_id: stromerzeuger }));
    await helfer.rufe("wartung_pruefung_abschliessen", {
      geraet_id: stromerzeuger, ergebnis: "ok", stunden: 120, antworten: am.checkliste.map((p) => ({ punkt_id: p.id, ok: true })),
    });
    await helfer.rufe("wartung_mangel_melden", { geraet_id: stromerzeuger, text: "Kabel brüchig", einsatzbereit: true });
    const { rufe } = await verbinde(VERWALTER);
    const mangelId = json<{ id: string }[]>(await rufe("wartung_maengel"))[0].id;
    await rufe("wartung_mangel_beheben", { mangel_id: mangelId });
    const antworten = [
      await rufe("wartung_geraet", { geraet_id: stromerzeuger }),
      await rufe("wartung_maengel"),
      await rufe("wartung_maengel", { behobene: true }),
      await rufe("wartung_pruefungen"),
      await rufe("wartung_gruppen"),
      await helfer.rufe("wartung_geraet", { geraet_id: stromerzeuger }),
      await helfer.rufe("wartung_geraete"),
    ].map(text).join("\n");
    expect(antworten).toContain("Kabel brüchig");
    for (const verboten of ["Helfer A", "Verwalter Technik", "sub-helfer", "sub-technik", "gemeldetVon", "behobenVon", "verwalter"]) {
      expect(antworten, verboten).not.toContain(verboten);
    }
    // In der App bleibt sichtbar, wer gemeldet hat.
    expect(t.db.select().from(mangel).all().map((m) => m.gemeldetVon)).toEqual(["Helfer A"]);
  });
});

describe("dieselben Grenzen wie in der App", () => {
  it("Nutzer sehen alle Geräte, Verwalter ihre Gruppe", async () => {
    expect(json<{ id: string }[]>(await (await verbinde(NUTZER)).rufe("wartung_geraete")).map((g) => g.id).sort())
      .toEqual([stromerzeuger, akkuIuk].sort());
    expect(json<{ id: string }[]>(await (await verbinde(VERWALTER)).rufe("wartung_geraete")).map((g) => g.id)).toEqual([stromerzeuger]);
  });

  it("ein Verwalter legt nur in seiner Gruppe an und ändert nur dort", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const neu = { plan_id: START.art.stromerzeuger, name: "Heizung", ort_art: "lager", ort: "Halle" };
    const fremd = await rufe("wartung_geraet_anlegen", { ...neu, gruppe_id: START.gruppe.iuk });
    expect(fremd.isError).toBe(true);
    expect(text(fremd)).toContain("Diese Gruppe verwaltest du nicht.");
    expect((await rufe("wartung_geraet_anlegen", { ...neu, gruppe_id: START.gruppe.technik })).isError).toBeFalsy();

    expect(text(await rufe("wartung_geraet_aendern", { geraet_id: akkuIuk, name: "Gekapert" })))
      .toContain("Gruppe, die du nicht verwaltest");
    expect(t.db.select().from(geraet).where(eq(geraet.id, akkuIuk)).get()?.name).toBe("Stromerzeuger I&K");
    // Nur die angegebenen Felder ändern sich.
    await rufe("wartung_geraet_aendern", { geraet_id: stromerzeuger, ort: "GW-Technik" });
    const g = t.db.select().from(geraet).where(eq(geraet.id, stromerzeuger)).get()!;
    expect([g.name, g.ort, g.stunden]).toEqual(["Stromerzeuger 8 kVA", "GW-Technik", 100]);
  });

  it("ein entzogenes Recht wirkt auch auf eine schon gelistete Werkzeugliste", async () => {
    const { rufe } = await verbinde(VERWALTER);
    t.db.delete(verwalter).run();
    const r = await rufe("wartung_geraet_ausmustern", { geraet_id: stromerzeuger });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe("Dafür fehlen dir die Rechte.");
    expect(t.verweigert).toBe(1);
    expect(t.db.select().from(geraet).where(eq(geraet.id, stromerzeuger)).get()?.aktiv).toBe(true);
  });

  it("Nutzer prüfen, melden und lesen Stunden ab — im eigenen Namen", async () => {
    const { rufe } = await verbinde(NUTZER);
    const am = json<{ checkliste: { id: string }[] }>(await rufe("wartung_geraet", { geraet_id: stromerzeuger }));
    expect(am.checkliste.length).toBeGreaterThan(0);
    const ohneStunden = await rufe("wartung_pruefung_abschliessen", {
      geraet_id: stromerzeuger, ergebnis: "ok", antworten: am.checkliste.map((p) => ({ punkt_id: p.id, ok: true })),
    });
    expect(text(ohneStunden)).toContain("Betriebsstunden fehlen.");
    const ok = await rufe("wartung_pruefung_abschliessen", {
      geraet_id: stromerzeuger, ergebnis: "ok", stunden: 110, antworten: am.checkliste.map((p) => ({ punkt_id: p.id, ok: true })),
    });
    expect(ok.isError).toBeFalsy();
    expect(text(await rufe("wartung_stunden_eintragen", { geraet_id: stromerzeuger, stunden: 90 }))).not.toContain('"ok": true');
    await rufe("wartung_mangel_melden", { geraet_id: stromerzeuger, text: "Seilzug hakt", einsatzbereit: true });
    expect(t.db.select().from(mangel).all().map((m) => [m.text, m.gemeldetVon])).toEqual([["Seilzug hakt", "Helfer A"]]);
  });

  it("eine Materialkiste: ein veralteter Stand der Inhaltsliste wird abgelehnt, beim Pflegen wie beim Durchzählen", async () => {
    const kiste = geraetAnlegen(t.db, {
      hersteller: "", typ: "", seriennr: "", hiorgId: "", hinweise: "", pruefanleitung: "", ortArt: "lager", ort: "Halle", fahrzeugId: null, fach: "", stunden: null,
      gruppeId: START.gruppe.technik, artId: START.art.kiste, name: "Kiste Beleuchtung", vorlage: null,
    }, ANFANG);
    inhaltSpeichern(t.db, kiste, [{ id: null, text: "Kabeltrommel", soll: 2, bemerkung: "" }]);
    const { rufe } = await verbinde(VERWALTER);
    const gelesen = json<{ inhaltStand: string; checkliste: { id: string }[] }>(await rufe("wartung_geraet", { geraet_id: kiste }));
    // Inzwischen ändert jemand die Liste in der App.
    inhaltSpeichern(t.db, kiste, [{ id: gelesen.checkliste[0].id, text: "Kabeltrommel", soll: 3, bemerkung: "" }]);
    const pflege = await rufe("wartung_inhalt_speichern", {
      geraet_id: kiste, stand: gelesen.inhaltStand, positionen: [{ text: "Strahler", soll: 1 }],
    });
    expect(pflege.isError).toBe(true);
    const zaehlung = await rufe("wartung_pruefung_abschliessen", {
      geraet_id: kiste, ergebnis: "ok", inhalt_stand: gelesen.inhaltStand, antworten: [{ punkt_id: gelesen.checkliste[0].id, ok: true }],
    });
    expect(text(zaehlung)).toContain("Die Inhaltsliste hat sich geändert.");
    const neu = json<{ inhaltStand: string; checkliste: { id: string }[] }>(await rufe("wartung_geraet", { geraet_id: kiste }));
    expect((await rufe("wartung_pruefung_abschliessen", {
      geraet_id: kiste, ergebnis: "ok", inhalt_stand: neu.inhaltStand, antworten: [{ punkt_id: neu.checkliste[0].id, ok: true }],
    })).isError).toBeFalsy();
  });

  it("Abweichungen (IDA-368): eine abgewählte Prüfung lässt sich nicht mehr eintragen, eine zugeschaltete schon", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const pruefungen = [
      { pruefart_id: START.pruefart.dguv, an: false },
      { pruefart_id: START.pruefart.heizsaison, an: true, monate: 6 },
    ];
    expect((await rufe("wartung_geraet_plan_speichern", { geraet_id: akkuIuk, pruefungen })).isError).toBe(true);
    expect((await rufe("wartung_geraet_plan_speichern", { geraet_id: stromerzeuger, pruefungen })).isError).toBeFalsy();
    const g = json<{ geraet: { schritte: { an: boolean }[]; plan: { pruefart: { id: string }; an: boolean; eigenes: unknown }[] } }>(
      await rufe("wartung_geraet", { geraet_id: stromerzeuger }));
    expect(g.geraet.plan.find((p) => p.pruefart.id === START.pruefart.dguv)?.an).toBe(false);
    expect(g.geraet.plan.find((p) => p.pruefart.id === START.pruefart.heizsaison)?.eigenes).toEqual({ monate: 6, stunden: null });
    // Die Schritte waren nicht angegeben und bleiben.
    expect(g.geraet.schritte.every((s) => s.an)).toBe(true);
    const eintragen = (pruefart_id: string) => rufe("wartung_erledigt_eintragen", { geraet_id: stromerzeuger, pruefart_id, am: "2026-11-01" });
    expect(text(await eintragen(START.pruefart.dguv))).toContain("gilt für das Gerät nicht mehr");
    expect((await eintragen(START.pruefart.heizsaison)).isError).toBeFalsy();
    expect(t.db.select({ p: eintrag.pruefartId }).from(eintrag).all()).toEqual([{ p: START.pruefart.heizsaison }]);
    expect(json<{ id: string }[]>(await rufe("wartung_pruefarten")).map((p) => p.id)).toContain(START.pruefart.dguv);
  });

  type PlanJson = { id: string; name: string; schritte: { id: string; text: string; hinweis: string; monate: number | null; stunden: number | null; anlass: "einsatz" | null }[]; pruefungen: { pruefartId: string }[]; geraete: number };

  it("ein ganzer Wartungsplan in einem Aufruf (IDA-520), danach ein Gerät dazu", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const neu = json<{ id: string }>(await rufe("wartung_plan_speichern", {
      name: "Einsatzrechner", zeichen: "computer",
      schritte: [{ text: "Windows-Updates", monate: 3 }, { text: "Virenschutz", hinweis: "Schutz aktiv?", monate: 6 }, { text: "Konten", monate: 12 }],
      pruefungen: [{ name: "Elektroprüfung (DGUV V3)", wer: "elektrofachkraft", monate: 24 }],
    }));
    const geraetId = json<{ id: string }>(await rufe("wartung_geraet_anlegen", {
      gruppe_id: START.gruppe.technik, plan_id: neu.id, name: "PC 1", ort_art: "lager", ort: "Halle",
    })).id;
    const g = json<{ geraet: { kurz: string }; wartungen: { art: string; schritte: string[] }[] }>(await rufe("wartung_geraet", { geraet_id: geraetId }));
    expect(g.geraet.kurz).toBe("pc1");
    expect(g.wartungen).toMatchObject([{ art: "wartung", faellig: false, umfang: "Vierteljahr" }]);

    // Ändern: mit Kennungen bleiben die Schritte dieselben, ohne `pruefungen` bleiben die fremden Prüfungen.
    const plan = async () => json<PlanJson[]>(await rufe("wartung_plaene")).find((x) => x.id === neu.id)!;
    const vorher = await plan();
    expect(vorher.pruefungen).toMatchObject([{ pruefartId: START.pruefart.dguv, monate: 24 }]);
    const [erster, ...rest] = vorher.schritte;
    expect((await rufe("wartung_plan_speichern", {
      plan_id: neu.id, name: "Einsatzrechner", schritte: [...rest, { id: erster.id, text: "Updates", monate: 1 }].map(({ id, text: x, monate }) => ({ id, text: x, monate })),
    })).isError).toBeFalsy();
    const danach = await plan();
    expect(danach.schritte.map((s) => [s.id, s.text, s.monate])).toEqual([...rest.map((s) => [s.id, s.text, s.monate]), [erster.id, "Updates", 1]]);
    expect(danach.pruefungen).toEqual(vorher.pruefungen);

    expect(text(await rufe("wartung_plan_loeschen", { plan_id: neu.id }))).toContain("Es gibt noch Geräte");
    expect(text(await rufe("wartung_plan_speichern", { plan_id: neueId(), name: "x", schritte: [] }))).toContain("gibt es nicht mehr");
    expect((await rufe("wartung_plan_speichern", { name: "Ohne Intervall", schritte: [{ text: "Sichtprüfung" }] })).isError).toBe(true);
    expect((await verbinde(NUTZER)).namen.filter((n) => /plan|vorlage/.test(n))).toEqual([]);
  });

  it("aus einer Vorlage: das Gerät bringt seinen eigenen Wartungsplan mit", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const vorlagen = json<{ id: string; name: string; schritte: unknown[] }[]>(await rufe("wartung_vorlagen"));
    const drucker = vorlagen.find((v) => v.id === "drucker")!;
    const vor = t.db.select().from(art).all().length;
    expect((await rufe("wartung_geraet_anlegen", {
      gruppe_id: START.gruppe.technik, vorlage: "drucker", name: "Drucker 1", ort_art: "lager", ort: "Halle", kurzadresse: "druck",
    })).isError).toBeFalsy();
    expect(t.db.select().from(art).all()).toHaveLength(vor + 1);
    const plan = json<PlanJson[]>(await rufe("wartung_plaene")).find((x) => x.name === drucker.name)!;
    expect([plan.schritte.length, plan.geraete]).toEqual([drucker.schritte.length, 1]);
    expect(t.db.select().from(geraet).where(eq(geraet.name, "Drucker 1")).get()!.kurz).toBe("druck");
  });

  it("vor dem Einsatz (IDA-369): eingesetzt vermerken, dann sind seine Schritte dran", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const a = json<PlanJson[]>(await rufe("wartung_plaene")).find((x) => x.id === START.art.stromerzeuger)!;
    const kurz = neueId();
    expect((await rufe("wartung_plan_speichern", {
      plan_id: a.id, name: a.name, schritte: [...a.schritte.map(({ id, text: x, hinweis, monate }) => ({ id, text: x, hinweis, monate })), { id: kurz, text: "Öl und Kraftstoff", anlass: "einsatz" }],
    })).isError).toBeFalsy();

    const { rufe: nutzer } = await verbinde(NUTZER);
    expect((await nutzer("wartung_einsatz_vermerken", { geraet_id: stromerzeuger, anlass: "einsatz" })).isError).toBeFalsy();
    type G = { checkliste: { id: string }[]; wartungen: { art: string; faellig: boolean; schritte: string[] }[] };
    const lese = async () => json<G>(await nutzer("wartung_geraet", { geraet_id: stromerzeuger }));
    const g = await lese();
    // Ohne `art` gilt die fällige auf Anlass: checkliste sind genau ihre Schritte.
    expect(g.checkliste.map((p) => p.id)).toEqual([kurz]);
    expect(g.wartungen.find((w) => w.art === "einsatz")).toMatchObject({ faellig: true, schritte: [kurz] });
    expect(g.wartungen.find((w) => w.art === "wartung")!.schritte).toHaveLength(a.schritte.length);
    // Antworten auf die Wartung nach Plan passen nicht dazu: abgelehnt, nichts gespeichert.
    const antworten = a.schritte.map((p) => ({ punkt_id: p.id, ok: true }));
    const falsch = await nutzer("wartung_pruefung_abschliessen", { geraet_id: stromerzeuger, ergebnis: "ok", stunden: 110, antworten });
    expect(text(falsch)).toMatch(/art angeben/);
    expect((await nutzer("wartung_pruefung_abschliessen", {
      geraet_id: stromerzeuger, ergebnis: "ok", stunden: 110, antworten: [{ punkt_id: kurz, ok: true }],
    })).isError).toBeFalsy();
    expect((await lese()).wartungen.find((w) => w.art === "einsatz")!.faellig).toBe(false);

    // Nach Plan, einen Schritt heute nicht: der bleibt fällig.
    expect((await nutzer("wartung_pruefung_abschliessen", {
      geraet_id: stromerzeuger, art: "wartung", ergebnis: "ok", stunden: 111, antworten: antworten.map((x, i) => (i ? x : { ...x, spaeter: true })),
    })).isError).toBeFalsy();
    expect((await lese()).wartungen.find((w) => w.art === "wartung")).toMatchObject({ faellig: true, schritte: [a.schritte[0].id] });
  });
});

describe("Ausleihe, Prüfanleitung und Löschen (IDA-372)", () => {
  const basis = { hersteller: "", typ: "", seriennr: "", hiorgId: "", hinweise: "", pruefanleitung: "", ortArt: "lager" as const, ort: "Halle", fahrzeugId: null, fach: "", stunden: null };

  it("wartung_geraet liefert unterwegs ohne Namen", async () => {
    const kiste = geraetAnlegen(t.db, { ...basis, vorlage: null, gruppeId: START.gruppe.technik, artId: START.art.kiste, name: "Kiste Kabel" }, ANFANG);
    inhaltSpeichern(t.db, kiste, [{ id: null, text: "Kabeltrommel", soll: 4, bemerkung: "" }]);
    const pos = ladeInhalt(t.db, kiste)[0].id;
    entnehmen(t.db, kiste, { sendung: neueId(), ganz: false, zweck: "Übung Nord", positionen: [{ inhaltId: pos, menge: 2 }] },
      { jetzt: Date.UTC(2026, 10, 8, 10), heute: "2026-11-08", wer: "Helfer A", nutzer: "sub-helfer" });
    for (const p of [NUTZER, VERWALTER]) {
      const { rufe } = await verbinde(p);
      const r = await rufe("wartung_geraet", { geraet_id: kiste });
      const a = json<{ unterwegs: { ganz: boolean; seit: string; zweck: string; positionen: { inhalt_id: string; text: string; offen: number }[] }[]; checkliste: { unterwegs: number }[]; }>(r);
      expect(a.unterwegs).toEqual([{ ganz: false, seit: "2026-11-08", zweck: "Übung Nord", positionen: [{ inhalt_id: pos, text: "Kabeltrommel", offen: 2 }] }]);
      expect(a.checkliste[0].unterwegs).toBe(2);
      for (const verboten of ["Helfer A", "sub-helfer"]) expect(text(r)).not.toContain(verboten);
      expect(json<{ id: string; unterwegs: boolean }[]>(await rufe("wartung_geraete")).find((g) => g.id === kiste)?.unterwegs).toBe(true);
    }
  });

  it("IDA-541: wartung_geraet_aendern setzt die HiOrg-ID, und wartung_geraete findet das Gerät darüber", async () => {
    const { rufe } = await verbinde(VERWALTER);
    expect(text(await rufe("wartung_geraet_aendern", { geraet_id: stromerzeuger, hiorg_id: "123K12345" }))).not.toContain("Fehler");
    const treffer = json(await rufe("wartung_geraete", { suche: "123k12345" }));
    expect(treffer).toEqual([expect.objectContaining({ id: stromerzeuger, hiorgId: "123K12345" })]);
  });

  it("wartung_geraet_aendern setzt die Prüfanleitung, ohne Angabe bleibt sie", async () => {
    const { rufe } = await verbinde(VERWALTER);
    await rufe("wartung_geraet_aendern", { geraet_id: stromerzeuger, pruefanleitung: "Erst Öl prüfen" });
    await rufe("wartung_geraet_aendern", { geraet_id: stromerzeuger, ort: "GW" });
    expect(t.db.select().from(geraet).where(eq(geraet.id, stromerzeuger)).get()?.pruefanleitung).toBe("Erst Öl prüfen");
    expect(json<{ geraet: { pruefanleitung: string } }>(await rufe("wartung_geraet", { geraet_id: stromerzeuger })).geraet.pruefanleitung).toBe("Erst Öl prüfen");
    await rufe("wartung_geraet_anlegen", { gruppe_id: START.gruppe.technik, plan_id: START.art.stromerzeuger, name: "Neu", ort_art: "lager", ort: "H", pruefanleitung: "Hinweis" });
    expect(t.db.select().from(geraet).where(eq(geraet.name, "Neu")).get()?.pruefanleitung).toBe("Hinweis");
  });

  it("wartung_geraet_loeschen löscht eine unbenutzte ausgemusterte Akte", async () => {
    const { rufe } = await verbinde(VERWALTER);
    geraetAktiv(t.db, stromerzeuger, false, ANFANG);
    expect((await rufe("wartung_geraet_loeschen", { geraet_id: stromerzeuger })).isError).toBeFalsy();
    expect(t.db.select().from(geraet).where(eq(geraet.id, stromerzeuger)).all()).toEqual([]);
    expect((await verbinde(NUTZER)).namen).not.toContain("wartung_geraet_loeschen");
  });

  it("wartung_geraet_loeschen lehnt eine Akte mit Verlauf ab", async () => {
    const { rufe } = await verbinde(VERWALTER);
    await rufe("wartung_stunden_eintragen", { geraet_id: stromerzeuger, stunden: 120 });
    geraetAktiv(t.db, stromerzeuger, false, ANFANG);
    expect((await rufe("wartung_geraet_loeschen", { geraet_id: stromerzeuger })).isError).toBe(true);
    expect(t.db.select().from(geraet).where(eq(geraet.id, stromerzeuger)).all().length).toBe(1);
  });
});

describe("Unterlagen über den MCP-Server", () => {
  let dir: string;
  const vorher = process.env.DATA_DIR;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "wartung-mcp-unterlagen-"));
    process.env.DATA_DIR = dir;
  });
  afterEach(async () => {
    process.env.DATA_DIR = vorher;
    await rm(dir, { recursive: true, force: true });
  });
  const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");

  it("ein Verwalter hängt ein PDF an ein Gerät seiner Gruppe, im eigenen Namen", async () => {
    const { rufe } = await verbinde(VERWALTER);
    const r = await rufe("wartung_unterlage_hochladen", { geraet_id: stromerzeuger, titel: "Bedienungsanleitung", inhalt_base64: PDF });
    expect(r.isError).toBeFalsy();
    const zeilen = t.db.select().from(unterlage).all();
    expect(zeilen.map((u) => [u.geraetId, u.titel, u.typ, u.angelegtVon])).toEqual([[stromerzeuger, "Bedienungsanleitung", "pdf", "Verwalter Technik"]]);
    expect((await readdir(join(dir, "wartung", "unterlagen"), { withFileTypes: true })).filter((e) => e.isFile()).length).toBe(1);
  });

  it("IDA-494 — ein Fund: keine Zeile, keine Datei, auch kein Rest im Eingang", async () => {
    const { rufe } = await verbinde(VERWALTER);
    av.pruefeUpload.mockResolvedValueOnce({ grund: "fund", status: 422, fehler: "Schadsoftware" });
    expect(text(await rufe("wartung_unterlage_hochladen", { geraet_id: stromerzeuger, titel: "x", inhalt_base64: PDF }))).toContain("Schadsoftware");
    expect(av.pruefeUpload).toHaveBeenLastCalledWith({ pfad: expect.stringContaining(join("unterlagen", "eingang")) }, "wartung", { timeoutMs: expect.any(Number) });
    expect(t.db.select().from(unterlage).all()).toEqual([]);
    expect((await readdir(join(dir, "wartung", "unterlagen"), { withFileTypes: true, recursive: true })).filter((e) => e.isFile())).toEqual([]);
  });

  it("IDA-517 — in Stücken: was während des Scans noch an die Teildatei gehängt wird, kommt nicht in die Ablage", async () => {
    const z = {
      viewer: { ...VERWALTER, id: VERWALTER.sub } as unknown as import("../_lib/zugang").Viewer,
      rechte: { admin: false, gruppen: [START.gruppe.technik] },
    };
    const besitz = { geraetId: stromerzeuger, sub: VERWALTER.sub };
    const pdf = Buffer.from(PDF, "base64");
    const eingang = (await beginneEingang(besitz, pdf.byteLength))!;
    await haengeAn(eingang, besitz, 0, pdf.subarray(0, 6));
    await haengeAn(eingang, besitz, 6, pdf.subarray(6));
    const ablage = join(dir, "wartung", "unterlagen");
    const teil = join(ablage, "eingang", `${eingang}.teil`);
    // Beide Wege eines verspäteten Anhängens: ein schon offener Deskriptor und der Name der Teildatei.
    const offen = await open(teil, "a");
    let geprueft: Buffer | undefined;
    av.pruefeUpload.mockImplementationOnce(async (quelle) => {
      geprueft = await readFile((quelle as { pfad: string }).pfad);
      await offen.appendFile("UNGEPRUEFT");
      await appendFile(teil, "UNGEPRUEFT");
      return null;
    });
    try {
      const r = await unterlageHochladenVorgang(z, stromerzeuger, "Handbuch", { eingang });
      if (!r.ok) throw new Error(r.fehler);
      const abgelegt = await readFile(join(ablage, `${r.id}.pdf`));
      expect(abgelegt.equals(pdf)).toBe(true);
      expect(abgelegt.equals(geprueft!)).toBe(true);
    } finally {
      await offen.close();
    }
  });

  it("nur für die eigene Gruppe, nur PDF oder Bild, genau eine Quelle, keine Adresse im eigenen Netz", async () => {
    const { rufe } = await verbinde(VERWALTER);
    expect(text(await rufe("wartung_unterlage_hochladen", { geraet_id: akkuIuk, titel: "x", inhalt_base64: PDF })))
      .toContain("Gruppe, die du nicht verwaltest");
    expect(text(await rufe("wartung_unterlage_hochladen", {
      geraet_id: stromerzeuger, titel: "x", inhalt_base64: Buffer.from("kein pdf").toString("base64"),
    }))).toContain("Bitte ein PDF oder ein Bild wählen.");
    expect(text(await rufe("wartung_unterlage_hochladen", { geraet_id: stromerzeuger, titel: "x" }))).toContain("genau eins");
    expect(text(await rufe("wartung_unterlage_hochladen", { geraet_id: stromerzeuger, titel: "x", adresse: "http://127.0.0.1/handbuch.pdf" })))
      .toBe("Diese Adresse ist nicht öffentlich erreichbar.");
    expect(t.db.select().from(unterlage).all()).toEqual([]);
    // Nutzer ohne Verwaltung sehen das Werkzeug gar nicht.
    expect((await verbinde(NUTZER)).namen).not.toContain("wartung_unterlage_hochladen");
  });
});

describe("Betriebsstunden korrigieren (IDA-381)", () => {
  const viewer = (p: McpPerson) => ({ ...p, id: p.sub }) as unknown as import("../_lib/zugang").Viewer;
  const stand = (id: string) => t.db.select().from(geraet).where(eq(geraet.id, id)).get()!.stunden;

  it("nach unten nur, wer die Gruppe des Geräts verwaltet", async () => {
    const nutzer = { viewer: viewer(NUTZER), rechte: { admin: false, gruppen: [] } };
    const verwalter = { viewer: viewer(VERWALTER), rechte: { admin: false, gruppen: [START.gruppe.technik] } };
    expect(await stundenEintragenVorgang(nutzer, stromerzeuger, { stunden: 90, korrektur: true })).toMatchObject({ ok: false });
    expect(await stundenEintragenVorgang(verwalter, akkuIuk, { stunden: 1, korrektur: true })).toMatchObject({ ok: false, fehler: expect.stringContaining("nicht verwaltest") });
    expect(await stundenEintragenVorgang(verwalter, stromerzeuger, { stunden: 90 })).toMatchObject({ ok: false });
    expect([stand(stromerzeuger), stand(akkuIuk)]).toEqual([100, 5]);
    expect(await stundenEintragenVorgang(verwalter, stromerzeuger, { stunden: 90, korrektur: true })).toEqual({ ok: true });
    expect(stand(stromerzeuger)).toBe(90);
    expect(t.db.select().from(eintrag).where(eq(eintrag.geraetId, stromerzeuger)).all().map((e) => e.titel)).toContain("Betriebsstunden korrigiert");
  });

  it("das MCP-Werkzeug liest weiter nach oben wie bisher", async () => {
    const { rufe } = await verbinde(NUTZER);
    expect((await rufe("wartung_stunden_eintragen", { geraet_id: stromerzeuger, stunden: 2000 })).isError).toBeFalsy();
    expect(stand(stromerzeuger)).toBe(2000);
  });
});
