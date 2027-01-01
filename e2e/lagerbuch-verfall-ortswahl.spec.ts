import Database from "better-sqlite3";
import { test, expect } from "@playwright/test";
import { registerAuditFunctions } from "@/core/audit/context";
import { devLogin, klickeWennRuhig, messeWennRuhig } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST, lagerbuchUrl } from "./helpers/lagerbuch";
import { aktionsAntwort, meldung, zeileMit } from "./helpers/verwaltung";

/**
 * AUSSONDERN JE SCHRANK (DRK-339).
 *
 * Die Vitest-Fälle neben `AblaufListe` mocken die Action. Dass die Seite mit den Liegeplätzen
 * antwortet (RSC-Grenze, Falle 9), der Knopf am Telefon trifft und genau EIN Schrank leer wird,
 * steht erst hier fest.
 *
 * ── DIESE SPEC SCHREIBT, UND SIE STELLT IHREN ZUSTAND SELBST HER ────────────
 *
 * Nach dem ersten Durchgang ist Schrank B leer — die Vorbedingung „liegt an
 * ZWEI Orten" waere damit fuer jeden Retry und jeden zweiten Lauf zerstoert,
 * und der Spec faende die Zeile nicht mehr vor. `stelleZweiOrteHer` bucht die
 * fehlende Menge deshalb vor JEDEM Test wieder zu.
 *
 * ⚠️ GEGENBUCHUNG, KEIN DELETE. `buchungen` ist append-only; ein
 * `DELETE FROM buchungen` bricht am Trigger `buchungen_no_delete`
 * (Migration 0001). Die Wiederherstellung sieht deshalb aus wie ein
 * Wareneingang — was sie fachlich auch ist.
 */
const DB_PFAD = "./.data/e2e/lagerbuch.db";
const SEITE = "/verwaltung/verfall";
const CHARGE = "e2e-ortswahl-charge";
const SCHRANK_A = "e2e-ortswahl-schrank-a";
const SCHRANK_B = "e2e-ortswahl-schrank-b";
const SOLL = { [SCHRANK_A]: 4, [SCHRANK_B]: 6 } as const;

/**
 * Frische, kurzlebige Verbindung je Aufruf — dieselbe Bauform wie
 * `lagerbuch-helfer.spec.ts:90`.
 *
 * ⚠️ `registerAuditFunctions` IST PFLICHT, NICHT VORSORGE. Die Audit-Trigger
 * der Suite rufen `suite_audit_id()`; eine rohe `better-sqlite3`-Verbindung
 * kennt die Funktion nicht, und ohne diese Zeile bricht schon das `prepare`.
 *
 * ⚠️ `ts` IST IN UNIX-SEKUNDEN, nicht in Millisekunden (`_db/schema.ts`:
 * `{ mode: "timestamp" }`). Eine Millisekundenzahl laege rund 55 000 Jahre in
 * der Zukunft — die Buchung zaehlte trotzdem, das Journal sortierte sie nur
 * fuer immer nach ganz oben.
 */
function stelleZweiOrteHer(): void {
  const db = new Database(DB_PFAD);
  registerAuditFunctions(db);
  try {
    for (const [lagerortId, soll] of Object.entries(SOLL)) {
      const zeile = db
        .prepare("select coalesce(sum(menge), 0) as saldo from buchungen where charge_id = ? and lagerort_id = ?")
        .get(CHARGE, lagerortId) as { saldo: number };
      const fehlt = soll - zeile.saldo;
      if (fehlt <= 0) continue;
      db.prepare(
        "insert into buchungen (id, ts, typ, artikel_id, charge_id, lagerort_id, menge," +
        " quelle_typ, quelle_id, referenz, kommentar)" +
        " values (?, ?, 'zugang', 'e2e-ortswahl-artikel', ?, ?, ?, 'system', 'e2e', null, null)",
      ).run(
        `e2e-ow-${lagerortId}-${Date.now()}`, Math.floor(Date.now() / 1000),
        CHARGE, lagerortId, fehlt,
      );
    }
  } finally {
    db.close();
  }
}

test.describe("Aussondern je Schrank", () => {
  test.beforeEach(async ({ page }) => {
    stelleZweiOrteHer();
    await devLogin(page, {
      host: LAGERBUCH_HOST,
      groups: LAGERBUCH_ADMIN_GRUPPE,
      callbackPath: "/verwaltung",
    });
  });

  test("jeder Liegeplatz steht für sich, und ausgesondert wird nur der eine", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const antwort = await page.goto(lagerbuchUrl(SEITE));
    expect(antwort!.status()).toBe(200);
    await page.waitForLoadState("networkidle");

    const schrank = (name: string) => zeileMit(page, `E2E Ortswahl Schrank ${name}, E2E-OW`);
    await expect(schrank("A")).toContainText("4 Stk.");
    await expect(schrank("B")).toContainText("6 Stk.");

    const knopf = schrank("B").getByRole("button", { name: /aussondern$/ });
    expect((await messeWennRuhig(knopf)).height).toBeGreaterThanOrEqual(44);
    const aktion = aktionsAntwort(page);
    await klickeWennRuhig(knopf);
    expect((await aktion).status()).toBe(200);

    await expect(meldung(page)).toContainText("6 Stk. E2E Ortswahl Schere ausgesondert");
    await expect(schrank("B")).toHaveCount(0);
    await expect(schrank("A")).toContainText("4 Stk.");
  });
});
