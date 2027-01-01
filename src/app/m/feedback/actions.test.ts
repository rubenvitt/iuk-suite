import { registerAuditFunctions } from "@/core/audit/context";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import * as schema from "./_db/schema";
import {
  insertGroup,
  insertEvening,
  insertSurvey,
  activateSurvey,
  activeSurveyForGroup,
  getSurvey,
  getSurveyByEvening,
  getGroup,
  getEvening,
  listEvenings,
  listResponses,
  listGroupMembers,
  setGroupMembers,
  upsertKnownUser,
  insertResponse,
  insertUserGroup,
  setSurveyStatus,
} from "./_db/queries";
import {
  computeClosesAt,
  kalendertagInZone,
  nextStatusOnAccess,
  DEFAULT_CLOSE_AFTER_HOURS,
  type SurveyStatus,
} from "./_lib/lifecycle";
import { STANDARD_QUESTIONS } from "./_lib/questions";
import { FORM_START } from "./_lib/formState";
import { FEHLER_PARAMETER, JS_FELD } from "./_lib/absenden";
import { FEHLER_EMAIL_MEHRDEUTIG } from "./_lib/personen";

// Der Prüfstand: echte In-Memory-DB (der Limiter-Beweis darf nicht an gemockten
// Schreibern hängen — 15 Abgaben müssen als 15 ZEILEN nachweisbar sein), aber
// gemockte Next-Ränder. `headers()` liefert die IP, die der Test gerade spielt.
let currentIp = "203.0.113.7";

/**
 * `redirect` als no-op statt als Werfer: in Next wirft es intern, hier soll die
 * Action durchlaufen, damit der Rückgabewert `{ ok: true }` überhaupt beobachtbar
 * ist. Das Ziel des Sprungs wird stattdessen am Spion geprüft.
 * `cookies().set` ist ein geteilter Spion — bei einer abgelehnten Abgabe darf kein
 * Cookie gesetzt werden (sonst wäre das Gerät für 24h gesperrt, ohne abgestimmt zu haben).
 */
/**
 * `revalidatePath` und `auth` liegen ebenfalls im hoisted-Block: `loadActions()`
 * ruft `vi.resetModules()`, und ein im Factory erzeugtes `vi.fn()` wäre danach
 * ein ANDERER Spion als der, den die Action aufgerufen hat — die Assertion liefe
 * gegen eine leere Aufrufliste.
 */
const {
  redirectMock,
  cookieSetMock,
  cookieDeleteMock,
  revalidatePathMock,
  authMock,
  verzeichnisListMock,
  verzeichnisSearchMock,
  verzeichnisFindByEmailMock,
} = vi.hoisted(() => ({
  redirectMock: vi.fn(),
  cookieSetMock: vi.fn(),
  cookieDeleteMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  authMock: vi.fn(),
  verzeichnisListMock: vi.fn(),
  verzeichnisSearchMock: vi.fn(),
  verzeichnisFindByEmailMock: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": currentIp }),
  cookies: async () => ({ set: cookieSetMock, get: vi.fn(), delete: cookieDeleteMock }),
}));
vi.mock("@/core/auth", () => ({ auth: authMock }));
vi.mock("./_db/client", () => ({ getDb: () => db }));
/**
 * Das Personenverzeichnis als Spion — kein Netz, und vor allem: BEOBACHTBAR.
 * Der Negativtest „eine Gruppenleitung bekommt die Liste nicht" prüft nicht nur,
 * DASS die Action wirft, sondern dass das Verzeichnis dabei GAR NICHT gefragt
 * wurde. Eine Fassung, die erst abruft und dann wirft, wäre ein Datenabfluss mit
 * anschließender Fehlermeldung und würde einen reinen `rejects.toThrow()`-Test
 * bestehen.
 */
vi.mock("@/core/directory", () => ({
  getDirectory: () => ({
    list: verzeichnisListMock,
    search: verzeichnisSearchMock,
    findByEmail: verzeichnisFindByEmailMock,
    invalidate: () => {},
  }),
  isDirectoryConfigured: () => true,
}));

type DB = ReturnType<typeof drizzle<typeof schema>>;
let sqlite: Database.Database;
let db: DB;

/**
 * Die Limiter leben als Modul-Singletons — ohne `resetModules()` schleppt jeder
 * Test die Treffer des vorigen mit und ein grüner Lauf wäre Zufall der
 * Reihenfolge.
 */
async function loadActions() {
  vi.resetModules();
  return import("./actions");
}

/** Mitternacht UTC des heutigen Tages — so wie `evenings.date` es speichert. */
function todayMidnightUtc(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

// Relativ zu heute: ein festes Datum kollidiert an genau diesem Tag mit dem geplanten Abend `heute` aus `seedLage`.
function inSiebenTagen(): string {
  return new Date(todayMidnightUtc().getTime() + 7 * 86400_000).toISOString().slice(0, 10);
}

/**
 * Gruppe + Abend + aktive Umfrage; Frist ausschließlich über computeClosesAt.
 * `daysAgo`/`hours` erlauben einen Abend in der Vergangenheit mit abgelaufener
 * Frist — nie "jetzt + Stunden".
 */
function seedActiveSurvey(slug: string, secret: string, daysAgo = 0, hours = 240) {
  const group = insertGroup(db, {
    name: slug,
    slug,
    secret,
    closeAfterHours: null,
    createdAt: new Date(),
  });
  const eveningDate = new Date(todayMidnightUtc().getTime() - daysAgo * 86400_000);
  const evening = insertEvening(db, {
    groupId: group.id,
    date: eveningDate,
    topic: null,
    notes: null,
    participantCount: null,
    createdAt: new Date(),
  });
  const survey = insertSurvey(db, {
    eveningId: evening.id,
    questions: JSON.stringify(STANDARD_QUESTIONS),
    closeAfterHours: hours,
    createdAt: new Date(),
  });
  activateSurvey(db, survey.id, computeClosesAt(eveningDate, hours), new Date());
  return { group, survey, token: `${slug}-${secret}` };
}

/** Eine vollständig gefüllte Abgabe (8 Noten, ein Freitext). */
function submission(): FormData {
  const f = new FormData();
  for (const q of STANDARD_QUESTIONS) {
    if (q.type === "schulnote") f.set(q.id, "2");
  }
  f.set("q9", "War gut.");
  return f;
}

/** Nur die acht Noten, kein Freitext — Freitexte sind freiwillig. */
function ratingsOnly(): FormData {
  const f = new FormData();
  for (const q of STANDARD_QUESTIONS) {
    if (q.type === "schulnote") f.set(q.id, "3");
  }
  return f;
}

/**
 * Dieselbe Nutzlast, aber gekennzeichnet als „aus dem Browser mit JavaScript"
 * (Entwurf 3.8) — genau das, was `Zettel.absenden` per `daten.set` tut. Der
 * Unterschied ist nicht Kosmetik: OHNE dieses Feld leitet die Action bei einer
 * Abweisung um, statt zu antworten, denn ohne JavaScript liest niemand den
 * Rückgabewert.
 */
function mitJs(f: FormData): FormData {
  f.set(JS_FELD, "1");
  return f;
}

beforeEach(() => {
  sqlite = new Database(":memory:");
  registerAuditFunctions(sqlite);
  sqlite.pragma("foreign_keys = ON");
  db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: "src/app/m/feedback/_db/migrations" });
  currentIp = "203.0.113.7";
  redirectMock.mockClear();
  cookieSetMock.mockClear();
  cookieDeleteMock.mockClear();
  revalidatePathMock.mockClear();
  authMock.mockReset();
  authMock.mockResolvedValue(null); // öffentliche Pfade: keine Sitzung
  // Standardlage: das Verzeichnis läuft und kennt niemanden. Jeder Test, der
  // etwas anderes braucht, sagt es selbst — so kann kein Test versehentlich vom
  // Verzeichnis eines vorherigen leben.
  verzeichnisListMock.mockReset();
  verzeichnisSearchMock.mockReset();
  verzeichnisFindByEmailMock.mockReset();
  verzeichnisListMock.mockResolvedValue({ status: "ok", people: [] });
  verzeichnisSearchMock.mockResolvedValue({ status: "ok", people: [] });
  verzeichnisFindByEmailMock.mockResolvedValue({ status: "ok", people: [] });
});
afterEach(() => sqlite.close());

describe("submitResponseAction: Ratelimit sperrt die eigene Gruppe nicht aus", () => {
  it("15 Abgaben derselben IP für dieselbe Umfrage in einer Minute gehen alle durch", async () => {
    // Der Kernfall: 15 Ehrenamtliche um 21:30 hinter EINER Vereins-WLAN-NAT-IP.
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 15; i++) {
      await submitResponseAction(token, submission());
    }

    expect(listResponses(db, survey.id)).toHaveLength(15);
  });

  it("bremst die 61. Abgabe derselben IP für dieselbe Umfrage im 10-Minuten-Fenster", async () => {
    // Die Obergrenze greift trotzdem — 60 pro 10 Minuten und Umfrage.
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 60; i++) {
      await submitResponseAction(token, submission());
    }
    expect(await submitResponseAction(token, mitJs(submission()))).toEqual({
      ok: false,
      code: "ratelimit",
    });

    expect(listResponses(db, survey.id)).toHaveLength(60);
  });

  it("zwei verschiedene Umfragen derselben IP haben getrennte Budgets", async () => {
    const { submitResponseAction } = await loadActions();
    const a = seedActiveSurvey("bereitschaft", "abc12");
    const b = seedActiveSurvey("jugendrotkreuz", "xyz98");

    for (let i = 0; i < 60; i++) {
      await submitResponseAction(a.token, submission());
    }
    expect(await submitResponseAction(a.token, mitJs(submission()))).toEqual({
      ok: false,
      code: "ratelimit",
    });

    // Umfrage B ist unberührt: eigener Schlüssel `${ip}|${surveyId}`.
    await submitResponseAction(b.token, submission());

    expect(listResponses(db, a.survey.id)).toHaveLength(60);
    expect(listResponses(db, b.survey.id)).toHaveLength(1);
  });
});

describe("submitResponseAction: Brute-Force-Schutz bleibt", () => {
  it("bremst die 11. Anfrage derselben IP mit unlesbarem Token in einer Minute", async () => {
    const { submitResponseAction } = await loadActions();
    seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 10; i++) {
      expect(await submitResponseAction("x", submission())).toEqual({ ok: false, code: "invalid" });
    }
    expect(await submitResponseAction("x", submission())).toEqual({ ok: false, code: "ratelimit" });
  });

  it("bremst die 11. Anfrage derselben IP mit falschem Secret in einer Minute", async () => {
    // Der geratene Secret-Fall — der Grund, warum überhaupt auf die IP gekeyt wird.
    const { submitResponseAction } = await loadActions();
    seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 10; i++) {
      expect(await submitResponseAction("bereitschaft-zzz99", submission())).toEqual({
        ok: false,
        code: "invalid",
      });
    }
    expect(await submitResponseAction("bereitschaft-zzz99", submission())).toEqual({
      ok: false,
      code: "ratelimit",
    });
  });

  it("ungültige Token verbrauchen kein Budget für gültige Abgaben derselben IP", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 10; i++) {
      expect(await submitResponseAction("bereitschaft-zzz99", submission())).toEqual({
        ok: false,
        code: "invalid",
      });
    }
    for (let i = 0; i < 15; i++) {
      await submitResponseAction(token, submission());
    }

    expect(listResponses(db, survey.id)).toHaveLength(15);
  });

  it("eine andere IP hat ein eigenes Brute-Force-Budget", async () => {
    const { submitResponseAction } = await loadActions();
    seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 10; i++) {
      expect(await submitResponseAction("x", submission())).toEqual({ ok: false, code: "invalid" });
    }
    currentIp = "198.51.100.4";
    expect(await submitResponseAction("x", submission())).toEqual({ ok: false, code: "invalid" });
  });
});

/**
 * Pflichtprüfung als LETZTE Linie (Entwurf 3.6, letzter Punkt): die Oberfläche
 * verhindert Lücken zweifach (Lückenspringer mit JS, `required` ohne JS) — der
 * Server prüft unabhängig davon, damit eine vollständig leere Absendung
 * strukturell unmöglich ist.
 */
describe("submitResponseAction: Pflichtnoten", () => {
  const RATING_IDS = STANDARD_QUESTIONS.filter((q) => q.type === "schulnote").map((q) => q.id);

  it("lehnt eine vollständig leere Absendung ab und nennt alle acht Fragen", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    expect(await submitResponseAction(token, mitJs(new FormData()))).toEqual({
      ok: false,
      code: "incomplete",
      missing: RATING_IDS,
    });

    expect(listResponses(db, survey.id)).toHaveLength(0);
    expect(cookieSetMock).not.toHaveBeenCalled();
    // Mit JavaScript wird NICHT umgeleitet: die Meldung gehört ins Formular,
    // sonst wären acht Noten und sechs Zeilen weg (Entwurf 3.8).
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("lehnt sieben von acht Noten ab und nennt genau die fehlende", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");
    const form = ratingsOnly();
    form.delete("q5");

    expect(await submitResponseAction(token, mitJs(form))).toEqual({
      ok: false,
      code: "incomplete",
      missing: ["q5"],
    });

    expect(listResponses(db, survey.id)).toHaveLength(0);
    expect(cookieSetMock).not.toHaveBeenCalled();
  });

  it("nimmt acht Noten ohne jeden Freitext an — Freitexte sind freiwillig", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    expect(await submitResponseAction(token, ratingsOnly())).toEqual({ ok: true });

    expect(listResponses(db, survey.id)).toHaveLength(1);
    expect(cookieSetMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith(`/f/${token}/thanks`);
  });

  it("zählt eine Note außerhalb 1–6 als fehlend, statt sie zu speichern", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");
    const form = ratingsOnly();
    form.set("q3", "99999");

    expect(await submitResponseAction(token, mitJs(form))).toEqual({
      ok: false,
      code: "incomplete",
      missing: ["q3"],
    });

    expect(listResponses(db, survey.id)).toHaveLength(0);
  });
});

