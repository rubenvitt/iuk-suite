import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AbstimmenDb } from "../_db/client";
import type { Frage } from "../_lib/umfrage/fragen";
import { antwortenVon, antwortZahl, ladeUmfrage, umfragenFuer, umfragePerGeheimnis } from "../_lib/umfrage/abfragen";
import { testDb } from "../_lib/testDb";

const h = vi.hoisted(() => ({
  db: null as unknown as AbstimmenDb,
  ip: "203.0.113.1",
  auth: vi.fn(),
  turnstile: vi.fn<(token: string, aktion: string) => Promise<boolean>>(async () => true),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "abstimmen.localtest.me", "cf-connecting-ip": h.ip, "x-forwarded-for": h.ip }),
}));
vi.mock("@/core/auth", () => ({ auth: h.auth }));
vi.mock("../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/core/turnstile/server", () => ({ pruefeTurnstile: (token: string, aktion: string) => h.turnstile(token, aktion) }));

import {
  antwortAbgeben, umfrageAnlegen, umfrageDuplizieren, umfrageLoeschen, umfrageOeffnen, umfrageSchliessen, umfrageSpeichern,
} from "./umfrage";

const LEITUNG = { user: { id: "sub-leitung", name: "Umfrage Leitung", email: "l@example.org", groups: ["abstimmen-nutzer"] } };
const FREMD = { user: { id: "sub-fremd", name: "Fremde Person", email: "f@example.org", groups: ["abstimmen-nutzer"] } };

type Roh = { $client: { prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown; run(...p: unknown[]): unknown } } };
const roh = () => (h.db as unknown as Roh).$client;

let ipZaehler = 0;
beforeEach(() => {
  h.db = testDb();
  h.ip = `198.51.100.${(ipZaehler += 1)}`;
  h.auth.mockResolvedValue(LEITUNG);
  h.turnstile.mockReset();
  h.turnstile.mockResolvedValue(true);
});

function daten<T>(r: { ok: true; daten: T } | { ok: false; fehler: string }): T {
  if (!r.ok) throw new Error(r.fehler);
  return r.daten;
}

const FRAGEN: Frage[] = [
  { id: "f1", art: "einfach", titel: "Wie war der Abend?", pflicht: true, optionen: [{ id: "a", text: "Gut" }, { id: "b", text: "Schlecht" }] },
  { id: "f2", art: "kurztext", titel: "Was fehlt?", pflicht: false },
];

