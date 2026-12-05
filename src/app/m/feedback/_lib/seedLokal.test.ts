import { registerAuditFunctions } from "@/core/audit/context";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import * as schema from "@/app/m/feedback/_db/schema";
import { seedFeedback } from "./seed";
import { BEISPIELQUIZ_FRAGEN, BEISPIELQUIZ_SECRET, lokaleHerkunft, seedLokalFeedback } from "./seedLokal";
import { listeQuizze, quizPerSecret } from "@/app/m/feedback/_db/quiz";
import { pruefeFragen, type QuizFrage } from "@/app/m/feedback/_lib/quiz/fragen";
import {
  listGroups,
  getGroupBySlug,
  listEvenings,
  getSurveyByEvening,
  listResponses,
  activeSurveyForGroup,
  memberGroupIdsFor,
} from "@/app/m/feedback/_db/queries";
import { computeDAStats } from "./aggregation";
import { computeClosesAt, DEFAULT_CLOSE_AFTER_HOURS } from "./lifecycle";
import { STANDARD_QUESTIONS } from "./questions";
import { parseToken } from "./token";

const NORD_SLUG = "bereitschaft-nord";
const AUSBILDUNG_SLUG = "ausbildung-san-a";
const DEV_GL = "dev:bereitschaft@localtest.me";

let sqlite: Database.Database;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeEach(() => {
  sqlite = new Database(":memory:");
  registerAuditFunctions(sqlite);
  sqlite.pragma("foreign_keys = ON");
  db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: "src/app/m/feedback/_db/migrations" });
});
afterEach(() => sqlite.close());

/**
 * Alle Antworten einer Gruppe, nach Abend (neuester zuerst, wie listEvenings).
 *
 * NUR die GELAUFENEN Abende: seit der Seed auch vorausgeplante und abgesagte
 * anlegt, hat nicht mehr jeder Abend eine Umfrage. Das `!` darunter risse sonst
 * in jedem Test, der eigentlich etwas ganz anderes prüft.
 */
function abendeMitAntworten(groupId: number) {
  return listEvenings(db, groupId)
    .filter((abend) => abend.status === "held")
    .map((abend) => {
      const umfrage = getSurveyByEvening(db, abend.id)!;
      return { abend, umfrage, antworten: listResponses(db, umfrage.id) };
    });
}