/** Entwurf 3.7: 500 Zeichen sind die physische Grenze, serverseitig gespiegelt. */
describe("submitResponseAction: Zeichengrenze der Freitexte", () => {
  it("speichert von 600 Zeichen genau die ersten 500", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");
    const long = "a".repeat(600);
    const form = ratingsOnly();
    form.set("q9", long);

    expect(await submitResponseAction(token, form)).toEqual({ ok: true });

    const rows = listResponses(db, survey.id);
    expect(rows).toHaveLength(1);
    const answers = JSON.parse(rows[0]!.answers) as Record<string, unknown>;
    expect(answers.q9).toBe("a".repeat(500));
  });
});

/** Entwurf 3.8: `closed` gilt auch auf dem Submit-Pfad, nicht nur beim Anzeigen. */
describe("submitResponseAction: geschlossene Umfrage", () => {
  it("lehnt die Abgabe nach Fristablauf ab und schließt die Umfrage nach", async () => {
    const { submitResponseAction } = await loadActions();
    // Abend vor 10 Tagen, Frist eine Stunde nach dessen Tagesende → längst vorbei.
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12", 10, 1);

    expect(await submitResponseAction(token, mitJs(submission()))).toEqual({
      ok: false,
      code: "closed",
    });

    expect(listResponses(db, survey.id)).toHaveLength(0);
    expect(getSurvey(db, survey.id)!.status).toBe("closed");
    expect(cookieSetMock).not.toHaveBeenCalled();
  });

  it("meldet `none`, wenn die Gruppe gar keine aktive Umfrage hat", async () => {
    const { submitResponseAction } = await loadActions();
    const group = insertGroup(db, {
      name: "leer",
      slug: "leer",
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
    expect(group.id).toBeGreaterThan(0);

    expect(await submitResponseAction("leer-abc12", submission())).toEqual({
      ok: false,
      code: "none",
    });
    expect(cookieSetMock).not.toHaveBeenCalled();
  });
});

/**
 * DIE FEHLERPFADE HABEN ZWEI WEGE (Entwurf 3.8) — und der zweite war still.
 *
 * Der Rückgabewert dieser Action ist nur mit JavaScript lesbar. Ohne JavaScript
 * ist die Abgabe ein nativer POST: React ruft die Action, verwirft das Ergebnis
 * und rendert dieselbe Seite neu. Läuft die Frist mitten in der Sitzung ab, hieß
 * das bis hierher: acht Noten getippt, „Rückmeldung absenden" gedrückt — und kein
 * Pixel ändert sich. Deshalb leitet die Action OHNE JavaScript auf `?fehler=…`
 * um, und MIT JavaScript darf sie das gerade nicht: ein `redirect()` in einer vom
 * Client aufgerufenen Action navigiert, und dann sind alle Eingaben weg.
 */
describe("submitResponseAction: Fehlerpfade ohne JavaScript", () => {
  it("leitet bei abgelaufener Frist auf `?fehler=geschlossen` um", async () => {
    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12", 10, 1);

    await submitResponseAction(token, submission());

    expect(redirectMock).toHaveBeenCalledWith(`/f/${token}?fehler=${FEHLER_PARAMETER.closed}`);
    // Der Nachschluss passiert trotzdem — er ist eine Frage der Daten.
    expect(getSurvey(db, survey.id)!.status).toBe("closed");
    expect(listResponses(db, survey.id)).toHaveLength(0);
  });

  it("leitet beim Ratelimit auf `?fehler=ratelimit` um", async () => {
    const { submitResponseAction } = await loadActions();
    const { token } = seedActiveSurvey("bereitschaft", "abc12");

    for (let i = 0; i < 60; i++) await submitResponseAction(token, submission());
    redirectMock.mockClear();
    await submitResponseAction(token, submission());

    expect(redirectMock).toHaveBeenCalledWith(`/f/${token}?fehler=${FEHLER_PARAMETER.ratelimit}`);
  });

  it("leitet bei fehlenden Noten auf `?fehler=unvollstaendig` um", async () => {
    const { submitResponseAction } = await loadActions();
    const { token } = seedActiveSurvey("bereitschaft", "abc12");

    await submitResponseAction(token, new FormData());

    expect(redirectMock).toHaveBeenCalledWith(`/f/${token}?fehler=${FEHLER_PARAMETER.incomplete}`);
  });

  it("leitet MIT JavaScript nicht um, sondern antwortet — die Eingaben bleiben stehen", async () => {
    const { submitResponseAction } = await loadActions();
    const abgelaufen = seedActiveSurvey("bereitschaft", "abc12", 10, 1);
    const offen = seedActiveSurvey("jugendrotkreuz", "xyz98");

    expect(await submitResponseAction(abgelaufen.token, mitJs(submission()))).toEqual({
      ok: false,
      code: "closed",
    });
    // Das Budget vollmachen: diese 60 Abgaben werden ANGENOMMEN und springen
    // deshalb auf `/thanks` — der Erfolgssprung, nicht die Fehlerumleitung.
    for (let i = 0; i < 60; i++) await submitResponseAction(offen.token, submission());
    redirectMock.mockClear();
    expect(await submitResponseAction(offen.token, mitJs(submission()))).toEqual({
      ok: false,
      code: "ratelimit",
    });

    expect(redirectMock).not.toHaveBeenCalled();
  });

  /*
   * `none` und `invalid` brauchen keinen Parameter: der native POST rendert
   * dieselbe Route neu, und `page.tsx` liefert dann von selbst Zustand C bzw. F
   * (3.8). Eine Umleitung wäre hier ein zweiter Weg zum selben Bild — und der
   * `invalid`-Fall würde sie ausgerechnet einem Slug-Rater ausliefern.
   */
  it("leitet bei `none` und `invalid` NICHT um — C und F entstehen beim Neurendern", async () => {
    const { submitResponseAction } = await loadActions();
    insertGroup(db, {
      name: "leer",
      slug: "leer",
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });

    await submitResponseAction("leer-abc12", submission());
    await submitResponseAction("leer-zzz99", submission());
    await submitResponseAction("x", submission());

    expect(redirectMock).not.toHaveBeenCalled();
  });
});

/**
 * Anonymität (Entwurf 3.9): der Siegeltext sagt "keine Uhrzeit". Deshalb trägt
 * jede Antwort Mitternacht UTC des Abenddatums, nicht den Abgabezeitpunkt — bei
 * 15 Personen wäre die Sekunde sonst ein Deanonymisierungskanal.
 */
describe("submitResponseAction: Zeitstempel verrät die Uhrzeit nicht", () => {
  afterEach(() => vi.useRealTimers());

  it("zwei Abgaben im Abstand von Sekunden erhalten identisch das Abenddatum", async () => {
    // Nur Date fälschen: die Actions importieren dynamisch, ein voller
    // Timer-Fake hängt statt zu scheitern.
    vi.useFakeTimers({ toFake: ["Date"] });
    const eveningDate = todayMidnightUtc();
    vi.setSystemTime(new Date(eveningDate.getTime() + 20 * 3600_000)); // 20:00 UTC, Frist offen

    const { submitResponseAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    await submitResponseAction(token, submission());
    vi.setSystemTime(new Date(eveningDate.getTime() + 20 * 3600_000 + 5_000));
    await submitResponseAction(token, submission());

    const rows = listResponses(db, survey.id);
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.submittedAt.getTime()).toBe(eveningDate.getTime());
    }
  });
});

/**
 * HANDY-WEITERGABE (Entwurf 3.8).
 *
 * Handys werden in einer Gruppe herumgegeben. Die 24-Stunden-Cookie-Sperre machte
 * die zweite Abgabe am geteilten Gerät unmöglich — und zwar stumm. Diese Action
 * ist der Ausweg, und sie hat genau zwei Zusagen: das Cookie ist WEG (auch für
 * `path: "/"`, sonst liefert der Browser den Löschbefehl für den falschen Pfad
 * aus und die Sperre bleibt), und danach steht das Formular wieder da.
 */
describe("releaseDeviceAction: leerer Bogen für die nächste Person", () => {
  it("löscht das Cookie per `set` mit maxAge 0 und path /, nicht per `delete`", async () => {
    const { releaseDeviceAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    await releaseDeviceAction(token, survey.id);

    expect(cookieSetMock).toHaveBeenCalledWith(
      `feedback-${survey.id}`,
      "",
      expect.objectContaining({ maxAge: 0, path: "/" }),
    );
    expect(cookieDeleteMock).not.toHaveBeenCalled();
  });

  it("leitet auf das Formular derselben Gruppe, nicht auf die Danke-Seite", async () => {
    const { releaseDeviceAction } = await loadActions();
    const { token, survey } = seedActiveSurvey("bereitschaft", "abc12");

    await releaseDeviceAction(token, survey.id);

    expect(redirectMock).toHaveBeenCalledWith(`/f/${token}`);
  });

  /*
   * HIER STAND EIN TEST, DER NICHTS PRUEFEN KONNTE.
   *
   * "die naechste Abgabe derselben IP landet als eigene Zeile": zwei Abgaben mit
   * einem `releaseDeviceAction` dazwischen, erwartet zwei Zeilen. Er war gruen —
   * aber auch ohne die Freigabe. `submitResponseAction` LIEST das Dedup-Cookie
   * nie (es wird in dieser Datei nur gesetzt, gelesen wird es ausschliesslich in
   * page.tsx); zwei aufeinanderfolgende Abgaben ergeben immer zwei Zeilen. Der
   * Test konnte also nicht fehlschlagen, wenn die Freigabe kaputtgeht — genau die
   * Zusage, die er im Namen trug. Und solange der `cookies()`-Mock dieser Datei
   * `get: vi.fn()` ist, kann hier ueberhaupt keine Cookie-Zusage geprueft werden.
   *
   * Die beiden Zusagen liegen dort, wo sie fehlschlagen KOENNEN:
   *   - "zwei Abgaben derselben IP sind zwei Zeilen": oben, "15 Abgaben derselben
   *     IP …" (`toHaveLength(15)`) — strikt staerker.
   *   - "danach ist eine neue Abgabe moeglich": die Freigabe setzt `maxAge: 0`
   *     mit `path: "/"` und leitet aufs Formular (die zwei Tests direkt hier
   *     darueber), und ohne Cookie zeigt die Seite wieder den Bogen
   *     (page.test.tsx, "Zustand E — zeigt ohne Cookie wieder das Formular").
   */
});

/**
 * Ein angemeldeter Viewer, der Gruppenleitung EINER Gruppe ist: der Claim
 * `fachgruppen` trägt den Slug, `memberGroupIdsFor` löst ihn gegen `groups.slug`
 * auf. Dazu die Zugangsgruppe des Moduls — ohne sie ist die Zuordnung seit DRK-290
 * kein Zugang (vorher stand hier `groups: []`, und genau das war die Lücke).
 */
function alsGruppenleitung(slug: string): void {
  authMock.mockResolvedValue({ user: { id: "leitung-1", groups: ["feedback-nutzer"], fachgruppen: [slug] } });
}

/** Gruppe + Abend (`daysAgo` Tage zurück) + Umfrage im Zustand `draft`. */
function seedDraftSurvey(slug: string, daysAgo: number, hours: number) {
  const group = insertGroup(db, {
    name: slug,
    slug,
    secret: "abc12",
    closeAfterHours: null,
    createdAt: new Date(),
  });
  const eveningDate = new Date(todayMidnightUtc().getTime() - daysAgo * 86400_000);
  const evening = insertEvening(db, {
    groupId: group.id,
    date: eveningDate,
    topic: null,
    notes: null,
    participantCount: null,
    createdAt: new Date(),
  });
  const survey = insertSurvey(db, {
    eveningId: evening.id,
    questions: JSON.stringify(STANDARD_QUESTIONS),
    closeAfterHours: hours,
    createdAt: new Date(),
  });
  return { group, evening, survey, eveningDate };
}

/**
 * Fund 1.5/2: `activateSurveyAction` übergab `now` als `eveningDate`. Ein
 * Altbestands-Entwurf, der drei Tage später gestartet wird, bekam damit eine
 * Frist, die am KLICKZEITPUNKT hängt statt am Abenddatum — die Umfrage zu einem
 * Abend von Montag lief bis Donnerstag, weil sie am Mittwoch gestartet wurde.
 * Fristen kommen ausschließlich aus `computeClosesAt(evening.date, hours)`.
 */
describe("activateSurveyAction: die Frist hängt am Abenddatum, nicht am Klick", () => {
  it("Entwurf für einen Abend vor drei Tagen: closesAt richtet sich nach dem Abenddatum", async () => {
    const { activateSurveyAction } = await loadActions();
    const { survey, eveningDate } = seedDraftSurvey("bereitschaft", 3, 48);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(survey.id));
    await activateSurveyAction(f);

    const nachher = getSurvey(db, survey.id)!;
    expect(nachher.status).toBe("active");
    expect(nachher.closesAt).toEqual(computeClosesAt(eveningDate, 48));
    // Und ausdrücklich NICHT die Frist ab jetzt — sonst wäre der Defekt zurück.
    expect(nachher.closesAt).not.toEqual(computeClosesAt(todayMidnightUtc(), 48));
  });

  it("die Stunden kommen aus der Umfrage, das Datum aus dem Abend (kein Vermischen)", async () => {
    const { activateSurveyAction } = await loadActions();
    const { survey, eveningDate } = seedDraftSurvey("jugend", 10, 24);
    alsGruppenleitung("jugend");

    const f = new FormData();
    f.set("id", String(survey.id));
    await activateSurveyAction(f);

    expect(getSurvey(db, survey.id)!.closesAt).toEqual(computeClosesAt(eveningDate, 24));
  });
});

/**
 * Fund 1.5/4: revalidiert wurden `/m/feedback` und `/m/feedback/admin` — letztere
 * Route existiert wegen der Klammer-Route-Group `(admin)` NIE, und das Cockpit
 * `/m/feedback/groups/{id}` stand in keiner der beiden Listen. Nach dem Klick
 * zeigte dieselbe Seite den alten Zustand. `"layout"` schließt die Unterrouten ein.
 */
describe("revalidate: der Pfad schließt das Cockpit ein", () => {
  it("nach dem Starten einer Umfrage wird /m/feedback als layout revalidiert", async () => {
    const { activateSurveyAction } = await loadActions();
    const { survey } = seedDraftSurvey("bereitschaft", 1, 48);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(survey.id));
    await activateSurveyAction(f);

    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
    // Die nie existierende Route ist weg — sie war der Grund, warum niemand
    // gemerkt hat, dass das Cockpit fehlt.
    expect(revalidatePathMock).not.toHaveBeenCalledWith("/m/feedback/admin");
  });

  // Das Gegenstück „auch beim Beenden" stand hier vormals auf `closeSurveyAction`
  // (entfernt, Review Aufgabe 11 — kein Aufrufer, superseded durch
  // `beendeFeedbackAction`). Dieselbe Zusicherung existiert unverändert und
  // unabhängig im describe-Block „beendeFeedbackAction: der geplante
  // Schluss-Schritt" weiter unten — kein Verlust an Abdeckung, keine Kopie
  // nötig.
});