function formular(antworten: unknown, extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("antworten", typeof antworten === "string" ? antworten : JSON.stringify(antworten));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

async function offeneUmfrage(fragen: Frage[] = FRAGEN, frist: number | null = null) {
  const { id } = daten(await umfrageAnlegen({ titel: "Rückblick" }));
  daten(await umfrageSpeichern(id, { titel: "Rückblick", einleitung: "Hallo", abschluss: "Danke!", fragen, frist }));
  daten(await umfrageOeffnen(id));
  const u = ladeUmfrage(h.db, id)!;
  return { id, geheimnis: u.geheimnis };
}

describe("Rundlauf: anlegen → speichern → öffnen → antworten → schließen", () => {
  it("legt einen Entwurf mit einer leeren Einfachauswahl an", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "  Neue Umfrage " }));
    const u = ladeUmfrage(h.db, id)!;
    expect(u).toMatchObject({ titel: "Neue Umfrage", status: "entwurf", besitzerSub: "sub-leitung", frist: null });
    expect(u.fragen).toHaveLength(1);
    expect(u.fragen[0]).toMatchObject({ art: "einfach", titel: "" });
    expect(u.geheimnis).toMatch(/^[0-9A-Za-z]{24}$/);
  });

  it("nimmt Antworten an, zählt sie und liefert sie geprüft zurück", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    expect(umfragePerGeheimnis(h.db, geheimnis)).toMatchObject({ id, titel: "Rückblick", status: "offen" });
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a", f2: "  Kaffee ", unbekannt: 1 }))).toEqual({ ok: true, daten: null });
    expect(await antwortAbgeben(geheimnis, formular({ f1: "b" }))).toEqual({ ok: true, daten: null });
    expect(antwortZahl(h.db, id)).toBe(2);
    const liste = antwortenVon(h.db, id);
    expect(liste).toHaveLength(2);
    expect(liste).toContainEqual({ f1: "a", f2: "Kaffee" });
    expect(liste).toContainEqual({ f1: "b" });

    const tage = roh().prepare("SELECT tag FROM umfrage_antworten WHERE umfrage_id = ?").all(id) as { tag: string }[];
    for (const t of tage) expect(t.tag).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const audit = roh().prepare("SELECT actor, object_ref, occurred_at FROM audit_outbox WHERE object_type = 'umfrage_antworten'").all() as
      { actor: string; object_ref: string | null; occurred_at: number }[];
    expect(audit).toHaveLength(2);
    for (const a of audit) {
      expect(JSON.parse(a.actor)).toEqual({ kind: "anonymous" });
      expect(a.object_ref).toBeNull();
      expect(a.occurred_at % 86_400_000).toBe(0);
    }

    daten(await umfrageSchliessen(id));
    expect(ladeUmfrage(h.db, id)!.status).toBe("geschlossen");
    expect(umfragenFuer(h.db, { sub: "sub-leitung", name: null, istAdmin: false })).toEqual([
      expect.objectContaining({ id, titel: "Rückblick", status: "geschlossen", antworten: 2 }),
    ]);
  });

  it("lehnt fehlende Pflichtantworten mit Feldmeldungen ab und speichert nichts", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    const r = await antwortAbgeben(geheimnis, formular({ f2: "x" }));
    expect(r).toMatchObject({ ok: false, felder: { f1: "Bitte beantworte diese Frage." } });
    expect(antwortZahl(h.db, id)).toBe(0);
  });

  it("lehnt beschädigtes oder übergroßes JSON ab", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    expect(await antwortAbgeben(geheimnis, formular("{kaputt"))).toMatchObject({ ok: false });
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a", f2: "x".repeat(70_000) }))).toMatchObject({ ok: false });
    expect(await antwortAbgeben(geheimnis, new FormData())).toMatchObject({ ok: false });
    expect(antwortZahl(h.db, id)).toBe(0);
  });
});

describe("umfrageSpeichern nach der ersten Antwort", () => {
  it("strukturelle Änderung wird abgelehnt, reine Textänderung erlaubt", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));

    const mehrOptionen: Frage[] = [{ ...FRAGEN[0], optionen: [...FRAGEN[0].optionen!, { id: "c", text: "Mittel" }] }, FRAGEN[1]];
    expect(await umfrageSpeichern(id, { titel: "Rückblick", einleitung: "", abschluss: "", fragen: mehrOptionen })).toEqual({
      ok: false,
      fehler: "Diese Umfrage hat schon Antworten. Ändern kannst du nur noch Texte — für mehr dupliziere sie.",
    });
    const andereArt: Frage[] = [FRAGEN[0], { ...FRAGEN[1], art: "langtext" }];
    expect((await umfrageSpeichern(id, { titel: "Rückblick", einleitung: "", abschluss: "", fragen: andereArt })).ok).toBe(false);
    expect((await umfrageSpeichern(id, { titel: "Rückblick", einleitung: "", abschluss: "", fragen: [FRAGEN[0]] })).ok).toBe(false);

    const neuerText: Frage[] = [
      { ...FRAGEN[1], titel: "Was hat dir gefehlt?" },
      { ...FRAGEN[0], titel: "Wie fandest du den Abend?", optionen: [{ id: "b", text: "Nicht gut" }, { id: "a", text: "Gut" }] },
    ];
    daten(await umfrageSpeichern(id, { titel: "Rückblick 2026", einleitung: "Neu", abschluss: "Danke", fragen: neuerText }));
    const u = ladeUmfrage(h.db, id)!;
    expect(u.titel).toBe("Rückblick 2026");
    expect(u.fragen.map((f) => f.titel)).toEqual(["Was hat dir gefehlt?", "Wie fandest du den Abend?"]);
  });

  it("ohne Antworten ist jede Änderung erlaubt", async () => {
    const { id } = await offeneUmfrage();
    daten(await umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: [{ ...FRAGEN[1], art: "langtext" }] }));
    expect(ladeUmfrage(h.db, id)!.fragen).toEqual([{ ...FRAGEN[1], art: "langtext" }]);
  });

  it("lehnt ungültige Fragen ab", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "X" }));
    const r = await umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: [{ id: "f", art: "einfach", titel: "?", pflicht: false }] });
    expect(r.ok).toBe(false);
  });
});

