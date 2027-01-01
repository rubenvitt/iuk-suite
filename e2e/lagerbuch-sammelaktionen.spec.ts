import Database from "better-sqlite3";
import { test, expect } from "@playwright/test";
import { registerAuditFunctions } from "@/core/audit/context";
import { devLogin, klickeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { aktionsAntwort, meldung, zeileMit, zeilen } from "./helpers/verwaltung";

/**
 * SAMMELAKTIONEN FUER BESTELLUNG UND AUSSONDERN (IDA-238).
 *
 * ⚠️ WARUM NEBEN DEN DOM-TESTS — ZWEI AUSSAGEN, DIE NUR EIN ECHTER ABRUF MACHT:
 *
 * (1) DIE INSELN BEKOMMEN NUR SERIALISIERBARES. Die Verfallsliste traegt
 *     die Liegeplaetze als Prop; ein nicht serialisierbarer Wert ueber die
 *     RSC-Grenze waere HTTP 500 fuer die ganze Seite (Falle 9), und jsdom hat
 *     keine solche Grenze.
 *
 * (2) EINE AUSWAHL IST EINE ANFRAGE, und am anderen Ende stehen trotzdem je
 *     Charge eigene Journalzeilen. Dort sind die Actions gemockt; hier zaehlt
 *     die Datenbank.
 *
 * ── DIESE SPEC SCHREIBT, UND SIE STELLT IHREN ZUSTAND SELBST HER ────────────
 *
 * Eigene Artikel und Chargen (`e2e-sammel-*`), damit keine fremde Spec ihre
 * Vorbedingung verliert. Vor jedem Test: die Markierungen genullt, die
 * ausgesonderten Chargen per GEGENBUCHUNG wieder aufgefuellt — `buchungen` ist
 * append-only (Trigger `buchungen_no_delete`), ein DELETE bricht.
 *
 * ⚠️ `ts`/`created_at` IN UNIX-SEKUNDEN (`_db/schema.ts`, `{ mode: "timestamp" }`).
 */
const DB_PFAD = "./.data/e2e/lagerbuch.db";
const ARTIKEL = ["e2e-sammel-a", "e2e-sammel-b"] as const;
const CHARGEN = ["e2e-sammel-ch-a", "e2e-sammel-ch-b"] as const;
const SOLL = 3;

function datenbank<T>(arbeit: (db: Database.Database) => T): T {
  const db = new Database(DB_PFAD);
  registerAuditFunctions(db);
  try {
    return arbeit(db);
  } finally {
    db.close();
  }
}

function stelleHer(): void {
  datenbank((db) => {
    const jetzt = Math.floor(Date.now() / 1000);
    ARTIKEL.forEach((id, i) => {
      db.prepare(
        "insert or ignore into artikel (id, name, einheit, fach, mindestbestand, aktiv, created_at)"
        + " values (?, ?, 'Stk.', 'E2E-S', 50, 1, ?)",
      ).run(id, `E2E Mehrfach ${i === 0 ? "Alpha" : "Beta"}`, jetzt);
      db.prepare("update artikel set bestellt_at = null where id = ?").run(id);
      db.prepare(
        "insert or ignore into chargen (id, artikel_id, chargen_nr, verfall, created_at)"
        + " values (?, ?, ?, '2020-02', ?)",
      ).run(CHARGEN[i], id, `E2E-SAM-${i + 1}`, jetzt);
      const { saldo } = db
        .prepare("select coalesce(sum(menge), 0) as saldo from buchungen where charge_id = ? and lagerort_id = 'handlager'")
        .get(CHARGEN[i]) as { saldo: number };
      if (saldo < SOLL) {
        db.prepare(
          "insert into buchungen (id, ts, typ, artikel_id, charge_id, lagerort_id, menge,"
          + " quelle_typ, quelle_id, referenz, kommentar)"
          + " values (?, ?, 'zugang', ?, ?, 'handlager', ?, 'system', 'e2e', null, null)",
        ).run(`e2e-sammel-${CHARGEN[i]}-${Date.now()}`, jetzt, id, CHARGEN[i], SOLL - saldo);
      }
    });
  });
}

function aussonderungen(): number {
  return datenbank((db) => (db
    .prepare(
      "select count(*) as n from buchungen where charge_id in (?, ?) and referenz like 'aussondern:%'",
    )
    .get(...CHARGEN) as { n: number }).n);
}

test.describe("Sammelaktionen", () => {
  test.beforeEach(async ({ page }) => {
    stelleHer();
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("markiert Artikel in einer Anfrage als bestellt und nimmt alles zusammen zurück", async ({ page }) => {
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/bestellung"));
    expect(antwort!.status()).toBe(200);
    await page.waitForLoadState("networkidle");
    await page.getByRole("searchbox").fill("E2E Mehrfach");
    const offen = page.getByRole("region", { name: "Zu bestellen" });
    const bestellt = page.getByRole("region", { name: "Bestellt", exact: true });
    await expect(zeilen(offen)).toHaveCount(2);

    const posts: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") posts.push(r.url()); });
    let aktion = aktionsAntwort(page);
    await klickeWennRuhig(offen.getByRole("button", { name: "Alle 2 bestellt" }));
    expect((await aktion).status()).toBe(200);
    await expect(zeilen(bestellt)).toHaveCount(2);
    await expect(zeilen(bestellt).first()).toContainText("seit");
    expect(posts, "EINE Anfrage für alle").toHaveLength(1);

    aktion = aktionsAntwort(page);
    await klickeWennRuhig(meldung(page).getByRole("button", { name: "Rückgängig" }));
    expect((await aktion).status()).toBe(200);
    await expect(zeilen(offen)).toHaveCount(2);
  });

  test("sondert zwei abgelaufene Chargen mit je eigener Buchung aus, auch am Telefon", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const antwort = await page.goto(lagerbuchUrl("/verwaltung/verfall"));
    expect(antwort!.status()).toBe(200);
    await page.waitForLoadState("networkidle");
    await page.getByRole("searchbox").fill("E2E Mehrfach");
    const abgelaufen = page.getByRole("region", { name: "Abgelaufen" });
    await expect(zeilen(abgelaufen)).toHaveCount(2);
    for (const nr of ["E2E-SAM-1", "E2E-SAM-2"]) await expect(zeileMit(abgelaufen, nr)).toContainText("02/20");
    const vorher = aussonderungen();

    const aktion = aktionsAntwort(page);
    await klickeWennRuhig(abgelaufen.getByRole("button", { name: "Alle 2 im Lager aussondern" }));
    expect((await aktion).status()).toBe(200);
    await expect(meldung(page)).toContainText("2 abgelaufene ausgesondert");
    await expect(page.getByText("Kein Treffer", { exact: true })).toBeVisible();
    expect(aussonderungen(), "je Charge eine eigene Journalzeile").toBe(vorher + 2);

    // Statt einer Rückfrage vorher: ein Tipp holt beide wieder zurück.
    await klickeWennRuhig(meldung(page).getByRole("button", { name: "Rückgängig" }));
    await expect(zeilen(abgelaufen)).toHaveCount(2);
  });
});