/**
 * EIN KLICK STATT FÜNF (Entwurf §2.3, §4.15/1). Der Hauptablauf war: Gruppe
 * öffnen → Abend-Formular absenden → Abend öffnen → „Umfrage erstellen" →
 * „Aktivieren". `createAndStartSurvey` (transaktional, `queries.ts:230`) hat das
 * Rezept längst — es fehlte nur der Aufrufer. Diese Action ist deshalb
 * absichtlich ein Zehnzeiler: sie parst, guardet und delegiert. Würde sie
 * `insertEvening` + `insertSurvey` + `activateSurvey` nachbauen, läge die
 * Ein-aktive-Invariante an zwei Stellen — und die zweite ist die ungetestete.
 */
describe("startFeedbackAction: Abend, aktive Umfrage und Frist in einem Klick", () => {
  /** Gruppe ohne eigene Frist — die Vorgabe DEFAULT_CLOSE_AFTER_HOURS greift. */
  function seedGroup(slug: string, closeAfterHours: number | null = null) {
    return insertGroup(db, {
      name: slug,
      slug,
      secret: "abc12",
      closeAfterHours,
      createdAt: new Date(),
    });
  }

  function startForm(groupId: number, over: Record<string, string> = {}): FormData {
    const f = new FormData();
    f.set("groupId", String(groupId));
    f.set("date", "2026-07-22");
    f.set("topic", "Erste Hilfe Auffrischung");
    f.set("participantCount", "20");
    for (const [k, v] of Object.entries(over)) f.set(k, v);
    return f;
  }

  it("ein Aufruf genügt: danach ist activeSurveyForGroup gesetzt", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    const ergebnis = await startFeedbackAction({ ok: true }, startForm(g.id));

    expect(ergebnis).toEqual({ ok: true });
    const laufend = activeSurveyForGroup(db, g.id);
    expect(laufend).toBeDefined();
    expect(laufend!.survey.status).toBe("active");
    expect(laufend!.survey.activatedAt).not.toBeNull();
    expect(laufend!.evening.topic).toBe("Erste Hilfe Auffrischung");
    expect(laufend!.evening.participantCount).toBe(20);
    // Mitternacht UTC, so wie `evenings.date` es speichert.
    expect(laufend!.evening.date).toEqual(new Date("2026-07-22T00:00:00Z"));
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("die Frist kommt aus computeClosesAt(evening.date, hours) und liegt nach dem Abend", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft", 48);
    alsGruppenleitung("bereitschaft");

    // Abend in der ZUKUNFT: eine Frist „jetzt + 48h" läge davor und wäre sofort
    // sichtbar falsch — genau der Fund 1.5/2 an der zweiten Stelle.
    const abend = new Date(todayMidnightUtc().getTime() + 7 * 86400_000);
    const iso = abend.toISOString().slice(0, 10);
    await startFeedbackAction({ ok: true }, startForm(g.id, { date: iso }));

    const laufend = activeSurveyForGroup(db, g.id)!;
    expect(laufend.survey.closesAt).toEqual(computeClosesAt(abend, 48));
    expect(laufend.survey.closesAt!.getTime()).toBeGreaterThan(abend.getTime());
    expect(laufend.survey.closesAt).not.toEqual(computeClosesAt(todayMidnightUtc(), 48));
  });

  it("ohne eigene Frist der Gruppe gilt DEFAULT_CLOSE_AFTER_HOURS", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft", null);
    alsGruppenleitung("bereitschaft");

    await startFeedbackAction({ ok: true }, startForm(g.id, { date: "2026-07-22" }));

    const laufend = activeSurveyForGroup(db, g.id)!;
    expect(laufend.survey.closeAfterHours).toBe(DEFAULT_CLOSE_AFTER_HOURS);
    expect(laufend.survey.closesAt).toEqual(
      computeClosesAt(new Date("2026-07-22T00:00:00Z"), DEFAULT_CLOSE_AFTER_HOURS),
    );
  });

  it("nutzt die Transaktion: bei laufender Umfrage bleibt danach genau EINE aktiv", async () => {
    const { startFeedbackAction } = await loadActions();
    const { group, survey } = seedActiveSurvey("bereitschaft", "abc12");
    alsGruppenleitung("bereitschaft");

    await startFeedbackAction({ ok: true }, startForm(group.id, { date: "2026-07-23" }));

    // Direkt per SQL gezählt: `activeSurveyForGroup` nutzt `.get()` und würde
    // eine verletzte Invariante stumm verdecken.
    const aktive = (
      sqlite
        .prepare(
          "SELECT COUNT(*) AS c FROM surveys s JOIN evenings e ON e.id = s.evening_id" +
            " WHERE e.group_id = ? AND s.status = 'active'",
        )
        .get(group.id) as { c: number }
    ).c;
    expect(aktive).toBe(1);
    expect(getSurvey(db, survey.id)!.status).toBe("closed");
    expect(activeSurveyForGroup(db, group.id)!.survey.id).not.toBe(survey.id);
  });

  it("fehlendes Datum: Fehler am Feld, Eingaben bleiben stehen, nichts wird angelegt", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    const ergebnis = await startFeedbackAction({ ok: true }, startForm(g.id, { date: "" }));

    // KEIN throw: eine technische Fehlerseite kann keinen Feldfehler tragen und
    // wirft die Eingaben weg.
    expect(ergebnis.ok).toBe(false);
    if (ergebnis.ok) throw new Error("unerreichbar");
    expect(ergebnis.fieldErrors.date).toBe("Wähl ein Datum.");
    expect(ergebnis.values.topic).toBe("Erste Hilfe Auffrischung");
    expect(ergebnis.values.participantCount).toBe("20");
    expect(activeSurveyForGroup(db, g.id)).toBeUndefined();
    expect(listEvenings(db, g.id)).toHaveLength(0);
    // Kein Erfolg, kein revalidate.
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("unlesbares Datum: ebenfalls Feldfehler statt Ausnahme", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    const ergebnis = await startFeedbackAction({ ok: true }, startForm(g.id, { date: "22.07.2026" }));

    expect(ergebnis.ok).toBe(false);
    if (ergebnis.ok) throw new Error("unerreichbar");
    expect(ergebnis.fieldErrors.date).toBeTruthy();
    expect(listEvenings(db, g.id)).toHaveLength(0);
  });

  it("eine fremde Gruppe wirft — eine Zugriffsverletzung ist kein Feldfehler", async () => {
    const { startFeedbackAction } = await loadActions();
    const fremd = seedGroup("jugendrotkreuz");
    alsGruppenleitung("bereitschaft");

    await expect(startFeedbackAction({ ok: true }, startForm(fremd.id))).rejects.toThrow();
    expect(listEvenings(db, fremd.id)).toHaveLength(0);
  });

  it("leere Teilnehmerzahl bleibt leer — es wird kein Nenner erfunden", async () => {
    const { startFeedbackAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    await startFeedbackAction({ ok: true }, startForm(g.id, { participantCount: "", topic: "" }));

    const laufend = activeSurveyForGroup(db, g.id)!;
    expect(laufend.evening.participantCount).toBeNull();
    expect(laufend.evening.topic).toBeNull();
  });
});

/**
 * HÖCHSTENS EIN DIENSTABEND JE GRUPPE UND TAG (DRK-429) — an den drei Formularen,
 * die vorher still einen zweiten Abend anlegten. Die Regel selbst prüft
 * `queries.test.ts`; hier geht es darum, dass sie als FELDFEHLER ankommt (§4.4)
 * und nicht als Wurf, der auf der technischen Fehlerseite endet.
 */