describe("seedLokalFeedback", () => {
  it("legt zwei Gruppen an und ist idempotent", async () => {
    await seedLokalFeedback(db);
    const nachErstemLauf = listGroups(db);
    expect(nachErstemLauf).toHaveLength(2);

    const antwortenVorher = nachErstemLauf.flatMap((g) =>
      abendeMitAntworten(g.id).map((a) => a.antworten.length),
    );

    await seedLokalFeedback(db);
    expect(listGroups(db)).toHaveLength(2);
    const antwortenNachher = listGroups(db).flatMap((g) =>
      abendeMitAntworten(g.id).map((a) => a.antworten.length),
    );
    // Nicht nur die Gruppenzahl: ein Gate nur auf `groups` ließe Abende und
    // Antworten beim zweiten Lauf still ein zweites Mal entstehen.
    expect(antwortenNachher).toEqual(antwortenVorher);
    // Acht gelaufene Abende plus die vier ohne Erhebung (drei geplante, ein
    // abgesagter) — ein zweiter Lauf legt keinen davon noch einmal an.
    expect(
      listGroups(db).flatMap((g) => listEvenings(db, g.id)).length,
    ).toBe(12);
  });

  it("ergänzt den Boot-Seed, ohne dessen Gruppen oder Zuordnung zu berühren", async () => {
    await seedFeedback(db);
    await seedLokalFeedback(db);

    expect(listGroups(db)).toHaveLength(4);
    const demo = getGroupBySlug(db, "demo")!;
    const jugend = getGroupBySlug(db, "jugend")!;
    expect(demo.secret).toBe("demo1");
    expect(jugend.secret).toBe("jgnd1");
    // Der Dev-Link `/f/demo-demo1` bleibt gültig.
    expect(parseToken("demo-demo1")).toEqual({ slug: "demo", secret: "demo1" });

    // Der bestehende Gruppenleiter sieht WEITERHIN nur "Demo Jugend" — der
    // lokale Seed hängt seine Gruppen an einen eigenen sub.
    expect(memberGroupIdsFor(db, "dev:gl@localtest.me", [])).toEqual([jugend.id]);
  });

  it("ordnet beide neuen Gruppen einem eigenen Dev-Gruppenleiter zu", async () => {
    await seedLokalFeedback(db);
    const nord = getGroupBySlug(db, NORD_SLUG)!;
    const ausbildung = getGroupBySlug(db, AUSBILDUNG_SLUG)!;

    expect(memberGroupIdsFor(db, DEV_GL, []).sort()).toEqual([nord.id, ausbildung.id].sort());

    // Und er steht in der Namensliste der Zuordnungs-Oberfläche.
    const bekannt = db.select().from(schema.knownUsers).all();
    expect(bekannt.map((u) => u.userId)).toContain(DEV_GL);
  });

  it("hält genau eine offene Umfrage — und nur bei „Bereitschaft Nord“", async () => {
    await seedLokalFeedback(db);
    const nord = getGroupBySlug(db, NORD_SLUG)!;
    const ausbildung = getGroupBySlug(db, AUSBILDUNG_SLUG)!;

    const offen = activeSurveyForGroup(db, nord.id);
    expect(offen).toBeTruthy();
    // Der offene Bogen gehört zum jüngsten GELAUFENEN Abend — nicht zum ersten
    // aus `listEvenings`: das sortiert absteigend nach Datum, und seit es
    // vorausgeplante Termine gibt, stehen die künftigen Abende davor.
    expect(offen!.evening.id).toBe(abendeMitAntworten(nord.id)[0].abend.id);

    // Die Ausbildungsgruppe hat bewusst KEINE offene Umfrage — der Zustand, in
    // dem das Cockpit "Umfrage starten" anbietet.
    expect(activeSurveyForGroup(db, ausbildung.id)).toBeUndefined();

    const statuus = abendeMitAntworten(nord.id).map((a) => a.umfrage.status);
    expect(statuus.filter((s) => s === "active")).toHaveLength(1);
    expect(statuus.filter((s) => s === "closed")).toHaveLength(4);
  });

  /**
   * DERSELBE FRIST-DEFEKT, den `seed.test.ts` für den Boot-Seed festhält: die
   * Frist hängt am ABENDTAG, nicht an der Uhrzeit des Seed-Laufs. Hier gilt er
   * pro Abend, nicht nur einmal — und für die geschlossenen Bögen zusätzlich,
   * dass `closedAt` nicht die Seed-Zeit ist (sonst behauptete jede vergangene
   * Umfrage, sie sei heute geschlossen worden).
   */
  it("setzt Fristen aus dem Abenddatum und schließt die Historie in der Vergangenheit", async () => {
    const vorLauf = new Date();
    await seedLokalFeedback(db);
    const nord = getGroupBySlug(db, NORD_SLUG)!;

    for (const { abend, umfrage } of abendeMitAntworten(nord.id)) {
      expect(umfrage.closesAt).toEqual(
        computeClosesAt(abend.date, DEFAULT_CLOSE_AFTER_HOURS),
      );
      // Reines Kalenderdatum: Mitternacht UTC, kein Zeitanteil.
      expect(abend.date.getTime() % 86_400_000).toBe(0);

      if (umfrage.status === "closed") {
        expect(umfrage.closedAt).toBeTruthy();
        expect(umfrage.closedAt!.getTime()).toBeLessThan(vorLauf.getTime());
      } else {
        // Der offene Bogen ist noch nicht abgelaufen, sonst zeigte /f/… sofort
        // „geschlossen" und der Dev-Link wäre wertlos.
        expect(umfrage.closesAt!.getTime()).toBeGreaterThan(vorLauf.getTime());
      }
    }
  });

  it("liefert je Umfrage mindestens acht Antworten mit echter Streuung", async () => {
    await seedLokalFeedback(db);

    for (const gruppe of listGroups(db)) {
      for (const { abend, umfrage, antworten } of abendeMitAntworten(gruppe.id)) {
        expect(antworten.length, `Umfrage ${umfrage.id} hat zu wenige Antworten`).toBeGreaterThanOrEqual(8);

        // Die einzige Invariante, die die Profile tragen und sonst niemand
        // prüft: mehr Bögen als Anwesende ergäbe im Cockpit eine Rücklaufquote
        // über 100 % — sichtbar falsch, aber ohne Fehlermeldung.
        expect(
          abend.participantCount!,
          `Abend ${abend.id}: weniger Teilnehmer als Antworten`,
        ).toBeGreaterThanOrEqual(antworten.length);

        const roh = antworten.map((a) => JSON.parse(a.answers) as Record<string, unknown>);
        const stats = computeDAStats(STANDARD_QUESTIONS, roh);

        expect(stats.avgSchulnote).not.toBeNull();
        // Alle acht Notenfragen sind von allen beantwortet — keine Lücke, die
        // eine leere Spur ergäbe.
        for (const q of stats.perQuestion.filter((p) => p.type === "schulnote")) {
          expect(q.count).toBe(antworten.length);
          expect(q.avg).not.toBeNull();
        }

        // ECHTE VERTEILUNG statt eines Balkens: mindestens drei verschiedene
        // Noten auf der ersten Frage.
        const notenQ1 = new Set(roh.map((r) => r.q1));
        expect(notenQ1.size, `q1 der Umfrage ${umfrage.id} ist einwertig`).toBeGreaterThanOrEqual(3);

        // Freitexte: einige Nennungen, aber bewusst nicht überall.
        const mitText = stats.texts.filter((t) => t.values.length > 0);
        const ohneText = stats.texts.filter((t) => t.values.length === 0);
        expect(mitText.length).toBeGreaterThanOrEqual(3);
        expect(ohneText.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  /**
   * Der Zweck der Historie: die Trendlinie muss eine RICHTUNG zeigen. Über die
   * fünf Abende von „Bereitschaft Nord" verbessert sich die Schulnote (kleinere
   * Zahl = besser). Ohne diese Zusicherung wäre der Verlauf lokal wieder
   * bedeutungsloses Rauschen.
   */
  it("zeigt über die Abende von „Bereitschaft Nord“ einen Trend", async () => {
    await seedLokalFeedback(db);
    const nord = getGroupBySlug(db, NORD_SLUG)!;

    // listEvenings: neuester zuerst — umgedreht ist es die Chronologie.
    const chronologisch = abendeMitAntworten(nord.id).reverse();
    expect(chronologisch).toHaveLength(5);

    const schnitte = chronologisch.map(({ antworten }) => {
      const roh = antworten.map((a) => JSON.parse(a.answers) as Record<string, unknown>);
      return computeDAStats(STANDARD_QUESTIONS, roh).avgSchulnote!;
    });

    expect(schnitte[0]).toBeGreaterThan(schnitte[schnitte.length - 1] + 0.8);
    // Und die Abende liegen wirklich auseinander (Trendfenster 6/12/24 Monate).
    const [aeltester] = chronologisch;
    const juengster = chronologisch[chronologisch.length - 1];
    const tage =
      (juengster.abend.date.getTime() - aeltester.abend.date.getTime()) / 86_400_000;
    expect(tage).toBeGreaterThanOrEqual(120);
    expect(tage).toBeLessThanOrEqual(180);
  });

  /**
   * Der Grund, warum es diese Termine gibt: ohne sie steht die Zone der
   * kommenden Abende lokal leer, und eine leere Zone ist von einer kaputten
   * nicht zu unterscheiden. Geprüft wird beides — dass „Bereitschaft Nord" sie
   * trägt UND dass „Ausbildungsgruppe San-A" sie NICHT trägt: „noch nichts
   * geplant" ist ein eigener Zustand der Oberfläche, den sonst keine Gruppe
   * zeigt.
   */
  it("plant bei „Bereitschaft Nord“ Abende voraus — und führt einen abgesagten", async () => {
    await seedLokalFeedback(db);
    const nord = getGroupBySlug(db, NORD_SLUG)!;
    const jetzt = Date.now();
    const abende = listEvenings(db, nord.id);

    const geplant = abende.filter((a) => a.status === "planned");
    expect(geplant.length).toBeGreaterThanOrEqual(3);
    for (const abend of geplant) {
      // In der ZUKUNFT. Ein geplanter Abend, dessen Datum vorbei ist, ist der
      // Sonderfall, der auf eine Entscheidung wartet (`lifecycle.ts`,
      // `EveningStatus`) — als Seed-Normalfall wäre er irreführend.
      expect(abend.date.getTime()).toBeGreaterThan(jetzt);
      expect(abend.topic).toBeTruthy();
      // Weder Erhebung noch Teilnehmerzahl: beides entsteht erst bei der
      // Freigabe. Eine Umfrage an einem geplanten Abend wäre ein Bogen, den
      // niemand freigegeben hat.
      expect(getSurveyByEvening(db, abend.id)).toBeUndefined();
      expect(abend.participantCount).toBeNull();
    }

    const abgesagt = abende.filter((a) => a.status === "cancelled");
    expect(abgesagt).toHaveLength(1);
    expect(abgesagt[0].date.getTime()).toBeLessThan(jetzt);
    expect(getSurveyByEvening(db, abgesagt[0].id)).toBeUndefined();

    const ausbildung = getGroupBySlug(db, AUSBILDUNG_SLUG)!;
    expect(listEvenings(db, ausbildung.id).map((a) => a.status)).toEqual([
      "held",
      "held",
      "held",
    ]);
  });

  /**
   * E2E-SCHUTZ: `e2e/feedback.spec.ts` sucht Gruppenkarten über eine Überschrift
   * mit `exact: true` und legt eigene Gruppen mit `E2E …`-Namen an. Kein Name
   * hier darf einen davon exakt treffen, und kein slug darf kollidieren.
   */
  it("kollidiert mit keinem Namen oder slug der E2E-Tests", async () => {
    await seedFeedback(db);
    await seedLokalFeedback(db);

    const namen = listGroups(db).map((g) => g.name);
    const slugs = listGroups(db).map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);

    for (const belegt of ["E2E Zweiklick", "E2E Rücklauf", "E2E Einstellungen", "E2E Mobil"]) {
      expect(namen).not.toContain(belegt);
    }
    // "Demo" und "Demo Jugend" gibt es genau einmal — aus dem Boot-Seed.
    expect(namen.filter((n) => n === "Demo")).toHaveLength(1);
    expect(namen.filter((n) => n === "Demo Jugend")).toHaveLength(1);
  });

  it("legt das Beispielquiz „UAV-Notfallverfahren“ mit festem Secret an, einmal", async () => {
    await seedLokalFeedback(db);
    const quiz = quizPerSecret(db, BEISPIELQUIZ_SECRET)!;
    expect(quiz).toBeDefined();
    expect(quiz.titel).toBe("UAV-Notfallverfahren");
    expect(quiz.modus).toBe("wettbewerb");
    expect(quiz.groupId).toBe(getGroupBySlug(db, NORD_SLUG)!.id);

    const fragen = JSON.parse(quiz.fragen) as QuizFrage[];
    expect(pruefeFragen(fragen).ok).toBe(true);
    expect(fragen).toHaveLength(5);
    const typen = fragen.map((f) => f.typ);
    expect(typen).toContain("mehrfach");
    expect(typen).toContain("wahrfalsch");
    expect(typen).toContain("einfach");
    expect(fragen.some((f) => f.zeit_s !== undefined)).toBe(true);
    expect(fragen.some((f) => f.zeit_s === undefined)).toBe(true);

    await seedLokalFeedback(db);
    expect(listeQuizze(db, quiz.groupId)).toHaveLength(1);
  });

  it("nennt RTH und ATTI als Herstellerbegriffe, nicht als allgemeine Regel", () => {
    const herstellerbegriff = (f: QuizFrage) => /\b(RTH|ATTI)\b/.test([f.text, ...f.optionen].join(" "));
    const betroffen = BEISPIELQUIZ_FRAGEN.filter(herstellerbegriff);
    expect(betroffen).toHaveLength(3);
    for (const frage of betroffen) {
      expect(frage.text, frage.text).toContain("bei vielen Systemen");
      expect(frage.text, frage.text).toContain("z. B. DJI");
    }
  });

  it("gibt die Beamer-Adresse auf dem Port von `next dev` aus (PORT, sonst 3000)", async () => {
    vi.stubEnv("PORT", "3123");
    try {
      const zeilen = await seedLokalFeedback(db);
      const beamer = zeilen.filter((z) => z.includes(`/beamer/${BEISPIELQUIZ_SECRET}`));
      expect(beamer).toHaveLength(1);
      expect(beamer[0]).toContain(`http://feedback.localtest.me:3123/beamer/${BEISPIELQUIZ_SECRET}`);
      expect(zeilen.filter((z) => z.includes(":3000"))).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
    vi.stubEnv("PORT", "");
    try {
      expect(lokaleHerkunft()).toBe("http://feedback.localtest.me:3000");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