describe("antwortAbgeben", () => {
  it("geschlossene Umfrage → „Diese Umfrage ist beendet.“", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    daten(await umfrageSchliessen(id));
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a" }))).toEqual({ ok: false, fehler: "Diese Umfrage ist beendet." });
    expect(antwortZahl(h.db, id)).toBe(0);
  });

  it("abgelaufene Frist → „Diese Umfrage ist beendet.“", async () => {
    const { id, geheimnis } = await offeneUmfrage(FRAGEN, Date.now() + 60_000);
    roh().prepare("UPDATE umfragen SET frist = ? WHERE id = ?").run(Date.now() - 1, id);
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a" }))).toEqual({ ok: false, fehler: "Diese Umfrage ist beendet." });
    expect(ladeUmfrage(h.db, id)!.status).toBe("geschlossen");
    expect(antwortZahl(h.db, id)).toBe(0);
  });

  it("Entwurf nimmt keine Antworten an", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "X" }));
    const { geheimnis } = ladeUmfrage(h.db, id)!;
    expect(await antwortAbgeben(geheimnis, formular({}))).toEqual({ ok: false, fehler: "Diese Umfrage ist noch nicht freigegeben." });
  });

  it("unbekanntes Geheimnis → nicht gefunden", async () => {
    expect(await antwortAbgeben("x".repeat(24), formular({}))).toEqual({ ok: false, fehler: "Diese Umfrage gibt es nicht." });
    expect(await antwortAbgeben("kurz", formular({}))).toEqual({ ok: false, fehler: "Diese Umfrage gibt es nicht." });
  });

  it("keine einzige beantwortete Frage → abgelehnt, keine Zeile", async () => {
    const optional: Frage[] = [{ ...FRAGEN[0], pflicht: false }, FRAGEN[1]];
    const { id, geheimnis } = await offeneUmfrage(optional);
    for (const leer of [{}, { f2: "   " }, { f1: null, f2: "" }]) {
      expect(await antwortAbgeben(geheimnis, formular(leer))).toEqual({ ok: false, fehler: "Bitte beantworte mindestens eine Frage." });
    }
    expect(antwortZahl(h.db, id)).toBe(0);
    daten(await antwortAbgeben(geheimnis, formular({ f2: "Kaffee" })));
    expect(antwortZahl(h.db, id)).toBe(1);
  });

  it("Turnstile lehnt ab → Meldung, keine Zeile; das Token geht mit der Umfrage-Aktion an die Prüfung", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    h.turnstile.mockResolvedValue(false);
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a" }, { "cf-turnstile-response": "tok-123" }))).toEqual({
      ok: false,
      fehler: "Die Prüfung gegen automatische Einsendungen hat nicht geklappt. Versuch es noch einmal.",
    });
    expect(h.turnstile).toHaveBeenCalledWith("tok-123", "abstimmen_umfrage");
    expect(antwortZahl(h.db, id)).toBe(0);
  });

  it("gefüllter Honigtopf → ok, aber keine Zeile", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    expect(await antwortAbgeben(geheimnis, formular({ f1: "a" }, { webseite: "https://spam.example" }))).toEqual({ ok: true, daten: null });
    expect(antwortZahl(h.db, id)).toBe(0);
  });

  it("begrenzt je IP und Umfrage auf 30 Antworten in 10 Minuten", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    for (let i = 0; i < 30; i++) daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));
    const r = await antwortAbgeben(geheimnis, formular({ f1: "a" }));
    expect(r.ok).toBe(false);
    expect(antwortZahl(h.db, id)).toBe(30);
    h.ip = "192.0.2.77";
    daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));
  });
});