describe("Tagesregel an Starten, Nachtragen und Bearbeiten (DRK-429)", () => {
  const tag = (iso: string) => new Date(`${iso}T00:00:00Z`);
  function lage(status: "planned" | "held" | "cancelled") {
    const group = insertGroup(db, { name: "B", slug: "bereitschaft", secret: "abc12", closeAfterHours: null, createdAt: new Date() });
    const abend = insertEvening(db, {
      groupId: group.id,
      date: tag("2026-07-22"),
      topic: "Geplant",
      notes: null,
      participantCount: null,
      status,
      createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");
    return { group, abend };
  }
  function form(felder: Record<string, string | number>): FormData {
    const f = new FormData();
    for (const [k, v] of Object.entries(felder)) f.set(k, String(v));
    return f;
  }

  it("Umfrage starten übernimmt den geplanten Abend desselben Tages", async () => {
    const { startFeedbackAction } = await loadActions();
    const { group, abend } = lage("planned");

    const ergebnis = await startFeedbackAction(
      FORM_START,
      form({ groupId: group.id, date: "2026-07-22", topic: "", participantCount: "14" }),
    );

    expect(ergebnis).toEqual({ ok: true });
    expect(listEvenings(db, group.id)).toHaveLength(1);
    const laufend = activeSurveyForGroup(db, group.id)!;
    expect(laufend.evening.id).toBe(abend.id);
    expect(laufend.evening.status).toBe("held");
    expect(laufend.evening.topic).toBe("Geplant");
    expect(laufend.evening.participantCount).toBe(14);
  });

  it.each([
    ["held", "schon einen Dienstabend"],
    ["cancelled", "abgesagter Abend"],
  ] as const)("Umfrage starten meldet einen %s-Abend am Datum", async (status, text) => {
    const { startFeedbackAction } = await loadActions();
    const { group } = lage(status);

    const ergebnis = await startFeedbackAction(
      FORM_START,
      form({ groupId: group.id, date: "2026-07-22", topic: "Funk", participantCount: "" }),
    );

    expect(ergebnis.ok).toBe(false);
    if (ergebnis.ok) return;
    expect(ergebnis.fieldErrors.date).toContain(text);
    expect(ergebnis.values.topic).toBe("Funk");
    expect(listEvenings(db, group.id)).toHaveLength(1);
    expect(activeSurveyForGroup(db, group.id)).toBeUndefined();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("Nachtragen meldet einen belegten Tag am Datum und legt nichts an", async () => {
    const { createEveningAction } = await loadActions();
    const { group } = lage("planned");

    const ergebnis = await createEveningAction(
      FORM_START,
      form({ groupId: group.id, date: "2026-07-22", topic: "Funk", participantCount: "9" }),
    );

    expect(ergebnis).toMatchObject({
      ok: false,
      fieldErrors: { date: expect.stringContaining("Kommende Abende") },
      values: { date: "2026-07-22", topic: "Funk", participantCount: "9" },
    });
    expect(listEvenings(db, group.id)).toHaveLength(1);
  });

  it("Nachtragen legt an einem freien Tag an", async () => {
    const { createEveningAction } = await loadActions();
    const { group } = lage("held");

    const ergebnis = await createEveningAction(
      FORM_START,
      form({ groupId: group.id, date: "2026-07-15", topic: "Funk", participantCount: "9" }),
    );

    expect(ergebnis).toEqual({ ok: true });
    const neu = listEvenings(db, group.id).find((e) => e.topic === "Funk")!;
    expect(neu).toMatchObject({ status: "held", participantCount: 9, date: tag("2026-07-15") });
  });

  it("Nachtragen meldet ein fehlendes Datum am Feld, statt zu werfen", async () => {
    const { createEveningAction } = await loadActions();
    const { group } = lage("held");
    const ergebnis = await createEveningAction(FORM_START, form({ groupId: group.id, date: "" }));
    expect(ergebnis).toMatchObject({ ok: false, fieldErrors: { date: "Wähl ein Datum." } });
  });

  it("Bearbeiten meldet das Verschieben auf einen belegten Tag und ändert nichts", async () => {
    const { updateEveningAction } = await loadActions();
    const { group } = lage("held");
    const zweiter = insertEvening(db, {
      groupId: group.id,
      date: tag("2026-07-29"),
      topic: "Zweiter",
      notes: null,
      participantCount: null,
      createdAt: new Date(),
    });

    const ergebnis = await updateEveningAction(
      FORM_START,
      form({ id: zweiter.id, date: "2026-07-22", topic: "Geändert" }),
    );

    expect(ergebnis).toMatchObject({
      ok: false,
      fieldErrors: { date: expect.stringContaining("schon einen Dienstabend") },
      values: { date: "2026-07-22", topic: "Geändert" },
    });
    expect(getEvening(db, zweiter.id)).toMatchObject({ date: tag("2026-07-29"), topic: "Zweiter" });
  });
});

describe("beendeFeedbackAction: der geplante Schluss-Schritt", () => {
  it("schließt genau die genannte Umfrage und revalidiert das Cockpit", async () => {
    const { beendeFeedbackAction } = await loadActions();
    const { survey } = seedActiveSurvey("bereitschaft", "abc12");
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("surveyId", String(survey.id));
    await beendeFeedbackAction(f);

    const nachher = getSurvey(db, survey.id)!;
    expect(nachher.status).toBe("closed");
    expect(nachher.closedAt).not.toBeNull();
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("eine fremde Gruppe wirft", async () => {
    const { beendeFeedbackAction } = await loadActions();
    const fremd = seedActiveSurvey("jugendrotkreuz", "xyz98");
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("surveyId", String(fremd.survey.id));
    await expect(beendeFeedbackAction(f)).rejects.toThrow();
    expect(getSurvey(db, fremd.survey.id)!.status).toBe("active");
  });
});

/**
 * DIENSTABENDE VORAUS PLANEN UND AM ABEND FREIGEBEN (DRK-426). Vier Actions,
 * die zusammen EINEN Zustand verhindern müssen: ein Abend, der als gelaufen
 * gilt und keine Umfrage hat. Von einem nachgetragenen Abend wäre er nicht
 * mehr zu unterscheiden, und die Auswertung zählte ihn als Abend ohne
 * Rücklauf.
 */
/** Gruppe + ein vorausgeplanter Abend (`planned`), ohne Umfrage. */
function seedGeplanterAbend(slug: string, tageVoraus = 7, closeAfterHours: number | null = 48) {
  const group = insertGroup(db, {
    name: slug,
    slug,
    secret: "abc12",
    closeAfterHours,
    createdAt: new Date(),
  });
  const date = new Date(todayMidnightUtc().getTime() + tageVoraus * 86400_000);
  const evening = insertEvening(db, {
    groupId: group.id,
    date,
    topic: "Kartenkunde",
    notes: null,
    participantCount: null,
    status: "planned",
    createdAt: new Date(),
  });
  return { group, evening, date };
}

describe("planEveningsAction: einen Abend im Voraus eintragen", () => {
  function seedGroup(slug: string) {
    return insertGroup(db, {
      name: slug,
      slug,
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
  }
  function planForm(groupId: number, over: Record<string, string> = {}): FormData {
    const f = new FormData();
    f.set("groupId", String(groupId));
    f.set("date", "2026-10-06");
    f.set("topic", "Funkübung");
    for (const [k, v] of Object.entries(over)) f.set(k, v);
    return f;
  }

  it("legt genau einen geplanten Abend an und revalidiert das Cockpit", async () => {
    const { planEveningsAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    await planEveningsAction(planForm(g.id));

    const abende = listEvenings(db, g.id);
    expect(abende.map((e) => e.date.toISOString().slice(0, 10))).toEqual(["2026-10-06"]);
    expect(abende[0].status).toBe("planned");
    expect(abende[0].topic).toBe("Funkübung");
    // Keine Umfrage: der QR-Code der Gruppe darf nicht schon Wochen vorher auf
    // eine Erhebung zeigen — freigegeben wird am Abend selbst.
    expect(getSurveyByEvening(db, abende[0].id)).toBeUndefined();
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("ignoriert Serienfelder eines alten Formulars — es bleibt bei einem Abend", async () => {
    // Ein Browser mit einer Seite von vor dem Rückbau schickt noch `bis` und
    // `rhythmus`. Beides darf nichts mehr bewirken.
    const { planEveningsAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    await planEveningsAction(planForm(g.id, { bis: "2026-10-27", rhythmus: "woche" }));

    expect(listEvenings(db, g.id)).toHaveLength(1);
  });

  it("legt an einem schon belegten Tag keinen zweiten Abend an", async () => {
    const { planEveningsAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    await planEveningsAction(planForm(g.id));
    await planEveningsAction(planForm(g.id, { topic: "Doppelt" }));

    const abende = listEvenings(db, g.id);
    expect(abende).toHaveLength(1);
    expect(abende[0].topic).toBe("Funkübung");
  });

  it("wirft ohne Datum und legt dabei nichts an", async () => {
    const { planEveningsAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    alsGruppenleitung("bereitschaft");

    await expect(planEveningsAction(planForm(g.id, { date: "" }))).rejects.toThrow();

    expect(listEvenings(db, g.id)).toEqual([]);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("eine fremde Gruppe wirft", async () => {
    const { planEveningsAction } = await loadActions();
    const fremd = seedGroup("jugendrotkreuz");
    alsGruppenleitung("bereitschaft");

    await expect(planEveningsAction(planForm(fremd.id))).rejects.toThrow();
    expect(listEvenings(db, fremd.id)).toEqual([]);
  });
});

describe("freigebenAction: aus dem Termin wird ein Dienstabend", () => {
  it("setzt den Abend auf `held`, startet die Umfrage und ankert die Frist am Abenddatum", async () => {
    const { freigebenAction } = await loadActions();
    // ⚠️ GESTERN, nicht eine Woche zurück und nicht voraus — die Freigabe hat
    // zwei Zeitriegel, und nur dazwischen ist sie erlaubt: vor dem Tag des
    // Dienstes gar nicht, nach Ablauf der Frist auch nicht. Der Morgen danach
    // liegt in der Lücke, und er taugt für diese Zusicherung besser als heute:
    // `computeClosesAt(gestern, 48)` und `computeClosesAt(heute, 48)` liegen
    // einen vollen Tag auseinander, ein verwechselter Anker fiele also auf.
    const { group, evening, date } = seedGeplanterAbend("bereitschaft", -1, 48);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await freigebenAction(f);

    expect(getEvening(db, evening.id)!.status).toBe("held");
    const laufend = activeSurveyForGroup(db, group.id)!;
    expect(laufend.evening.id).toBe(evening.id);
    expect(laufend.survey.status).toBe("active");
    expect(laufend.survey.closeAfterHours).toBe(48);
    expect(laufend.survey.closesAt).toEqual(computeClosesAt(date, 48));
    // Und ausdrücklich NICHT ab dem Klickzeitpunkt.
    expect(laufend.survey.closesAt).not.toEqual(computeClosesAt(todayMidnightUtc(), 48));
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("WIRFT VOR DEM TERMIN — ein Dezemberabend wird im September nicht gelaufen", async () => {
    /*
     * Die Freigabe setzt den Abend auf `held`, und `held` heißt überall in
     * diesem Modul „hat stattgefunden": das Cockpit zählt ihn als erfassten
     * Dienstabend, die Übersicht als „letzter Abend", die Excel-Mappe als
     * Zeile der Auswertung. Ein Klick auf die falsche Zeile der Jahresplanung
     * hätte also die Historie verfälscht UND die tatsächlich laufende Umfrage
     * geschlossen — der QR-Code im Gerätehaus zeigte danach auf die Erhebung
     * eines Abends, der noch gar nicht war.
     */
    const { freigebenAction } = await loadActions();
    const { group, evening } = seedGeplanterAbend("bereitschaft", 7);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await expect(freigebenAction(f)).rejects.toThrow();

    expect(getEvening(db, evening.id)!.status).toBe("planned");
    expect(activeSurveyForGroup(db, group.id)).toBeUndefined();
  });

  it("WIRFT NACH ABLAUF DER FRIST — sonst entstünde ein toter Bogen", async () => {
    /*
     * `computeClosesAt` ankert am ABENDDATUM, nicht am Klick. Ein vergessener
     * Termin von letzter Woche bekäme also eine Frist in der VERGANGENHEIT, und
     * der erste öffentliche Aufruf faltete den Bogen sofort auf `closed`.
     * Herausgekommen wäre das Schlechteste aus beidem: die tatsächlich laufende
     * Umfrage beendet, nichts Brauchbares an ihrer Stelle, und eine
     * Bestätigung, die „ab sofort kann geantwortet werden" versprochen hat.
     */
    const { freigebenAction } = await loadActions();
    const { group, evening } = seedGeplanterAbend("bereitschaft", -7, 48);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await expect(freigebenAction(f)).rejects.toThrow();

    expect(getEvening(db, evening.id)!.status).toBe("planned");
    expect(activeSurveyForGroup(db, group.id)).toBeUndefined();
  });

  it("gibt AM Tag des Termins frei — die Grenze ist einschließlich", async () => {
    // Die Gegenprobe zum Riegel darüber, und sie ist der eigentliche Normalfall:
    // freigegeben wird um 19:30 am Abend des Dienstes. Ein Vergleich, der den
    // Tag selbst ausschlösse, hätte das Feature unbenutzbar gemacht.
    const { freigebenAction } = await loadActions();
    const { evening } = seedGeplanterAbend("bereitschaft", 0);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await freigebenAction(f);

    expect(getEvening(db, evening.id)!.status).toBe("held");
  });

  it("wirft für einen Abend, der schon gelaufen ist", async () => {
    // Der Riegel gegen das Wiederöffnen: ohne ihn ließe sich über ein
    // nachgebautes Formular die Umfrage eines längst gelaufenen Abends wieder
    // aufmachen. Sie schlösse dabei die gerade laufende — der QR-Code im
    // Gerätehaus zeigte danach auf eine Erhebung von vorletztem Monat, und die
    // Rückmeldungen des heutigen Abends landeten an einem Datum, an dem sie
    // niemand sucht.
    const { freigebenAction } = await loadActions();
    const { group, survey: laufende } = seedActiveSurvey("bereitschaft", "abc12");
    const alt = insertEvening(db, {
      groupId: group.id,
      date: new Date(todayMidnightUtc().getTime() - 60 * 86400_000),
      topic: "Vorletzter Monat",
      notes: null,
      participantCount: null,
      createdAt: new Date(),
    });
    const alteUmfrage = insertSurvey(db, {
      eveningId: alt.id,
      questions: JSON.stringify(STANDARD_QUESTIONS),
      closeAfterHours: 48,
      createdAt: new Date(),
    });
    setSurveyStatus(db, alteUmfrage.id, "closed", { closedAt: new Date() });
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(alt.id));
    await expect(freigebenAction(f)).rejects.toThrow();

    expect(getEvening(db, alt.id)!.status).toBe("held");
    expect(getSurvey(db, alteUmfrage.id)!.status).toBe("closed");
    expect(activeSurveyForGroup(db, group.id)!.survey.id).toBe(laufende.id);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("eine fremde Gruppe wirft — und der Abend bleibt ein Termin", async () => {
    const { freigebenAction } = await loadActions();
    const fremd = seedGeplanterAbend("jugendrotkreuz");
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(fremd.evening.id));
    await expect(freigebenAction(f)).rejects.toThrow();

    expect(getEvening(db, fremd.evening.id)!.status).toBe("planned");
    expect(getSurveyByEvening(db, fremd.evening.id)).toBeUndefined();
    expect(activeSurveyForGroup(db, fremd.group.id)).toBeUndefined();
  });
});

/**
 * ERST DAS LIVE-QUIZ, DANN DIE UMFRAGE — die Reihenfolge eines echten Abends. Das Quiz setzt
 * den Abend von heute auf `held` (`starteOderHoleRunde`); beide Wege, die das Cockpit für die
 * Umfrage anbietet, müssen ihn danach übernehmen statt abzuweisen.
 */
describe("Quiz, dann Umfrage: Starten und Freigeben übernehmen den Quizabend", () => {
  async function quizHeute(slug: string, geplant: boolean) {
    const { legeQuizAn, starteOderHoleRunde } = await import("./_db/quiz");
    const group = insertGroup(db, { name: slug, slug, secret: "abc12", closeAfterHours: null, createdAt: new Date() });
    const jetzt = new Date();
    const heute = new Date(`${kalendertagInZone(jetzt)}T00:00:00Z`);
    const termin = geplant
      ? insertEvening(db, {
          groupId: group.id, date: heute, topic: "Kartenkunde", notes: null,
          participantCount: null, status: "planned", createdAt: new Date(),
        })
      : null;
    const quiz = legeQuizAn(db, {
      groupId: group.id, titel: "Funk", modus: "lagebild", jetzt,
      fragen: [{ text: "Wie viel?", typ: "einfach", optionen: ["A", "B"], richtig: [0] }],
    });
    const runde = starteOderHoleRunde(db, quiz, jetzt);
    alsGruppenleitung(slug);
    return { group, termin, runde, iso: kalendertagInZone(jetzt) };
  }
  function startForm(groupId: number, date: string): FormData {
    const f = new FormData();
    f.set("groupId", String(groupId));
    f.set("date", date);
    f.set("topic", "");
    f.set("participantCount", "9");
    return f;
  }

  it.each([
    ["ohne Abend", false],
    ["mit geplantem Abend", true],
  ] as const)("Umfrage starten nach dem Quiz (%s) startet am Quizabend", async (_name, geplant) => {
    const { startFeedbackAction } = await loadActions();
    const { group, runde, iso } = await quizHeute("bereitschaft", geplant);
    expect(getEvening(db, runde.eveningId)!.status).toBe("held");

    const ergebnis = await startFeedbackAction(FORM_START, startForm(group.id, iso));

    expect(ergebnis).toEqual({ ok: true });
    expect(listEvenings(db, group.id)).toHaveLength(1);
    const laufend = activeSurveyForGroup(db, group.id)!;
    expect(laufend.evening.id).toBe(runde.eveningId);
    expect(laufend.evening.participantCount).toBe(9);
    if (geplant) expect(laufend.evening.topic).toBe("Kartenkunde");
  });

  it("Freigeben nach dem Quiz (veraltete Seite mit dem Termin) startet die Umfrage", async () => {
    const { freigebenAction } = await loadActions();
    const { group, termin, runde } = await quizHeute("bereitschaft", true);
    expect(runde.eveningId).toBe(termin!.id);

    const f = new FormData();
    f.set("eveningId", String(termin!.id));
    await freigebenAction(f);

    expect(activeSurveyForGroup(db, group.id)!.evening.id).toBe(termin!.id);
    expect(getEvening(db, termin!.id)!.status).toBe("held");
  });

  it("Freigeben eines gelaufenen Abends ohne Umfrage und ohne Quizrunde wirft weiter", async () => {
    const { freigebenAction } = await loadActions();
    const group = insertGroup(db, { name: "B", slug: "bereitschaft", secret: "abc12", closeAfterHours: null, createdAt: new Date() });
    const eve = insertEvening(db, {
      groupId: group.id, date: todayMidnightUtc(), topic: null, notes: null,
      participantCount: null, status: "held", createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");
    const f = new FormData();
    f.set("eveningId", String(eve.id));
    await expect(freigebenAction(f)).rejects.toThrow("nur für geplante Abende");
    expect(getSurveyByEvening(db, eve.id)).toBeUndefined();
  });
});

/**
 * ABSAGEN UND WIEDER ANSETZEN — zwei Actions statt einer mit `status`-Feld, und
 * beide prüfen die AUSGANGSLAGE. Das ist der Riegel: ein allgemeiner
 * Statussetzer nähme aus einem manipulierten Formular auch `held` entgegen und
 * erzeugte genau den Zustand, den es nicht geben darf — ein Abend, der als
 * gelaufen gilt, aber keine Umfrage hat.
 */
describe("absagenAction / wiederAnsetzenAction", () => {
  it("sagt einen geplanten Abend ab und setzt ihn wieder an", async () => {
    const { absagenAction, wiederAnsetzenAction } = await loadActions();
    const { evening } = seedGeplanterAbend("bereitschaft");
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await absagenAction(f);
    expect(getEvening(db, evening.id)!.status).toBe("cancelled");
    // Der Abend BLEIBT stehen: „an dem Tag war kein Dienst" ist eine Auskunft,
    // eine fehlende Zeile ist keine.
    expect(listEvenings(db, evening.groupId)).toHaveLength(1);
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");

    await wiederAnsetzenAction(f);
    expect(getEvening(db, evening.id)!.status).toBe("planned");
  });

  it("absagenAction wirft bei einem Abend, der nicht mehr geplant ist", async () => {
    // Der zweite Klick auf einen inzwischen freigegebenen Abend. Ohne die
    // Prüfung würde er wieder zum Termin — die laufende Umfrage bliebe stehen
    // und hinge an einem Abend, der laut Liste erst noch kommt.
    const { freigebenAction, absagenAction } = await loadActions();
    // Heute, sonst verweigert `freigebenAction` die Vorbereitung dieses Tests.
    const { group, evening } = seedGeplanterAbend("bereitschaft", 0);
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await freigebenAction(f);

    await expect(absagenAction(f)).rejects.toThrow();
    expect(getEvening(db, evening.id)!.status).toBe("held");
    expect(activeSurveyForGroup(db, group.id)!.evening.id).toBe(evening.id);
  });

  it("wiederAnsetzenAction wirft bei einem Abend, der nicht abgesagt ist", async () => {
    // Die Gegenrichtung desselben Riegels: „wieder ansetzen" ist die Rücknahme
    // einer Absage, kein zweiter Weg, einen gelaufenen Abend umzuwidmen.
    const { wiederAnsetzenAction } = await loadActions();
    const { evening } = seedGeplanterAbend("bereitschaft");
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("eveningId", String(evening.id));
    await expect(wiederAnsetzenAction(f)).rejects.toThrow();
    expect(getEvening(db, evening.id)!.status).toBe("planned");
  });

  it("beide werfen für eine fremde Gruppe", async () => {
    const { absagenAction, wiederAnsetzenAction } = await loadActions();
    const geplant = seedGeplanterAbend("jugendrotkreuz");
    const abgesagt = insertEvening(db, {
      groupId: geplant.group.id,
      date: new Date(todayMidnightUtc().getTime() + 14 * 86400_000),
      topic: null,
      notes: null,
      participantCount: null,
      status: "cancelled",
      createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");

    const a = new FormData();
    a.set("eveningId", String(geplant.evening.id));
    await expect(absagenAction(a)).rejects.toThrow();
    const b = new FormData();
    b.set("eveningId", String(abgesagt.id));
    await expect(wiederAnsetzenAction(b)).rejects.toThrow();

    expect(getEvening(db, geplant.evening.id)!.status).toBe("planned");
    expect(getEvening(db, abgesagt.id)!.status).toBe("cancelled");
  });
});

/** Suite-Admin: `groups` trägt die Suite-Admin-Gruppe, `fachgruppen` ist leer. */
function alsAdmin(): void {
  authMock.mockResolvedValue({
    user: { id: "admin-1", groups: ["feedback-admin"], fachgruppen: [] },
  });
}

/**
 * ZONE e — GRUPPE BEARBEITEN (Entwurf §2.6, §4.4). Die Action hatte keinen
 * Aufrufer und deshalb auch keine Feldfehler: sie schrieb, was ankam, und einen
 * leeren Namen ebenso still wie eine unlesbare Frist.
 *
 * `slug` ist NICHT editierbar (§2.6): er steckt in jedem gedruckten QR-Code. Ein
 * Slug-Wechsel ist funktional dasselbe wie „Neues Secret erzeugen" und gehört
 * nicht in ein Speichern-Formular — die Action muss das Feld deshalb ignorieren,
 * auch wenn es im POST steht.
 */
describe("updateGroupAction: Name und Frist ändern, Slug nie", () => {
  function seedGroup(slug = "bereitschaft", closeAfterHours: number | null = 48) {
    return insertGroup(db, {
      name: "Bereitschaft",
      slug,
      secret: "abc12",
      closeAfterHours,
      createdAt: new Date(),
    });
  }
  function form(id: number, over: Record<string, string> = {}): FormData {
    const f = new FormData();
    f.set("id", String(id));
    f.set("name", "Bereitschaft Mitte");
    f.set("closeAfterHours", "72");
    for (const [k, v] of Object.entries(over)) f.set(k, v);
    return f;
  }

  it("speichert Name und Standard-Schließfrist", async () => {
    const { updateGroupAction } = await loadActions();
    const g = seedGroup();
    alsGruppenleitung("bereitschaft");

    const ergebnis = await updateGroupAction({ ok: true }, form(g.id));

    expect(ergebnis.ok).toBe(true);
    const nachher = getGroup(db, g.id)!;
    expect(nachher.name).toBe("Bereitschaft Mitte");
    expect(nachher.closeAfterHours).toBe(72);
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("ignoriert ein mitgeschicktes slug-Feld — der Slug steht auf jedem Aushang", async () => {
    const { updateGroupAction } = await loadActions();
    const g = seedGroup();
    alsGruppenleitung("bereitschaft");

    await updateGroupAction({ ok: true }, form(g.id, { slug: "neuer-slug" }));

    expect(getGroup(db, g.id)!.slug).toBe("bereitschaft");
  });

  it("leerer Name: Fehler am Feld, nichts geschrieben, nichts revalidiert", async () => {
    const { updateGroupAction } = await loadActions();
    const g = seedGroup();
    alsGruppenleitung("bereitschaft");

    const ergebnis = await updateGroupAction({ ok: true }, form(g.id, { name: "  " }));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.name).toBeTruthy();
    expect(ergebnis.values.closeAfterHours).toBe("72"); // Eingaben gehen nicht verloren
    expect(getGroup(db, g.id)!.name).toBe("Bereitschaft");
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("unlesbare Frist: Fehler am Feld statt stillem Zurücksetzen auf die Vorgabe", async () => {
    const { updateGroupAction } = await loadActions();
    const g = seedGroup("bereitschaft", 48);
    alsGruppenleitung("bereitschaft");

    const ergebnis = await updateGroupAction({ ok: true }, form(g.id, { closeAfterHours: "x" }));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.closeAfterHours).toBeTruthy();
    expect(getGroup(db, g.id)!.closeAfterHours).toBe(48);
  });

  it("leere Frist heisst Vorgabe-benutzen und ist kein Fehler", async () => {
    const { updateGroupAction } = await loadActions();
    const g = seedGroup("bereitschaft", 48);
    alsGruppenleitung("bereitschaft");

    const ergebnis = await updateGroupAction({ ok: true }, form(g.id, { closeAfterHours: "" }));

    expect(ergebnis.ok).toBe(true);
    expect(getGroup(db, g.id)!.closeAfterHours).toBeNull();
  });

  it("eine fremde Gruppe wirft — eine Zugriffsverletzung ist kein Feldfehler", async () => {
    const { updateGroupAction } = await loadActions();
    const fremd = seedGroup("jugendrotkreuz");
    alsGruppenleitung("bereitschaft");

    await expect(updateGroupAction({ ok: true }, form(fremd.id))).rejects.toThrow();
    expect(getGroup(db, fremd.id)!.name).toBe("Bereitschaft");
  });
});

/**
 * GRUPPE LÖSCHEN (Entwurf §2.6 Punkt 3, §4.6) — die destruktivste Action des
 * Moduls, und bis hierher die einzige ohne einen einzigen Verhaltenstest. Eine
 * Mutationsprobe belegte die Lücke: `deleteGroupAction` auf einen leeren Rumpf
 * reduziert (ohne Guard, ohne `deleteGroup`) blieb die ganze Suite grün.
 *
 * DREI ZUSAGEN, DIE STILL BRECHEN KÖNNEN:
 *
 * 1. SIE IST ADMIN-SACHE, nicht Sache der Gruppenleitung (Spec-IA: „‚Gruppe
 *    löschen' (Admin)"). Mit `guardGroup` statt `guardAdmin` löschte jede
 *    Gruppenleitung ihre eigene Bereitschaft samt allen Dienstabenden und allen
 *    Rückmeldungen — ohne dass jemand mit Admin-Rolle beteiligt war.
 * 2. GELÖSCHT WIRD MIT KASKADE: Abende, Umfragen und Rückmeldungen gehen mit
 *    (ON DELETE cascade, Migration 0000). Ein `deleteGroup` ohne Wirkung wäre
 *    grün gegen einen Spion, aber die Gruppe stünde noch da.
 * 3. GELÖSCHT WIRD GENAU EINE GRUPPE. Verliert `deleteGroup` bei einem
 *    Drizzle-Update seine `where`-Klausel, räumt ein Klick die ganze Tabelle —
 *    nur eine zweite, unbeteiligte Gruppe im Prüfstand macht das sichtbar.
 */
describe("deleteGroupAction: Admin-Sache, mit Kaskade, genau eine Gruppe", () => {
  function seedGruppeMitAbend(slug: string, name: string) {
    const group = insertGroup(db, {
      name,
      slug,
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
    const evening = insertEvening(db, {
      groupId: group.id,
      date: todayMidnightUtc(),
      topic: "Funkübung",
      notes: null,
      participantCount: 18,
      createdAt: new Date(),
    });
    const survey = insertSurvey(db, {
      eveningId: evening.id,
      questions: JSON.stringify(STANDARD_QUESTIONS),
      closeAfterHours: 48,
      createdAt: new Date(),
    });
    insertResponse(db, survey.id, { q1: 2 }, new Date());
    return { group, evening, survey };
  }
  const form = (id: number): FormData => {
    const f = new FormData();
    f.set("id", String(id));
    return f;
  };

  it("der Admin löscht die Gruppe samt Abenden, Umfragen und Rückmeldungen", async () => {
    const { deleteGroupAction } = await loadActions();
    const ziel = seedGruppeMitAbend("bereitschaft", "Bereitschaft Mitte");
    const unbeteiligt = seedGruppeMitAbend("jugendrotkreuz", "Jugendrotkreuz");
    alsAdmin();

    await deleteGroupAction(form(ziel.group.id));

    expect(getGroup(db, ziel.group.id)).toBeUndefined();
    expect(listEvenings(db, ziel.group.id)).toEqual([]);
    expect(getEvening(db, ziel.evening.id)).toBeUndefined();
    expect(getSurvey(db, ziel.survey.id)).toBeUndefined();
    expect(listResponses(db, ziel.survey.id)).toEqual([]);
    // Ohne Revalidierung stünde die gelöschte Gruppe auf dem Einstieg weiter.
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");

    // Die zweite Gruppe ist der Zeuge gegen ein verlorenes `where`.
    expect(getGroup(db, unbeteiligt.group.id)!.name).toBe("Jugendrotkreuz");
    expect(listEvenings(db, unbeteiligt.group.id)).toHaveLength(1);
    expect(listResponses(db, unbeteiligt.survey.id)).toHaveLength(1);
  });

  it("NEGATIVTEST: eine Gruppenleitung darf nicht einmal die EIGENE Gruppe löschen", async () => {
    const { deleteGroupAction } = await loadActions();
    const eigen = seedGruppeMitAbend("bereitschaft", "Bereitschaft Mitte");
    alsGruppenleitung("bereitschaft");

    await expect(deleteGroupAction(form(eigen.group.id))).rejects.toThrow();

    // Nicht nur der Wurf zählt: die Gruppe MUSS danach noch stehen.
    expect(getGroup(db, eigen.group.id)!.name).toBe("Bereitschaft Mitte");
    expect(listEvenings(db, eigen.group.id)).toHaveLength(1);
    expect(listResponses(db, eigen.survey.id)).toHaveLength(1);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("NEGATIVTEST: eine fremde Gruppe wirft und bleibt vollständig stehen", async () => {
    const { deleteGroupAction } = await loadActions();
    const fremd = seedGruppeMitAbend("jugendrotkreuz", "Jugendrotkreuz");
    alsGruppenleitung("bereitschaft");

    await expect(deleteGroupAction(form(fremd.group.id))).rejects.toThrow();
    expect(getGroup(db, fremd.group.id)!.name).toBe("Jugendrotkreuz");
    expect(listResponses(db, fremd.survey.id)).toHaveLength(1);
  });
});

/**
 * ABEND BEARBEITEN (Entwurf §2.5 „Bearbeiten", §2.4). Zwei Zusagen, die still
 * brechen:
 *
 * 1. DIE TEILNEHMERZAHL IST NACHTRAGBAR. Sie ist der Nenner jeder Rücklaufquote
 *    und wird typischerweise erst am Abend selbst bekannt. Ein Patch, der die
 *    ganze Zeile überschreibt, hätte dabei Thema und Notizen genullt — der
 *    Dialog schickt nur, was er zeigt.
 * 2. WIRD DAS DATUM EINES LAUFENDEN ABENDS GEÄNDERT, WIRD DIE FRIST NEU
 *    GERECHNET. `evenings.date` ist der Anker von `computeClosesAt`; ohne
 *    Neurechnung zeigte die Frist auf den alten Anker, und die Umfrage schließt
 *    zu einem Zeitpunkt, der zu keinem Datum auf der Seite passt.
 */
describe("updateEveningAction: Teilnehmerzahl nachtragen, Frist neu ankern", () => {
  it("trägt die Teilnehmerzahl nach, ohne Thema und Notizen zu nullen", async () => {
    const { updateEveningAction } = await loadActions();
    const group = insertGroup(db, {
      name: "Bereitschaft",
      slug: "bereitschaft",
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
    const evening = insertEvening(db, {
      groupId: group.id,
      date: todayMidnightUtc(),
      topic: "Funkübung",
      notes: "Kartenmaterial fehlte",
      participantCount: null,
      createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(evening.id));
    f.set("participantCount", "18");
    await updateEveningAction(FORM_START, f);

    const nachher = getEvening(db, evening.id)!;
    expect(nachher.participantCount).toBe(18);
    expect(nachher.topic).toBe("Funkübung");
    expect(nachher.notes).toBe("Kartenmaterial fehlte");
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("NIMMT AN EINEM GEPLANTEN ABEND KEINE TEILNEHMERZAHL an — auch mitgeschickt nicht", async () => {
    // Die Oberfläche lässt das Feld dort weg, aber eine Zusage, die nur im
    // Client gilt, ist keine: ein handgebauter POST trüge die Zahl ein, und
    // nach der Freigabe wäre sie der Nenner der Rücklaufquote — von einer
    // gezählten Zahl nicht mehr zu unterscheiden. Das Thema muss trotzdem
    // durchgehen, sonst hätte der Riegel die ganze Bearbeitung mit erledigt.
    const { updateEveningAction } = await loadActions();
    const group = insertGroup(db, {
      name: "Bereitschaft",
      slug: "bereitschaft",
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
    const evening = insertEvening(db, {
      groupId: group.id,
      date: todayMidnightUtc(),
      topic: "Kartenkunde",
      notes: null,
      participantCount: null,
      status: "planned",
      createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(evening.id));
    f.set("participantCount", "18");
    f.set("topic", "Funkübung");
    await updateEveningAction(FORM_START, f);

    const nachher = getEvening(db, evening.id)!;
    expect(nachher.participantCount).toBeNull();
    expect(nachher.topic).toBe("Funkübung");
    expect(nachher.status).toBe("planned");
  });

  it("NIMMT AN EINEM ABGESAGTEN ABEND EBENSO KEINE an — er ist der klarere Fall", async () => {
    // „Nicht geplant" war als Bedingung zu eng und liess genau den Abend durch,
    // an dem nachweislich niemand war. Die Zahl überlebt „Doch wieder ansetzen"
    // und wäre nach der Freigabe der Nenner der Rücklaufquote — eine erfundene
    // Anwesenheit für einen Dienst, der ausgefallen ist.
    const { updateEveningAction } = await loadActions();
    const group = insertGroup(db, {
      name: "Bereitschaft",
      slug: "bereitschaft",
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
    const evening = insertEvening(db, {
      groupId: group.id,
      date: todayMidnightUtc(),
      topic: "Fiel aus",
      notes: null,
      participantCount: null,
      status: "cancelled",
      createdAt: new Date(),
    });
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(evening.id));
    f.set("participantCount", "18");
    await updateEveningAction(FORM_START, f);

    expect(getEvening(db, evening.id)!.participantCount).toBeNull();
  });

  it("neues Datum bei laufender Umfrage: closesAt kommt aus computeClosesAt(neuesDatum, h)", async () => {
    const { updateEveningAction } = await loadActions();
    const { survey } = seedActiveSurvey("bereitschaft", "abc12", 0, 48);
    const eveningId = getSurvey(db, survey.id)!.eveningId;
    alsGruppenleitung("bereitschaft");

    const neu = "2026-07-22";
    const f = new FormData();
    f.set("id", String(eveningId));
    f.set("date", neu);
    await updateEveningAction(FORM_START, f);

    const nachher = getSurvey(db, survey.id)!;
    expect(getEvening(db, eveningId)!.date).toEqual(new Date(`${neu}T00:00:00Z`));
    // Dieselbe Vorrangregel wie activateSurveyAction: survey → group → Vorgabe.
    expect(nachher.closesAt).toEqual(computeClosesAt(new Date(`${neu}T00:00:00Z`), 48));
    expect(nachher.status).toBe("active");
  });

  it("unverändertes Datum lässt closesAt unangetastet", async () => {
    const { updateEveningAction } = await loadActions();
    const { survey } = seedActiveSurvey("bereitschaft", "abc12", 0, 48);
    const eveningId = getSurvey(db, survey.id)!.eveningId;
    const vorher = getSurvey(db, survey.id)!.closesAt;
    alsGruppenleitung("bereitschaft");

    const iso = new Date(getEvening(db, eveningId)!.date).toISOString().slice(0, 10);
    const f = new FormData();
    f.set("id", String(eveningId));
    f.set("date", iso);
    f.set("participantCount", "18");
    await updateEveningAction(FORM_START, f);

    expect(getSurvey(db, survey.id)!.closesAt).toEqual(vorher);
  });

  it("eine geschlossene Umfrage bekommt keine neue Frist — sie läuft nicht mehr", async () => {
    const { updateEveningAction } = await loadActions();
    const { survey } = seedActiveSurvey("bereitschaft", "abc12", 0, 48);
    const eveningId = getSurvey(db, survey.id)!.eveningId;
    alsGruppenleitung("bereitschaft");
    // Vorbereitung nur: die geschlossene Umfrage entsteht hier direkt über die
    // Datenbank-Hilfsfunktion, nicht mehr über `closeSurveyAction` (entfernt,
    // Review Aufgabe 11) — diese Zeile prüft `updateEveningAction`, nicht den
    // Weg, auf dem die Umfrage geschlossen wurde.
    setSurveyStatus(db, survey.id, "closed", { closedAt: new Date() });
    const vorher = getSurvey(db, survey.id)!.closesAt;

    const f = new FormData();
    f.set("id", String(eveningId));
    f.set("date", "2026-07-22");
    await updateEveningAction(FORM_START, f);

    expect(getSurvey(db, survey.id)!.closesAt).toEqual(vorher);
    expect(getSurvey(db, survey.id)!.status).toBe("closed");
  });

  /**
   * DER FALL, DEN DER `closed`-TEST OBEN NICHT TRIFFT. Es gibt keinen Cron
   * (§1.4/J-A-2): eine abgelaufene Umfrage steht in der Datenbank weiter als
   * `status: 'active'` mit `closesAt` in der Vergangenheit und faltet erst beim
   * Zugriff in RUHEND. Genau diese Zeile ist über die Oberfläche erreichbar —
   * sie liegt im Verlauf und trägt dort „…" → „Bearbeiten".
   *
   * Die entscheidende Zusicherung ist `closesAt` UNVERÄNDERT: das neue Datum
   * (heute) hätte über den rohen Status eine ZUKÜNFTIGE Frist ergeben und die
   * tote Umfrage wieder geöffnet. Der rohe Status bleibt `active` — das ist der
   * dokumentierte Zustand ohne Cron und deshalb KEIN Beweis; bewiesen wird, dass
   * die Umfrage effektiv weiter RUHEND ist.
   */
  it("abgelaufene aktive Umfrage: Datumskorrektur weckt sie nicht wieder auf", async () => {
    const { updateEveningAction } = await loadActions();
    const { survey } = seedActiveSurvey("bereitschaft", "abc12", 10, 48);
    const eveningId = getSurvey(db, survey.id)!.eveningId;
    const vorher = getSurvey(db, survey.id)!;
    // Der Prüfstand muss der Fall sein, den er behauptet: roh aktiv, Frist verstrichen.
    expect(vorher.status).toBe("active");
    expect(vorher.closesAt!.getTime()).toBeLessThan(Date.now());
    alsGruppenleitung("bereitschaft");

    // Heute — unter dem rohen Status läge die neue Frist 48h in der ZUKUNFT.
    const heute = todayMidnightUtc();
    const f = new FormData();
    f.set("id", String(eveningId));
    f.set("date", heute.toISOString().slice(0, 10));
    await updateEveningAction(FORM_START, f);

    const nachher = getSurvey(db, survey.id)!;
    expect(getEvening(db, eveningId)!.date).toEqual(heute);
    expect(nachher.closesAt).toEqual(vorher.closesAt);
    expect(nachher.status).toBe("active");
    expect(nextStatusOnAccess(nachher.status as SurveyStatus, nachher.closesAt, new Date())).toBe(
      "closed",
    );
  });

  it("ein fremder Abend wirft", async () => {
    const { updateEveningAction } = await loadActions();
    const { survey } = seedActiveSurvey("jugendrotkreuz", "xyz98");
    const eveningId = getSurvey(db, survey.id)!.eveningId;
    alsGruppenleitung("bereitschaft");

    const f = new FormData();
    f.set("id", String(eveningId));
    f.set("participantCount", "18");
    await expect(updateEveningAction(FORM_START, f)).rejects.toThrow();
    expect(getEvening(db, eveningId)!.participantCount).toBeNull();
  });
});

/**
 * DIE ZUORDNUNG DER GRUPPENLEITER (Entwurf §2.6 Punkt 2). Ohne sie sieht in
 * Produktion kein Gruppenleiter seine Gruppe — die Zuordnung war ausschließlich
 * per Datenbankeingriff möglich.
 *
 * SIE IST ADMIN-SACHE, und das ist der wichtigste Test der Aufgabe: würde die
 * Action nur `guardGroup` benutzen, dürfte eine Gruppenleitung sich beliebige
 * Personen in die EIGENE Gruppe holen — und damit auch sich selbst weitere
 * Gruppen, sobald sie eine einzige geschenkt bekommt. Der Negativtest läuft
 * deshalb gegen die eigene Gruppe, nicht gegen eine fremde: gegen eine fremde
 * würde schon `guardGroup` werfen und der Test wäre blind.
 *
 * Beide Richtungen gehen über `setGroupMembers` (ersetzt vollständig) mit einer
 * SERVERSEITIG gelesenen Ist-Liste — die gewünschte Liste vom Client zu
 * übernehmen wäre Mass-Assignment.
 */
describe("Zuordnung der Leitung: Admin-Sache, Hinzufügen und Entfernen", () => {
  function seedGroup(slug = "bereitschaft") {
    return insertGroup(db, {
      name: slug,
      slug,
      secret: "abc12",
      closeAfterHours: null,
      createdAt: new Date(),
    });
  }
  function form(groupId: number, kennung: string): FormData {
    const f = new FormData();
    f.set("groupId", String(groupId));
    f.set("kennung", kennung);
    return f;
  }

  it("Admin ordnet eine Kennung zu — die bestehende Zuordnung bleibt", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGroup();
    setGroupMembers(db, g.id, ["alt-1"]);
    alsAdmin();

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "neu-1"));

    expect(ergebnis.ok).toBe(true);
    expect(listGroupMembers(db, g.id).sort()).toEqual(["alt-1", "neu-1"]);
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("eine E-Mail wird über das Nutzerverzeichnis auf die Kennung aufgelöst", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGroup();
    upsertKnownUser(db, {
      userId: "sub-abc",
      name: "Anna Beispiel",
      email: "anna@iuk.example",
      seenAt: new Date(),
    });
    alsAdmin();

    await addGroupLeaderAction({ ok: true }, form(g.id, "Anna@iuk.example"));

    expect(listGroupMembers(db, g.id)).toEqual(["sub-abc"]);
  });

  it("unbekannte E-Mail: Fehler am Feld, keine Zuordnung auf eine E-Mail-Adresse", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGroup();
    alsAdmin();

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "wer@iuk.example"));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).toBeTruthy();
    expect(listGroupMembers(db, g.id)).toEqual([]);
  });

  it("leere Eingabe: Fehler am Feld, nichts geschrieben", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGroup();
    alsAdmin();

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "   "));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).toBeTruthy();
    expect(listGroupMembers(db, g.id)).toEqual([]);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("Entfernen funktioniert, nicht nur Hinzufügen — und trifft nur die genannte Kennung", async () => {
    const { removeGroupLeaderAction } = await loadActions();
    const g = seedGroup();
    setGroupMembers(db, g.id, ["u1", "u2"]);
    alsAdmin();

    const f = new FormData();
    f.set("groupId", String(g.id));
    f.set("userId", "u1");
    await removeGroupLeaderAction(f);

    expect(listGroupMembers(db, g.id)).toEqual(["u2"]);
    // Ohne Revalidierung saehe die entfernte Person ihre Gruppe bis zum harten
    // Neuladen weiter — der Entzug waere erst nach einem Zufall wirksam.
    expect(revalidatePathMock).toHaveBeenCalledWith("/m/feedback", "layout");
  });

  it("NEGATIVTEST: eine Gruppenleitung darf nicht einmal die EIGENE Gruppe zuordnen", async () => {
    const { addGroupLeaderAction, removeGroupLeaderAction } = await loadActions();
    const g = seedGroup("bereitschaft");
    setGroupMembers(db, g.id, ["leitung-1"]);
    alsGruppenleitung("bereitschaft");

    await expect(addGroupLeaderAction({ ok: true }, form(g.id, "kumpel-1"))).rejects.toThrow();
    const raus = new FormData();
    raus.set("groupId", String(g.id));
    raus.set("userId", "leitung-1");
    await expect(removeGroupLeaderAction(raus)).rejects.toThrow();

    expect(listGroupMembers(db, g.id)).toEqual(["leitung-1"]);
  });
});

/**
 * DAS PERSONENVERZEICHNIS HINTER DEM AUTOFILL.
 *
 * Der Befund, den dieses Feature behebt: `known_users` füllt sich erst, wenn
 * jemand `/m/feedback` betreten hat (`upsertKnownUser` in
 * `requireFeedbackAccess.ts`, hinter dem Auth-Riegel). Wer noch nie da war, war
 * schlicht nicht zuordenbar — und genau das ist am Cutover-Tag der Normalfall.
 *
 * Vier Zusagen, jede davon still brechbar:
 *
 * 1. GESPEICHERT WIRD DER `sub`, nie Name oder E-Mail. Eine Zuordnung auf eine
 *    Mailadresse steht in `user_groups`, sieht richtig aus und wirkt nie.
 * 2. DIE LISTE IST ADMIN-SACHE. Eine Gruppenleitung bekommt sie NICHT — und das
 *    Verzeichnis wird für sie auch nicht gefragt.
 * 3. AUSFALL BRICHT NICHTS. Nicht konfiguriert, Fehler, Zeitüberschreitung: die
 *    Suche fällt auf `known_users` zurück, ohne Ausnahme.
 * 4. KEINE DUPLIKATE. Dieselbe Person aus beiden Quellen ist ein Eintrag.
 */
function seedGruppe(slug = "bereitschaft") {
  return insertGroup(db, {
    name: slug,
    slug,
    secret: "abc12",
    closeAfterHours: null,
    createdAt: new Date(),
  });
}

describe("suchePersonenAction: Autofill aus dem Personenverzeichnis", () => {
  const imVerzeichnis = (
    ...people: Array<{ userId: string; name: string | null; email: string | null }>
  ) => verzeichnisSearchMock.mockResolvedValue({ status: "ok", people });

  it("liefert Personen aus dem Verzeichnis — mit dem sub als Schlüssel", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    imVerzeichnis({ userId: "sub-anna", name: "Anna Beispiel", email: "anna@iuk.example" });

    const treffer = await suchePersonenAction("anna");

    expect(treffer).toEqual([
      {
        userId: "sub-anna",
        name: "Anna Beispiel",
        email: "anna@iuk.example",
        angemeldet: false,
      },
    ]);
  });

  it("kennzeichnet, wer noch nie in der Verwaltung war — und schließt ihn NICHT aus", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    upsertKnownUser(db, {
      userId: "sub-da",
      name: "War Schon Da",
      email: "da@iuk.example",
      seenAt: new Date(),
    });
    imVerzeichnis(
      { userId: "sub-da", name: "War Schon Da", email: "da@iuk.example" },
      { userId: "sub-nie", name: "Nie Da", email: "nie@iuk.example" },
    );

    const treffer = await suchePersonenAction("da");

    // Reihenfolgeunabhängig: geprüft wird die KENNZEICHNUNG, nicht die Sortierung
    // (die prüft `personen.test.ts`, und `da@iuk.example` gewinnt dort zu Recht,
    // weil die E-Mail mit dem Suchbegriff beginnt).
    expect(new Map(treffer.map((p) => [p.userId, p.angemeldet]))).toEqual(
      new Map([
        ["sub-nie", false],
        ["sub-da", true],
      ]),
    );
  });

  it("vereinigt Verzeichnis und known_users ohne Duplikate", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    upsertKnownUser(db, {
      userId: "sub-anna",
      name: "Anna B.",
      email: "anna@iuk.example",
      seenAt: new Date(),
    });
    imVerzeichnis({ userId: "sub-anna", name: "Anna Beispiel", email: "anna@iuk.example" });

    const treffer = await suchePersonenAction("anna");

    expect(treffer).toHaveLength(1);
    // Das Verzeichnis ist die aktuelle Quelle, `known_users` der Stand der
    // letzten Anmeldung.
    expect(treffer[0].name).toBe("Anna Beispiel");
  });

  it("AUSFALL: Verzeichnis nicht erreichbar → Rückfall auf known_users, keine Ausnahme", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    upsertKnownUser(db, {
      userId: "sub-lokal",
      name: "Nur Lokal",
      email: "lokal@iuk.example",
      seenAt: new Date(),
    });
    verzeichnisSearchMock.mockResolvedValue({ status: "error", people: [] });

    await expect(suchePersonenAction("lokal")).resolves.toEqual([
      { userId: "sub-lokal", name: "Nur Lokal", email: "lokal@iuk.example", angemeldet: true },
    ]);
  });

  it("AUSFALL: nicht konfiguriert → dasselbe, keine Ausnahme", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    upsertKnownUser(db, {
      userId: "sub-lokal",
      name: "Nur Lokal",
      email: "lokal@iuk.example",
      seenAt: new Date(),
    });
    verzeichnisSearchMock.mockResolvedValue({ status: "unconfigured", people: [] });

    await expect(suchePersonenAction("lokal")).resolves.toHaveLength(1);
  });

  it("AUSFALL: eine geworfene Ausnahme aus dem Verzeichnis darf die Seite nicht mitnehmen", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    // `core/directory` wirft nie — dieser Test hält die Zusage auch dann, wenn
    // jemand den Client später gegen einen ersetzt, der es doch tut.
    verzeichnisSearchMock.mockRejectedValue(new Error("Netz weg"));

    await expect(suchePersonenAction("lokal")).resolves.toEqual([]);
  });

  it("unter zwei Zeichen wird gar nicht gesucht — die Antwort wäre eine halbe Mitgliederliste", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();

    expect(await suchePersonenAction("a")).toEqual([]);
    expect(await suchePersonenAction("  ")).toEqual([]);
    expect(verzeichnisSearchMock).not.toHaveBeenCalled();
  });

  it("begrenzt die Nutzlast — die Suche schickt keinen Verzeichnisabzug an den Browser", async () => {
    const { suchePersonenAction } = await loadActions();
    alsAdmin();
    imVerzeichnis(
      ...Array.from({ length: 60 }, (_, i) => ({
        userId: `sub-${i}`,
        name: `Person ${i}`,
        email: null,
      })),
    );
    for (let i = 0; i < 60; i += 1) {
      upsertKnownUser(db, {
        userId: `lokal-${i}`,
        name: `Person lokal ${i}`,
        email: null,
        seenAt: new Date(),
      });
    }

    const treffer = await suchePersonenAction("person");

    expect(treffer.length).toBeLessThanOrEqual(20);
    // Und die API wird ebenfalls begrenzt gefragt, nicht nur das Ergebnis gekürzt.
    expect(verzeichnisSearchMock).toHaveBeenCalledWith("person", 20);
  });

  it("NEGATIVTEST: eine Gruppenleitung bekommt die Personenliste NICHT", async () => {
    const { suchePersonenAction } = await loadActions();
    seedGruppe("bereitschaft");
    upsertKnownUser(db, {
      userId: "sub-anna",
      name: "Anna Beispiel",
      email: "anna@iuk.example",
      seenAt: new Date(),
    });
    imVerzeichnis({ userId: "sub-anna", name: "Anna Beispiel", email: "anna@iuk.example" });
    alsGruppenleitung("bereitschaft");

    await expect(suchePersonenAction("anna")).rejects.toThrow();

    // Der eigentliche Beweis: das Verzeichnis wurde nicht einmal GEFRAGT. Eine
    // Fassung, die erst abruft und dann wirft, bestünde den Wurf-Test und wäre
    // trotzdem ein Datenabfluss (die Antwort steht im Serverprotokoll, in der
    // Latenz und in jedem Zwischenspeicher auf dem Weg).
    expect(verzeichnisSearchMock).not.toHaveBeenCalled();
  });

  it("NEGATIVTEST: ohne Sitzung ebenfalls kein Verzeichnis", async () => {
    const { suchePersonenAction } = await loadActions();
    authMock.mockResolvedValue(null);

    await expect(suchePersonenAction("anna")).rejects.toThrow();
    expect(verzeichnisSearchMock).not.toHaveBeenCalled();
  });
});

describe("addGroupLeaderAction: E-Mail über das Verzeichnis auflösen", () => {
  const form = (groupId: number, kennung: string): FormData => {
    const f = new FormData();
    f.set("groupId", String(groupId));
    f.set("kennung", kennung);
    return f;
  };

  it("ordnet eine Person zu, die sich NOCH NIE angemeldet hat — der Kern des Features", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    alsAdmin();
    verzeichnisFindByEmailMock.mockResolvedValue({
      status: "ok",
      people: [{ userId: "sub-nie", name: "Nie Da", email: "nie@iuk.example" }],
    });

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "Nie@iuk.example"));

    expect(ergebnis.ok).toBe(true);
    // GESPEICHERT WIRD DER `sub` — nicht die E-Mail, nicht der Name.
    expect(listGroupMembers(db, g.id)).toEqual(["sub-nie"]);
  });

  it("fragt das Verzeichnis GAR NICHT, wenn known_users die E-Mail schon kennt", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    upsertKnownUser(db, {
      userId: "sub-lokal",
      name: "Lokal",
      email: "lokal@iuk.example",
      seenAt: new Date(),
    });
    alsAdmin();

    await addGroupLeaderAction({ ok: true }, form(g.id, "lokal@iuk.example"));

    expect(listGroupMembers(db, g.id)).toEqual(["sub-lokal"]);
    // Der häufige Fall kostet keinen Netzaufruf — und kann nicht dadurch
    // schlechter werden, dass die API gerade weg ist.
    expect(verzeichnisFindByEmailMock).not.toHaveBeenCalled();
  });

  /**
   * MEHRERE KONTEN AUF EINER ADRESSE — abbrechen statt raten.
   *
   * Die E-Mail ist im Verzeichnis weder Pflichtfeld noch eindeutig; im Betrieb
   * gemessen am 2026-07-28 drei `sub`s auf einer Adresse. Bis dahin nahm der
   * Pfad den ERSTEN Treffer (`find` lokal, `.slice(0, 1)` im Verzeichnis) und
   * traf die Wahl damit still. Das Ergebnis wäre eine `user_groups`-Zeile auf
   * einem Konto, mit dem sich womöglich niemand anmeldet: der Admin sieht eine
   * erfolgreiche Zuordnung, die Person sieht „Dir ist noch keine Gruppe
   * zugeordnet", und beide haben recht.
   *
   * Beide Quellen bekommen ihren eigenen Fall — sie liegen im Code
   * hintereinander, und der lokale Zweig würde den Verzeichniszweig gar nicht
   * erst erreichen.
   */
  it("zwei lokale Konten auf einer E-Mail: Feldfehler, keine Zuordnung, kein Netzaufruf", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    for (const sub of ["sub-eins", "sub-zwei"]) {
      upsertKnownUser(db, {
        userId: sub,
        name: "Doppelt Da",
        email: "doppelt@iuk.example",
        seenAt: new Date(),
      });
    }
    alsAdmin();

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "doppelt@iuk.example"));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).toBe(FEHLER_EMAIL_MEHRDEUTIG);
    expect(listGroupMembers(db, g.id)).toEqual([]);
    expect(verzeichnisFindByEmailMock).not.toHaveBeenCalled();
  });

  it("zwei Verzeichnis-Konten auf einer E-Mail: derselbe Feldfehler, keine Zuordnung", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    alsAdmin();
    verzeichnisFindByEmailMock.mockResolvedValue({
      status: "ok",
      people: [
        { userId: "dir-eins", name: "Doppelt Da", email: "doppelt@iuk.example" },
        { userId: "dir-zwei", name: "Doppelt Da", email: "doppelt@iuk.example" },
      ],
    });

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "doppelt@iuk.example"));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).toBe(FEHLER_EMAIL_MEHRDEUTIG);
    expect(listGroupMembers(db, g.id)).toEqual([]);
  });

  it("Verzeichnis erreichbar, E-Mail trotzdem unbekannt: Meldung schickt NICHT zum Anmelden", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    alsAdmin();
    verzeichnisFindByEmailMock.mockResolvedValue({ status: "ok", people: [] });

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "wer@iuk.example"));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).not.toContain("einmal geöffnet");
    expect(listGroupMembers(db, g.id)).toEqual([]);
  });

  it("Verzeichnis ausgefallen: der alte Satz stimmt wieder, und nichts wird geschrieben", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    alsAdmin();
    verzeichnisFindByEmailMock.mockResolvedValue({ status: "error", people: [] });

    const ergebnis = await addGroupLeaderAction({ ok: true }, form(g.id, "wer@iuk.example"));

    if (ergebnis.ok) throw new Error("erwartet: Feldfehler");
    expect(ergebnis.fieldErrors.kennung).toContain("einmal geöffnet");
    expect(listGroupMembers(db, g.id)).toEqual([]);
  });

  it("eine rohe Kennung geht weiterhin direkt durch — ohne das Verzeichnis zu fragen", async () => {
    const { addGroupLeaderAction } = await loadActions();
    const g = seedGruppe();
    alsAdmin();

    await addGroupLeaderAction({ ok: true }, form(g.id, "sub-aus-der-liste"));

    expect(listGroupMembers(db, g.id)).toEqual(["sub-aus-der-liste"]);
    expect(verzeichnisFindByEmailMock).not.toHaveBeenCalled();
  });
});

it("audit keeps a real feedback submission anonymous even inside an authenticated context", async () => {
  const { withAuditContext } = await import("@/core/audit/context");
  const { submitResponseAction } = await loadActions();
  const { token } = seedActiveSurvey("audit", "abc12");
  sqlite.exec("DELETE FROM audit_outbox");
  await withAuditContext({ actor: { kind: "user", id: "must-not-leak" }, correlationId: "12345678-1234-1234-1234-123456789012" }, () => submitResponseAction(token, submission()));
  const rows = sqlite.prepare("SELECT actor, correlation_id, object_ref FROM audit_outbox WHERE object_type = 'responses'").all();
  expect(rows).toEqual([{ actor: '{"kind":"anonymous"}', correlation_id: null, object_ref: null }]);
});

/*
 * DRK-290: DER MODULZUGANG GILT AUCH AN DEN DIREKTEN SCHNITTSTELLEN.
 *
 * Die Layouts verlangen die Zugangs- oder Admin-Gruppe des Moduls; eine Server
 * Action läuft aber ohne Layout. Vorher genügte ihr die Objektzuordnung allein —
 * eine ehemalige Gruppenleitung mit entzogener Modulgruppe, aber stehen
 * gebliebener `user_groups`-Zeile (oder weiter passendem `fachgruppen`-Claim)
 * konnte ihre alte Gruppe weiter ändern. Eine nachgelagerte Layout-404 schützt
 * dabei nichts: sie käme NACH der Mutation.
 *
 * Die Matrix nennt jede Action, die `guardGroup` ruft — zwölf, nicht die acht
 * aus dem Befund: `planEveningsAction`, `freigebenAction`, `absagenAction` und
 * `wiederAnsetzenAction` kamen mit DRK-426 dazu und laufen durch dieselbe Guard.
 */
describe("Gruppen-Actions verlangen den Modulzugang vor der Objektzuordnung (DRK-290)", () => {
  type Actions = Awaited<ReturnType<typeof loadActions>>;
  type Lage = {
    groupId: number;
    heldId: number;
    draftSurveyId: number;
    plannedId: number;
    cancelledId: number;
    activeSurveyId: number;
  };

  /** Eine Gruppe mit je einem Abend in jedem Zustand, den eine Action braucht. */
  function seedLage(): Lage {
    const { group, survey: aktiv } = seedActiveSurvey("bereitschaft", "abc12");
    const gestern = new Date(todayMidnightUtc().getTime() - 86400_000);
    const held = insertEvening(db, {
      groupId: group.id, date: gestern, topic: null, notes: null,
      participantCount: null, createdAt: new Date(),
    });
    const draft = insertSurvey(db, {
      eveningId: held.id, questions: JSON.stringify(STANDARD_QUESTIONS),
      closeAfterHours: 240, createdAt: new Date(),
    });
    const heute = todayMidnightUtc();
    const planned = insertEvening(db, {
      groupId: group.id, date: heute, topic: null,
      notes: null, participantCount: null, status: "planned", createdAt: new Date(),
    });
    const cancelled = insertEvening(db, {
      groupId: group.id, date: new Date(heute.getTime() + 14 * 86400_000), topic: null,
      notes: null, participantCount: null, status: "cancelled", createdAt: new Date(),
    });
    return {
      groupId: group.id, heldId: held.id, draftSurveyId: draft.id,
      plannedId: planned.id, cancelledId: cancelled.id, activeSurveyId: aktiv.id,
    };
  }

  function form(felder: Record<string, string | number>): FormData {
    const f = new FormData();
    for (const [k, v] of Object.entries(felder)) f.set(k, String(v));
    return f;
  }

  const LEER = { ok: false } as never;
  const AUFRUFE: Record<string, (a: Actions, l: Lage) => Promise<unknown>> = {
    updateGroupAction: (a, l) =>
      a.updateGroupAction(LEER, form({ id: l.groupId, name: "Übernommen", closeAfterHours: 72 })),
    regenerateSecretAction: (a, l) => a.regenerateSecretAction(form({ id: l.groupId })),
    createEveningAction: (a, l) =>
      a.createEveningAction(FORM_START, form({ groupId: l.groupId, date: "2026-07-01", topic: "Neu" })),
    updateEveningAction: (a, l) => a.updateEveningAction(FORM_START, form({ id: l.heldId, topic: "Geändert" })),
    deleteEveningAction: (a, l) => a.deleteEveningAction(form({ id: l.heldId })),
    activateSurveyAction: (a, l) => a.activateSurveyAction(form({ id: l.draftSurveyId })),
    startFeedbackAction: (a, l) =>
      a.startFeedbackAction(LEER, form({ groupId: l.groupId, date: "2026-09-20", topic: "Start" })),
    beendeFeedbackAction: (a, l) => a.beendeFeedbackAction(form({ surveyId: l.activeSurveyId })),
    planEveningsAction: (a, l) =>
      a.planEveningsAction(form({ groupId: l.groupId, date: inSiebenTagen(), topic: "Plan" })),
    freigebenAction: (a, l) => a.freigebenAction(form({ eveningId: l.plannedId })),
    absagenAction: (a, l) => a.absagenAction(form({ eveningId: l.plannedId })),
    wiederAnsetzenAction: (a, l) => a.wiederAnsetzenAction(form({ eveningId: l.cancelledId })),
  };

  /** Alles, was eine Gruppen-Action ändern könnte — vorher und nachher gleich. */
  function stand(): unknown {
    return ["groups", "evenings", "surveys", "responses", "user_groups"].map((t) =>
      sqlite.prepare(`SELECT * FROM ${t} ORDER BY 1`).all(),
    );
  }

  function alsViewer(groups: string[], fachgruppen: string[]): void {
    authMock.mockResolvedValue({ user: { id: "leitung-1", groups, fachgruppen } });
  }

  for (const [name, aufruf] of Object.entries(AUFRUFE)) {
    describe(name, () => {
      it("NEGATIV: groups=[] mit lokaler Zuordnung und leerem Claim — Forbidden, nichts geändert", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        insertUserGroup(db, "leitung-1", lage.groupId);
        alsViewer([], []);
        const vorher = stand();

        await expect(aufruf(actions, lage)).rejects.toThrow("Forbidden");

        expect(stand()).toEqual(vorher);
        expect(revalidatePathMock).not.toHaveBeenCalled();
      });

      it("NEGATIV: groups=[] mit passendem fachgruppen-Claim — Forbidden, nichts geändert", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        alsViewer([], ["bereitschaft"]);
        const vorher = stand();

        await expect(aufruf(actions, lage)).rejects.toThrow("Forbidden");

        expect(stand()).toEqual(vorher);
        expect(revalidatePathMock).not.toHaveBeenCalled();
      });

      it("NEGATIV: Zugangsgruppe ohne Objektzuordnung — Forbidden", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        alsViewer(["feedback-nutzer"], []);
        const vorher = stand();

        await expect(aufruf(actions, lage)).rejects.toThrow("Forbidden");

        expect(stand()).toEqual(vorher);
      });

      it("POSITIV: Zugangsgruppe plus lokale Zuordnung — die Action schreibt", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        insertUserGroup(db, "leitung-1", lage.groupId);
        alsViewer(["feedback-nutzer"], []);
        const vorher = stand();

        await aufruf(actions, lage);

        expect(stand()).not.toEqual(vorher);
      });

      it("POSITIV: Zugangsgruppe plus passender fachgruppen-Claim — die Action schreibt", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        alsViewer(["feedback-nutzer"], ["bereitschaft"]);
        const vorher = stand();

        await aufruf(actions, lage);

        expect(stand()).not.toEqual(vorher);
      });

      it("POSITIV: Feedback-Admin ohne Zuordnung — die Action schreibt", async () => {
        const actions = await loadActions();
        const lage = seedLage();
        alsViewer(["feedback-admin"], []);
        const vorher = stand();

        await aufruf(actions, lage);

        expect(stand()).not.toEqual(vorher);
      });
    });
  }

  describe("umbenannte SSO-Gruppen (SUITE_ACCESS_GROUP_FEEDBACK)", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("die konfigurierte Zugangsgruppe trägt, die Vorgabegruppe nicht mehr", async () => {
      vi.stubEnv("SUITE_ACCESS_GROUP_FEEDBACK", "gruppenleiter,da_feedback_admin");
      vi.stubEnv("SUITE_ADMIN_GROUP_FEEDBACK", "da_feedback_admin");
      const actions = await loadActions();
      const lage = seedLage();
      insertUserGroup(db, "leitung-1", lage.groupId);

      alsViewer(["feedback-nutzer"], []);
      await expect(AUFRUFE.regenerateSecretAction(actions, lage)).rejects.toThrow("Forbidden");

      alsViewer(["gruppenleiter"], []);
      const vorher = stand();
      await AUFRUFE.regenerateSecretAction(actions, lage);
      expect(stand()).not.toEqual(vorher);
    });
  });
});