describe("Zustände, Duplizieren, Löschen, Zugriff", () => {
  it("öffnen verlangt mindestens eine beschriftete Frage", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "X" }));
    expect((await umfrageOeffnen(id)).ok).toBe(false);
    expect(ladeUmfrage(h.db, id)!.status).toBe("entwurf");
  });

  it("öffnen nennt leere Fragen und leere Optionen (`bereitZumOeffnen`)", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "X" }));
    const leereOption: Frage[] = [{ ...FRAGEN[0], optionen: [{ id: "a", text: "Gut" }, { id: "b", text: "  " }] }];
    daten(await umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: leereOption }));
    expect(await umfrageOeffnen(id)).toEqual({ ok: false, fehler: "Frage 1: Option 2 ist leer." });
    const nurAbschnitt: Frage[] = [{ id: "s", art: "abschnitt", titel: "Teil 1", pflicht: false }];
    daten(await umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: nurAbschnitt }));
    expect(await umfrageOeffnen(id)).toEqual({ ok: false, fehler: "Die Umfrage braucht mindestens eine Frage." });
    expect(ladeUmfrage(h.db, id)!.status).toBe("entwurf");
  });

  it("eine geschlossene Umfrage lässt sich wieder öffnen und nimmt dann wieder Antworten an", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    daten(await umfrageSchliessen(id));
    expect(ladeUmfrage(h.db, id)!.status).toBe("geschlossen");
    daten(await umfrageOeffnen(id));
    expect(ladeUmfrage(h.db, id)!.status).toBe("offen");
    daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));
    expect(antwortZahl(h.db, id)).toBe(1);
    expect(await umfrageOeffnen(id)).toEqual({ ok: false, fehler: "Die Umfrage ist schon offen." });
  });

  it("eine offene Umfrage lässt sich nicht in einen unfertigen Stand speichern", async () => {
    const { id } = await offeneUmfrage();
    const leer: Frage[] = [{ ...FRAGEN[0], titel: " " }, FRAGEN[1]];
    expect(await umfrageSpeichern(id, { titel: "Rückblick", einleitung: "", abschluss: "", fragen: leer })).toEqual({
      ok: false,
      fehler: "Frage 1 braucht einen Text.",
    });
    expect(ladeUmfrage(h.db, id)!.fragen).toEqual(FRAGEN);
    // Im Entwurf ist derselbe Zwischenstand erlaubt (Autospeichern beim Tippen).
    const { id: entwurf } = daten(await umfrageAnlegen({ titel: "Y" }));
    daten(await umfrageSpeichern(entwurf, { titel: "Y", einleitung: "", abschluss: "", fragen: leer }));
  });

  it("Speichern prüft gegen den Zustand NACH der neuen Frist", async () => {
    const { id } = await offeneUmfrage();
    roh().prepare("UPDATE umfragen SET frist = ? WHERE id = ?").run(Date.now() - 1, id);
    expect(ladeUmfrage(h.db, id)!.status).toBe("geschlossen");
    const leer: Frage[] = [{ ...FRAGEN[0], titel: "" }, FRAGEN[1]];
    // Abgelaufen bleibt abgelaufen: ein Zwischenstand ist erlaubt.
    daten(await umfrageSpeichern(id, { titel: "R", einleitung: "", abschluss: "", fragen: leer, frist: Date.now() - 1 }));
    // Eine neue Frist in der Zukunft öffnet sie wieder: dann nur fertig.
    expect(await umfrageSpeichern(id, { titel: "R", einleitung: "", abschluss: "", fragen: leer, frist: Date.now() + 3_600_000 })).toEqual({
      ok: false,
      fehler: "Frage 1 braucht einen Text.",
    });
    expect(await umfrageSpeichern(id, { titel: "R", einleitung: "", abschluss: "", fragen: leer, frist: null })).toMatchObject({ ok: false });
  });

  it("öffnen mit Frist in der Vergangenheit wird abgelehnt", async () => {
    const { id } = daten(await umfrageAnlegen({ titel: "X" }));
    daten(await umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: FRAGEN, frist: Date.now() - 1000 }));
    expect(await umfrageOeffnen(id)).toEqual({ ok: false, fehler: "Die Frist ist schon vorbei. Wähl einen späteren Zeitpunkt oder nimm die Frist heraus." });
  });

  it("Duplizieren: neuer Entwurf mit neuem Geheimnis, ohne Antworten", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));
    const { id: kopie } = daten(await umfrageDuplizieren(id));
    const k = ladeUmfrage(h.db, kopie)!;
    expect(kopie).not.toBe(id);
    expect(k.geheimnis).not.toBe(geheimnis);
    expect(k).toMatchObject({ status: "entwurf", einleitung: "Hallo", abschluss: "Danke!", frist: null });
    expect(k.titel).toContain("Rückblick");
    expect(k.fragen).toEqual(FRAGEN);
    expect(antwortZahl(h.db, kopie)).toBe(0);
  });

  it("Löschen entfernt Umfrage und Antworten", async () => {
    const { id, geheimnis } = await offeneUmfrage();
    daten(await antwortAbgeben(geheimnis, formular({ f1: "a" })));
    daten(await umfrageLoeschen(id));
    expect(ladeUmfrage(h.db, id)).toBeNull();
    expect(roh().prepare("SELECT count(*) AS n FROM umfrage_antworten").get()).toEqual({ n: 0 });
  });

  it("fremde Umfrage: jede Verwaltungsaktion wirft Forbidden (IDOR)", async () => {
    const { id } = await offeneUmfrage();
    h.auth.mockResolvedValue(FREMD);
    await expect(umfrageSpeichern(id, { titel: "X", einleitung: "", abschluss: "", fragen: FRAGEN })).rejects.toThrow("Forbidden");
    await expect(umfrageSchliessen(id)).rejects.toThrow("Forbidden");
    await expect(umfrageOeffnen(id)).rejects.toThrow("Forbidden");
    await expect(umfrageDuplizieren(id)).rejects.toThrow("Forbidden");
    await expect(umfrageLoeschen(id)).rejects.toThrow("Forbidden");
    expect(umfragenFuer(h.db, { sub: "sub-fremd", name: null, istAdmin: false })).toEqual([]);
    expect(ladeUmfrage(h.db, id)).not.toBeNull();
  });

  it("ohne Sitzung wirft die Verwaltung", async () => {
    h.auth.mockResolvedValue(null);
    await expect(umfrageAnlegen({ titel: "X" })).rejects.toThrow("Forbidden");
  });
});

describe("Schema der Umfrage-Antworten", () => {
  it("umfrage_antworten hat genau id, umfrage_id, antworten, tag und ist WITHOUT ROWID", () => {
    const spalten = (roh().prepare("PRAGMA table_info('umfrage_antworten')").all() as { name: string }[]).map((s) => s.name);
    expect(spalten).toEqual(["id", "umfrage_id", "antworten", "tag"]);
    const sql = (roh().prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'umfrage_antworten'").get() as { sql: string }).sql;
    expect(sql).toMatch(/WITHOUT ROWID/i);
  });
});
