import { registerAuditFunctions } from "@/core/audit/context";
import { test, expect, type Page } from "@playwright/test";
import Database from "better-sqlite3";
import { devLogin } from "./fixtures";
import {
  E2E_FAHRZEUG_ANDERES_NAME,
  E2E_FAHRZEUG_NAME,
  E2E_TOKEN_CHECK,
  E2E_TOKEN_HELFER,
  LAGERBUCH_ADMIN_GRUPPE,
  LAGERBUCH_HOST,
  LAGERBUCH_PORT,
  lagerbuchUrl,
  vollcheckWaehlen,
} from "./helpers/lagerbuch";

/**
 * DER HELFER-WEG (Spec §7.12.4, §12.2, §12.5, §3.8.3).
 *
 * Vier Zusagen, die strukturell in keinem anderen Gate sichtbar sind — deshalb
 * ist diese Datei kein Zusatz, sondern der einzige Nachweis (Task 171).
 *
 * ⚠️ TOKEN-HERKUNFT: `E2E_TOKEN_HELFER`, NIE `select ... limit 1`. Ruling A9
 * reserviert ihn namentlich fuer den echten Einloese-Lauf dieser Datei
 * (`lagerbuch-hosts.spec.ts:192-194` schreibt das ausdruecklich aus). Alle
 * Tests hier benutzen ausschliesslich diesen Code, und er traegt `ziel_typ =
 * null` — er ist also UNGEBUNDEN. Genau deshalb erreicht die HELFER-Sitzung auch
 * das Check-Fahrzeug `E2E RTW` aus `E2E_TOKEN_CHECK`s eigenen Fixtures, ohne
 * dessen Code zu benutzen.
 *
 * ⚠️ SEIT DRK-302 IST DAS EINE VORBEDINGUNG, KEINE NEBENSACHE: ein Kaertchen MIT
 * Fahrzeugbindung sieht in `/helfer/check` nur noch sein eigenes Fahrzeug. Wer
 * `E2E_TOKEN_HELFER` im Seed ein `ziel_typ`/`ziel_id` gibt, macht die halbe
 * Datei rot — und zwar an Stellen, die nichts mit Bindung zu tun haben. Das
 * gebundene Kaertchen ist deshalb ein VIERTER Code
 * (`E2E_TOKEN_FAHRZEUG`, `e2e/lagerbuch-fahrzeug-kaertchen.spec.ts`).
 * `tokens.scope_lagerort_id` prueft weiterhin NICHTS — die Spalte ist tot, und
 * die Durchsetzung eines Scopes als RIEGEL bleibt die offene Betreiberfrage 5
 * (Ansatzpunkt 2, `_actions/check.ts`).
 *
 * ⚠️ SELEKTOREN SIND NACH DER SPEC BENANNT, NICHT ABGELESEN, UND WURDEN GEGEN
 * DAS GEBAUTE BAUTEIL GEPRUEFT: der Brief nennt „Mullbinde" und `spinbutton` —
 * der Seed fuehrt stattdessen „E2E Verbandpäckchen", und der Stepper ist ein
 * `<input type="text">` (aria-label = die Beschriftung), keine `spinbutton`-Rolle.
 * Was NICHT verhandelbar ist, sind die AUSSAGEN: 303, relatives `Location`,
 * kein `Domain=`, deutsche Sperrmeldung statt Absturz, genau ein `aria-current`.
 *
 * ⚠️ NUR EIN UNGUELTIGER CODE IM GANZEN LAUF (Falle 16, zweiter Test):
 * `LAGERBUCH_GATE_VERSUCHE_PRO_ABSENDER_PRO_MIN=5`, alle Tests teilen sich in
 * `workers:1` denselben Absender. Ein zweiter Fehlversuch-Test riskierte, die
 * eigene Zusicherung durch die eigene Vorbedingung („zu viele Fehlversuche")
 * zu ersetzen.
 *
 * ⚠️ WAS DIESE DATEI AN DATEN HINTERLAESST — vollstaendig, weil ein Worker und
 * eine SQLite-Datei jede Spec danach erben:
 *   - `checks`: eine neue Zeile je Lauf des Abschluss-Tests (unten deklariert).
 *   - `tokens.last_used_at`: bei jeder Einloesung neu gesetzt; deshalb pruefen
 *     `lagerbuch-hosts.spec.ts` und diese Datei DIFFERENZIELL statt gegen NULL.
 *   - `lagerort_verfall`: eine Zeile je gemeldetem Verfall, per
 *     `onConflictDoUpdate`, OHNE Historie und OHNE Ruecknahme — der Seed fasst
 *     diese Tabelle nicht an. ⚠️ Der geschriebene Monat MUSS deshalb ausserhalb
 *     der Warnschwelle liegen (`2090-09`), sonst taucht der Artikel in
 *     `/verwaltung/verfall` auf und faerbt eine fremde Spec rot. Begruendung
 *     ausgeschrieben an der Fuellstelle. Der DRK-306-Block unten schreibt in
 *     dieselbe Zeile (`2090-07`) — als VORBEDINGUNG, nicht als Ergebnis: er
 *     schliesst keinen Check ab und nimmt die Angabe auch nicht zurueck, das
 *     Leeren bleibt dort im Bild.
 *
 * ⚠️ JEDER TEST STELLT SEINEN ZUSTAND SELBST HER (§12.3): `beforeEach`
 * reaktiviert den Code VOR jedem Test, nicht nur ein `afterEach` danach — sonst
 * vererbt ein fehlgeschlagener Sperr-Test seinen Zustand an den naechsten
 * Test in der Datei.
 */

const DB_PFAD = "./.data/e2e/lagerbuch.db";

/** Frische, kurzlebige Verbindung je Aufruf (readonly) — dieselbe Bauform wie
 *  `lagerbuch-hosts.spec.ts:66-81`. */
function leseToken(code: string): { id: string; aktiv: number } {
  const db = new Database(DB_PFAD, { readonly: true });
  try {
    const zeile = db.prepare("select id, aktiv from tokens where code = ?").get(code) as
      | { id: string; aktiv: number }
      | undefined;
    expect(zeile, `der Seed muss ${code} fuehren`).toBeTruthy();
    return zeile!;
  } finally {
    db.close();
  }
}

function sperre(id: string, aktiv: boolean): void {
  const db = new Database(DB_PFAD);
  registerAuditFunctions(db);
  try {
    db.prepare("update tokens set aktiv = ? where id = ?").run(aktiv ? 1 : 0, id);
  } finally {
    db.close();
  }
}

function zaehleBuchungen(artikelId: string, quelleTyp: string, quelleId: string): number {
  const db = new Database(DB_PFAD, { readonly: true });
  try {
    const zeile = db
      .prepare(
        "select count(*) as n from buchungen where artikel_id = ? and quelle_typ = ? and quelle_id = ?",
      )
      .get(artikelId, quelleTyp, quelleId) as { n: number };
    return zeile.n;
  } finally {
    db.close();
  }
}

/**
 * Der Bestand EINES Artikels AN EINEM Lagerort — DRK-300.
 *
 * ⚠️ NICHT die Zahl der Zeilen, sondern ihre SUMME: eine Umlagerung schreibt
 * zwei Zeilen, und „es sind zwei mehr geworden" wäre auch dann grün, wenn beide
 * im Handlager lägen. Gefragt ist, ob im FAHRZEUG etwas angekommen ist.
 */
function bestandAn(artikelId: string, lagerortId: string): number {
  const db = new Database(DB_PFAD, { readonly: true });
  try {
    const zeile = db
      .prepare(
        "select coalesce(sum(menge), 0) as n from buchungen where artikel_id = ? and lagerort_id = ?",
      )
      .get(artikelId, lagerortId) as { n: number };
    return zeile.n;
  } finally {
    db.close();
  }
}

/**
 * EIN ZIEL WÄHLEN — und dabei die ANTWORT prüfen, nicht nur die Landung.
 *
 * ⚠️ DIE ZWEITE TESTREGEL AUS FALLE 10 (`CLAUDE.md`): ein e2e-Test, der eine
 * Anfrage auslöst, prüft ihre Antwort. Die Zeile darunter wäre sonst blind
 * gegen genau den Fall, für den es die Regel gibt — ein abgebrochener oder
 * abgelehnter POST meldet sich nicht als Fehler, sondern als Zeitüberschreitung
 * beim Warten auf eine Navigation, die nie angestoßen wurde. Die Meldung zeigte
 * dann auf `waitForURL` und nicht auf die Server Action, die nicht durchkam.
 *
 * Der POST geht an die Wahlseite selbst — dort steht das Formular, und eine
 * Server Action postet auf die URL ihrer eigenen Seite.
 */
async function waehleZiel(page: Page, name: RegExp): Promise<void> {
  // Eine Radiogruppe, ein Absendeknopf (`docs/design/README.md`: echte
  // Radiogruppen statt Knopfreihen). Der Greifer ist die ROLLE, nicht die
  // Bauform — er überlebt damit einen weiteren Umbau der Zeile.
  await page.getByRole("radio", { name }).check();
  const [antwort] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/helfer/ziel")),
    page.getByRole("button", { name: "Ziel übernehmen" }).click(),
  ]);
  expect(
    antwort.status(),
    `die Zielwahl muss serverseitig ankommen — Antwort war ${antwort.status()}`,
  ).toBeLessThan(400);
}

/** Der juengste Check-Datensatz eines Fahrzeugs, oder `undefined`, wenn es
 *  noch keinen gibt — Tiebreaker `id`, weil `completed_at` sekundengranular
 *  ist (§4.9). */
function letzterCheck(
  fahrzeugId: string,
): { id: string; ergebnis: string | null } | undefined {
  const db = new Database(DB_PFAD, { readonly: true });
  try {
    return db
      .prepare(
        "select id, ergebnis from checks where fahrzeug_id = ? order by completed_at desc, id desc limit 1",
      )
      .get(fahrzeugId) as { id: string; ergebnis: string | null } | undefined;
  } finally {
    db.close();
  }
}

/** IDA-448: der Verfall einer Flasche, wie der Check ihn geschrieben hat. */
function o2Verfall(flascheId: string): string | null | undefined {
  const db = new Database(DB_PFAD, { readonly: true });
  try {
    const z = db.prepare("select verfall from o2_flaschen where id = ?").get(flascheId) as
      { verfall: string | null } | undefined;
    return z?.verfall;
  } finally {
    db.close();
  }
}

test.beforeEach(() => {
  const t = leseToken(E2E_TOKEN_HELFER);
  if (!t.aktiv) sperre(t.id, true);
});

test.describe("Der Weg am Stueck", () => {
  /**
   * §12.2: „Der Helfer-Weg am Stueck … das Journal zeigt die TOKEN-PROVENIENZ
   * (Label statt Person, roher Code im title)." Cookie ueber drei Routen,
   * Rollen-Weiche im echten Request — in Vitest nicht darstellbar.
   *
   * DIFFERENZIELL, NICHT ABSOLUT (Lehre 4): die Zusicherung zaehlt die
   * Buchungen VOR und NACH, statt gegen den Seed-Zustand zu pruefen — der Seed
   * legt selbst schon eine `zugang`-Buchung fuer denselben Artikel an
   * (`quelleTyp: "system"`), ein absoluter Vergleich waere gegen den falschen
   * Zustand grün.
   */
  test("Gate → Helfer → Entnahme → Journal mit Token-Provenienz", async ({ page }) => {
    const vorher = zaehleBuchungen("e2e-artikel", "token", E2E_TOKEN_HELFER);

    await page.goto(lagerbuchUrl("/"));
    await page.getByRole("textbox", { name: "Zugangscode" }).fill(E2E_TOKEN_HELFER);
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.waitForURL(/\/helfer$/);

    await page.getByRole("link", { name: /E2E Verbandpäckchen/ }).click();
    await page.waitForURL(/\/a\/e2e-artikel/);

    /*
     * DRK-300 — OHNE ZIEL WIRD NICHT GEBUCHT. Der Knopf ist gesperrt, bis die
     * Wahl getroffen ist; „Keine Einheit — Verbrauch" ist eine ausdrückliche
     * Wahl und kein Leerlassen. Diese drei Zeilen sind zugleich der einzige
     * Ort, an dem die GESPERRTE Form im echten Browser nachgewiesen wird —
     * jsdom rechnet keine Bedienbarkeit, und der Vitest-Fall prüft das
     * `disabled`-Attribut, nicht den Klick.
     */
    await expect(page.getByRole("button", { name: "Entnahme buchen" })).toBeDisabled();
    await page.locator("[data-rolle='entnahme-ziel'] a").click();
    await page.waitForURL(/\/helfer\/ziel/);
    await waehleZiel(page, /Keine Einheit/);
    await page.waitForURL(/\/a\/e2e-artikel/);

    await page.getByRole("button", { name: "Entnahme buchen" }).click();
    await expect(page.getByText(/gebucht/i)).toBeVisible();

    const nachher = zaehleBuchungen("e2e-artikel", "token", E2E_TOKEN_HELFER);
    expect(nachher, "die Buchung muss im Journal ankommen").toBe(vorher + 1);

    // Das Journal zeigt LABEL statt Person (1:1-Pflicht 6, quelle.ts:34-47).
    const ctx = await page.context().browser()!.newContext();
    const admin = await ctx.newPage();
    await devLogin(admin, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });
    await admin.goto(lagerbuchUrl("/verwaltung/journal"));

    const zeilen = admin
      .locator("[data-zeile]")
      .filter({ hasText: "E2E Verbandpäckchen" })
      .filter({ hasText: "E2E Helfer" });
    await expect(zeilen).toHaveCount(nachher);

    /**
     * DER ROHE CODE IM `title` (Ruling A15). Der vom Brief genannte Fundort
     * (`quelle.ts:20,23`) ist die „BEIDE KENNUNGSRAEUME"-Passage und traegt
     * diese Aussage NICHT — der richtige Fundort ist die eingefrorene
     * Alt-Anwendung, `lagerbuch/src/app/verwaltung/(admin)/journal/page.tsx:62`:
     * `<span className="chip chip-grau" ... title={j.quelleId}>{j.quelleName}</span>`.
     * Label als Text, roher Code im Tooltip — 1:1-Pflicht, beim Port verloren
     * (`journal/page.tsx:44-61` liess `quelleId` fallen, `_ui/Chip.tsx` nahm
     * kein `title`). `_db/quelle.ts:9-11`: die rohe Kennung bleibt in der
     * Datenbank nachweisfest, `title` ist die einzige Stelle in der
     * Oberflaeche, an der sie wieder sichtbar wird — ohne sie waere der
     * Pruefpfad nur noch in der Datenbank vorhanden (8-F: Codes bleiben fuer
     * immer belegt). KEIN `.first()`: die Zusicherung zaehlt ueber die
     * GESAMTE Zeilenmenge, nicht nur die oberste Zeile.
     */
    await expect(zeilen.locator(`[title="${E2E_TOKEN_HELFER}"]`)).toHaveCount(nachher);

    await ctx.close();
  });

  test("die App öffnet nach dem Schließen ohne neue Codeeingabe (IDA-547)", async ({ page, context }) => {
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    await page.close();

    const neu = await context.newPage();
    await neu.goto(lagerbuchUrl("/"));
    await neu.waitForURL(/\/helfer$/);

    // Ein gesperrter Code führt zur Codeeingabe, ohne Umleitungsschleife.
    sperre(leseToken(E2E_TOKEN_HELFER).id, false);
    await neu.goto(lagerbuchUrl("/"));
    await expect(neu.getByRole("textbox", { name: "Zugangscode" })).toBeVisible();
  });

  /**
   * DRK-300 — DIE ENTNAHME AUF EIN FAHRZEUG.
   *
   * ⚠️ NUR HIER IST SIE GANZ ZU SEHEN. Vitest prüft die Hälften einzeln: die
   * Action bucht zwei Legs, die Insel reicht das Ziel durch, die Seite löst das
   * Cookie auf. Dass ein COOKIE aus der Wahlseite den nächsten Seitenaufruf
   * überlebt und dort zu einer Umlagerung führt, kann nur ein echter Browser
   * zeigen — jsdom hat keinen Cookie-Speicher über Anfragen hinweg, und ein
   * Unit-Test hätte keine zweite Anfrage.
   */
  test("das gewählte Fahrzeug überlebt den nächsten Artikel und bucht dorthin", async ({ page }) => {
    const vorherFahrzeug = bestandAn("e2e-artikel", "e2e-fahrzeug");
    const vorherHandlager = bestandAn("e2e-artikel", "handlager");

    await page.goto(lagerbuchUrl("/"));
    await page.getByRole("textbox", { name: "Zugangscode" }).fill(E2E_TOKEN_HELFER);
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.waitForURL(/\/helfer$/);

    await page.getByRole("link", { name: /E2E Verbandpäckchen/ }).click();
    await page.waitForURL(/\/a\/e2e-artikel/);
    await page.locator("[data-rolle='entnahme-ziel'] a").click();
    await page.waitForURL(/\/helfer\/ziel/);
    await waehleZiel(page, new RegExp(E2E_FAHRZEUG_NAME));
    await page.waitForURL(/\/a\/e2e-artikel/);

    // Die Wahl steht über dem Knopf — sonst lenkte sie still Bestand um.
    await expect(page.locator("[data-rolle='entnahme-ziel']")).toContainText(E2E_FAHRZEUG_NAME);

    await page.getByRole("button", { name: "Entnahme buchen" }).click();
    await expect(page.getByText(/gebucht/i)).toBeVisible();

    /*
     * ⚠️ DIE WAHL ÜBERLEBT DEN SEITENWECHSEL — das ist der Punkt, für den es
     * ein Cookie und keinen Suchparameter gibt. Ein frischer Aufruf derselben
     * Seite ist dafür der ehrlichste Nachweis: kein Zustand im Speicher, keine
     * URL, die die Antwort schon enthält.
     */
    await page.goto(lagerbuchUrl("/a/e2e-artikel"));
    await expect(page.locator("[data-rolle='entnahme-ziel']")).toContainText(E2E_FAHRZEUG_NAME);

    // NETTO NULL: was im Fahrzeug ankommt, fehlt im Handlager.
    const zugewachsen = bestandAn("e2e-artikel", "e2e-fahrzeug") - vorherFahrzeug;
    expect(zugewachsen, "im Fahrzeug muss Bestand angekommen sein").toBeGreaterThan(0);
    expect(bestandAn("e2e-artikel", "handlager")).toBe(vorherHandlager - zugewachsen);
  });

  /**
   * DIE WAHL GEHÖRT IHRER SCHICHT — Review-Befund P1 zu PR #140.
   *
   * ⚠️ NUR HIER IST DER FALL ECHT NACHSTELLBAR. Ein Unit-Test prüft, dass ein
   * fremdes Kärtchen den gemerkten Wert verwirft; ob das Cookie den
   * Sitzungswechsel im Browser ÜBERHAUPT überlebt — und damit, ob es die Frage
   * je gibt —, zeigt nur ein echter Wechsel im selben Kontext. Genau so steht
   * das Telefon im Gerätehaus: ein Gerät, wechselnde Kärtchen.
   *
   * Ohne die Bindung stünde nach dem zweiten Einlösen das Fahrzeug der ersten
   * Schicht über dem Knopf, und der wäre sofort bedienbar.
   */
  test("nach einem Kärtchenwechsel gilt die Wahl der vorigen Schicht nicht weiter", async ({ page }) => {
    await page.goto(lagerbuchUrl("/"));
    await page.getByRole("textbox", { name: "Zugangscode" }).fill(E2E_TOKEN_HELFER);
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.waitForURL(/\/helfer$/);

    await page.goto(lagerbuchUrl("/a/e2e-artikel"));
    await page.locator("[data-rolle='entnahme-ziel'] a").click();
    await page.waitForURL(/\/helfer\/ziel/);
    await waehleZiel(page, new RegExp(E2E_FAHRZEUG_NAME));
    await page.waitForURL(/\/a\/e2e-artikel/);
    await expect(page.locator("[data-rolle='entnahme-ziel']")).toContainText(E2E_FAHRZEUG_NAME);

    // Schichtwechsel auf DEMSELBEN Gerät: anderes Kärtchen einlösen.
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_CHECK}`));
    await page.goto(lagerbuchUrl("/a/e2e-artikel"));

    const ziel = page.locator("[data-rolle='entnahme-ziel']");
    await expect(ziel).not.toContainText(E2E_FAHRZEUG_NAME);
    /*
     * ⚠️ HIER STAND „Noch nichts gewählt" — DRK-406 hat die Zeile ersetzt. Die
     * Zielwahl ist ein Pflichtfeld und sah nicht danach aus: ein Textlink
     * rechts aussen, daneben ein gesperrter Buchen-Knopf ohne Begruendung. Ohne
     * Wahl steht dort jetzt die Handlung selbst.
     *
     * Der Greifer bleibt derselbe Kasten (`[data-rolle='entnahme-ziel']`), und
     * die Aussage des Tests auch: nach dem Kaertchenwechsel ist KEIN Ziel
     * gesetzt. Belegt wird sie doppelt — der Name der vorigen Schicht ist weg
     * (Zeile darueber) UND der ungewaehlte Zustand ist da.
     */
    await expect(ziel).toContainText("Ziel wählen");
    await expect(ziel).toContainText("Ohne Ziel wird nicht gebucht");
    await expect(page.getByRole("button", { name: "Entnahme buchen" })).toBeDisabled();
  });
});

test.describe("Falle 16 — /t/<code> setzt das Cookie auf DEMSELBEN Host", () => {
  /**
   * DIE ROUTE HAT HEUTE NULL E2E (Falle 32), und der Bruch ist in Vitest per
   * Konstruktion unsichtbar: `token-redeem.test.ts:3` mockt die Basis-URL auf
   * denselben Host wie der Testserver.
   *
   * `page.request` MIT `maxRedirects: 0`, NICHT `page.on("response")`: ein
   * Listener liefe race-behaftet gegen `page.goto`s eigenes Folgen der
   * Weiterleitung (Lehre aus der Review-Runde). `headersArray()` statt
   * `headers()` fuer `Set-Cookie` — Playwright faltet Mehrfachkopfzeilen in
   * `headers()` mit „, " zusammen, und genau daran wuerde eine
   * `Domain=`-Pruefung vorbeisehen.
   */
  test("antwortet 303 mit relativem Location und setzt das Cookie ohne Domain", async ({
    page,
  }) => {
    const antwort = await page.request.get(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`), {
      maxRedirects: 0,
    });

    expect(antwort.status()).toBe(303);
    const location = antwort.headers()["location"];
    // RELATIV: der Browser loest es gegen den Host auf, den er tatsaechlich
    // aufgerufen hat. `new URL(ziel, req.url)` waere falsch — req.url traegt
    // nach dem Rewrite die INTERNE Adresse.
    //
    // ⚠️ GENAU EIN SCHRAEGSTRICH, deshalb `(?!\/)`. Ein blosses `/^\//` liesse
    // ein PROTOKOLL-RELATIVES `//fremder-host/pfad` durch — das ist keine
    // relative Adresse, sondern eine offene Weiterleitung, und die Zeile
    // darunter faengt es NICHT: `//fremder-host` beginnt nicht mit `http`.
    // Heute nicht erreichbar; die Zusicherung ist genau der Waechter, der das
    // BLEIBEN lassen soll. Dieselbe Form wie `_lib/returnTo.ts` sie prueft
    // („weist alles ab, was nicht mit genau EINEM Schraegstrich beginnt").
    expect(location).toMatch(/^\/(?!\/)/);
    expect(location).not.toMatch(/^https?:/);

    const setCookie = antwort
      .headersArray()
      .filter((h) => h.name.toLowerCase() === "set-cookie");
    const helferCookie = setCookie.find((h) => h.value.includes("helfer_session="));
    expect(helferCookie, "Set-Cookie muss helfer_session tragen").toBeTruthy();
    // OHNE Domain=: das Cookie ist host-only (§3.4).
    expect(helferCookie!.value.toLowerCase()).not.toContain("domain=");

    // Und die Landung passiert auf DEMSELBEN Host — Host UND Port, nicht nur
    // ein Teilstring, der auf jedem Port desselben Hostnamens gruen waere.
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    expect(new URL(page.url()).host).toBe(`${LAGERBUCH_HOST}:${LAGERBUCH_PORT}`);
    await expect(page).toHaveURL(/\/(helfer|a\/)/);
  });

  /**
   * FALLE 60: ein ungueltiger Code landet mit einem GRUND am Gate, und das
   * Gate ZEIGT ihn — der VOLLE Satz aus `gateTexte.ts:67`, nicht nur ein
   * Teilstring, der auch im Fehlerzustand bestuende (Lehre 2).
   */
  test("leitet einen ungueltigen Code mit sichtbarem Grund ans Gate", async ({ page }) => {
    await page.goto(lagerbuchUrl("/t/000-000"));
    await expect(page).toHaveURL(/\?grund=code/);
    await expect(page.locator('[data-rolle="gate-fehler"]')).toHaveText(
      "Dieser Code ist unbekannt oder wurde gesperrt. Wende dich an die Leitung.",
    );
  });
});

test.describe("Ein gesperrter Code — deutsche Meldung statt Absturz", () => {
  /**
   * ERSETZT `lagerbuch/e2e/helfer-flow.spec.ts:56`.
   *
   *   ALTE FASSUNG: `await expect(page.getByText(/server-side exception/))
   *                  .toBeVisible()` — der ABSTURZ ist dort die erwartete
   *                  Ausgabe, und dieselbe Datei schreibt das selbst hin. Die
   *                  Helferin sieht eine englische Fehlerseite.
   *   NEUE FASSUNG: kein Erfolgs-Chip, sondern die deutsche Sperrmeldung aus
   *                  `_lib/actionTypen.ts:72` (§11.5, Zustand 7).
   *
   * Die serverseitige Haelfte liegt in `_lib/helferZugang.test.ts` und bleibt.
   */
  test("weist eine schreibende Aktion mit deutschem Text ab", async ({ page }) => {
    const t = leseToken(E2E_TOKEN_HELFER);

    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    await page.getByRole("link", { name: /E2E Verbandpäckchen/ }).click();
    await page.waitForURL(/\/a\/e2e-artikel/);

    /*
     * Ziel wählen, SOLANGE das Kärtchen noch gilt — seit DRK-300 ist der
     * Buchen-Knopf ohne Ziel gesperrt, und eine Zielwahl nach dem Sperren käme
     * gar nicht mehr durch. Das entspricht auch dem Hergang, den dieser Test
     * beschreibt: die Sperre trifft jemanden MITTEN in der Arbeit.
     */
    await page.locator("[data-rolle='entnahme-ziel'] a").click();
    await page.waitForURL(/\/helfer\/ziel/);
    await waehleZiel(page, /Keine Einheit/);
    await page.waitForURL(/\/a\/e2e-artikel/);

    // Mitten in der Schicht gesperrt.
    sperre(t.id, false);

    await page.getByRole("button", { name: "Entnahme buchen" }).click();

    await expect(page.getByText(/server-side exception/i)).toHaveCount(0);
    await expect(
      page.getByText("Dieses Kärtchen wurde gesperrt. Die Buchung wurde nicht gespeichert."),
    ).toBeVisible();

    sperre(t.id, true); // Zustand zuruecksetzen — workers:1, eine DB.
  });

  /**
   * §3.8.3: ein gesperrter Code blockt auch den LESEPFAD. Die Umleitung laeuft
   * ueber `/abmelden` — eine Server Component darf kein Cookie loeschen, und
   * ohne den Handler bliebe ein totes Cookie stehen.
   *
   * DIE KETTE WIRD HOP FUER HOP GEPRUEFT (`maxRedirects: 0` an jeder Stufe),
   * nicht nur die Endadresse: sonst bliebe eine ungeloeschte Cookie-Zeile
   * gruen, und der `page.on("response")`-Mitschnitt des Briefs waere
   * race-behaftet gegenueber `page.goto`s eigenem Redirect-Folgen.
   */
  test("schickt einen gesperrten Zugang ueber /abmelden ans Gate", async ({ page }) => {
    const t = leseToken(E2E_TOKEN_HELFER);

    // TEIL 1 — DIE KOPFZEILEN, HOP FUER HOP. `page.request` teilt sich den
    // Cookie-Speicher mit `page`: der zweite Hop raeumt das Cookie WIRKLICH,
    // das ist die gepruefte Wirkung von /abmelden und keine Nebenwirkung, die
    // man vermeiden muesste — deshalb bekommt Teil 2 unten eine FRISCHE
    // Sitzung, statt auf dieser aufzusetzen.
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    sperre(t.id, false);

    const ersterHop = await page.request.get(lagerbuchUrl("/helfer"), { maxRedirects: 0 });
    expect(ersterHop.status(), "muss umleiten").toBeGreaterThanOrEqual(300);
    expect(ersterHop.status()).toBeLessThan(400);
    const zuAbmelden = ersterHop.headers()["location"]!;
    expect(zuAbmelden).toMatch(/^\/abmelden\?grund=gesperrt/);

    const zweiterHop = await page.request.get(lagerbuchUrl(zuAbmelden), { maxRedirects: 0 });
    expect(zweiterHop.status()).toBe(303);
    expect(zweiterHop.headers()["location"]).toBe("/?grund=gesperrt");
    const setCookie = zweiterHop
      .headersArray()
      .filter((h) => h.name.toLowerCase() === "set-cookie")
      .find((h) => h.value.includes("helfer_session="));
    expect(setCookie, "/abmelden muss das Cookie raeumen").toBeTruthy();
    expect(setCookie!.value).toContain("Max-Age=0");
    expect(setCookie!.value.toLowerCase()).not.toContain("domain=");

    sperre(t.id, true);

    // TEIL 2 — DIE SICHTBARE LANDUNG, mit einer neu eingeloesten Sitzung: Teil
    // 1 hat das Cookie im Browser-Kontext bereits geraeumt.
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    sperre(t.id, false);

    await page.goto(lagerbuchUrl("/helfer"));
    await expect(page).toHaveURL(/\/\?grund=gesperrt$/);
    await expect(page.locator('[data-rolle="gate-fehler"]')).toHaveText(
      "Dieser Zugangscode wurde gesperrt. Wende dich an die Leitung.",
    );

    // Ein zweiter Aufruf landet OHNE Umweg am Gate: das Cookie ist jetzt weg,
    // es gibt nichts mehr zu raeumen.
    await page.goto(lagerbuchUrl("/helfer"));
    expect(new URL(page.url()).pathname).toBe("/");
    expect(new URL(page.url()).search).toBe("");

    sperre(t.id, true);
  });
});

test.describe("Falle 63 — aria-current an drei Einstiegen", () => {
  /**
   * VITEST IST HIER STRUKTURELL BLIND: `core/shell/SuiteNav.test.tsx:48` mockt
   * `usePathname`, und der Test sagt das ueber sich selbst. Im Modul kommt
   * `usePathname` gar nicht vor (§7.8.2) — die Aktivmarkierung ist ein
   * SERVER-Prop (`_ui/HelferRahmen.tsx:128-145`).
   */
  const EINSTIEGE = [
    { pfad: "/helfer", tab: "Entnahme" },
    // DRK-309: der Tab heisst neutral „Check" — er fuehrt erst zur Wahl der
    // Einheit und kann die Art an dieser Stelle gar nicht kennen.
    { pfad: "/helfer/check", tab: "Check" },
  ];

  for (const e of EINSTIEGE) {
    test(`${e.pfad} markiert den richtigen Tab`, async ({ page }) => {
      await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
      await page.goto(lagerbuchUrl(e.pfad));

      const aktiv = page.locator('[aria-current="page"]');
      await expect(aktiv).toHaveCount(1);
      await expect(aktiv).toHaveText(e.tab);
    });
  }

  /**
   * Der dritte Einstieg: ueber den Deep-Link, nicht ueber die Tab-Leiste. Der
   * Klick aus der Artikelliste liefert die ECHTE Artikel-ID — kein `limit 1`
   * gegen die Datenbank fuer eine ID, die der Test gar nicht braucht.
   */
  test("/a/<id> markiert die Entnahme", async ({ page }) => {
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    await page.getByRole("link", { name: /E2E Verbandpäckchen/ }).click();
    await page.waitForURL(/\/a\//);

    const aktiv = page.locator('[aria-current="page"]');
    await expect(aktiv).toHaveCount(1);
    await expect(aktiv).toHaveText("Entnahme");
  });

  /**
   * DIE GEGENRICHTUNG (Vorbild `e2e/shell-mobil.spec.ts:288-324`): ohne sie
   * bewiese der Test nur, dass IRGENDWO ein `aria-current` steht. Das Gate
   * traegt `OeffentlicherRahmen` (`_ui/OeffentlicherRahmen.tsx:24-31`) — kein
   * Kopf, keine Tab-Leiste, also strukturell kein `nav`.
   */
  test("markiert auf dem Gate gar nichts", async ({ page }) => {
    await page.goto(lagerbuchUrl("/"));
    await expect(page.locator('[aria-current="page"]')).toHaveCount(0);
  });
});

test.describe("§12.1 Punkt 1 — der gemeldete Verfall ueberlebt bis in die Datenbank", () => {
  /**
   * Die dritte Ebene der Aussage aus §12.1, Punkt 1. Die Unit-Haelfte besitzt
   * `_lib/checkNutzlast.ts` (Teil 3), die DOM-Haelfte `_ui/CheckFlow.test.tsx`
   * (Teil 4). Hier zaehlt nur: der im Zaehlschritt gemeldete Verfall steht
   * danach in `checks.ergebnis`.
   *
   * `E2E RTW` (`e2e-fahrzeug`, Fixtures von `E2E_TOKEN_CHECK`) traegt Soll UND
   * eine Sauerstoffflasche, aber KEIN Geraet — der Weg zum letzten Schritt
   * fuehrt ueber „Zählen und Auffüllen" → Sauerstoff, „Abschließen" erscheint
   * erst dort (`_ui/CheckFlow.tsx`, `schrittFolge`).
   *
   * NEUE ZEILE, NICHT NUR DER INHALT (Lehre 4): `checkAbschluss` filtert
   * `verfaelle` auf GEAENDERTE Werte (`CheckFlow.tsx:195-199`) — ein
   * wiederholter Lauf ohne Reseed saehe eine leere Differenz und ein
   * `toContain` allein bliebe TROTZDEM gruen, weil `verfallErgebnis` den
   * Lagerort-Zustand NACH dem Schreiben frisch liest (`check.ts:298-300`), auch
   * wenn dieser Lauf selbst nichts geaendert hat. Der Vergleich der Check-ID
   * gegen den Stand VOR dem Lauf macht daraus trotzdem eine Aussage ueber
   * DIESEN Lauf, nicht ueber den Datenbestand.
   */
  test("ein im Check gemeldeter Verfall steht danach in checks.ergebnis", async ({ page }) => {
    const vorher = letzterCheck("e2e-fahrzeug");

    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.goto(lagerbuchUrl("/helfer/check"));
    await page.getByRole("link", { name: /^E2E RTW/ }).click();
    await page.waitForURL(/\/helfer\/check\?fz=/);
    await vollcheckWaehlen(page);

    /*
     * ⚠️ EIN FERNER MONAT, UND ZWAR MIT ABSICHT — nicht der naechstbeste.
     *
     * Dieses `fill` ist ein SCHREIBVORGANG in eine Tabelle, die der Seed gar
     * nicht anfasst: `_actions/check.ts` reicht den Wert an `setzeVerfall`
     * weiter, und `_lib/schreibpfade/lagerortVerfall.ts` schreibt ihn per
     * `onConflictDoUpdate` nach `lagerort_verfall` — OHNE Historie und OHNE
     * Ruecknahme. Playwright faehrt EINEN Worker gegen EINE SQLite-Datei; was
     * hier landet, bleibt fuer jede nachfolgende Spec liegen.
     *
     * Der frueher benutzte Wert `2026-09` lag innerhalb der Warnschwelle
     * (`LAGERBUCH_VERFALL_GELB_TAGE = 56`) und machte die Zeile in
     * `/verwaltung/verfall` WARNEND. Genau dagegen fuehrt
     * `e2e/seed-lagerbuch.ts` sein `E2E_VERFALL_FERN = "2090-01"` ein („dann
     * stuenden die Helfer- und Check-Artikel mit in der Verfallsliste … und eine
     * als ‚enthaelt' geschriebene Zusicherung bliebe dabei gruen, waehrend die
     * Liste sich still verdoppelt"). Dieser Test fuehrte den Zustand von der
     * anderen Seite wieder ein — heute latent, weil keine Spec
     * `/verwaltung/verfall` liest, und rot fuer die erste, die es tut, mit
     * Ursache in einer ANDEREN Datei.
     *
     * `2090-09` ist fern genug, um nie zu warnen, und VERSCHIEDEN von
     * `E2E_VERFALL_FERN` — der Wert muss sich vom Ausgangszustand unterscheiden,
     * sonst filtert `checkAbschluss` ihn als ungeaendert weg (siehe oben).
     * Die Zusicherung unten prueft den GESCHRIEBENEN WERT, nicht die
     * Warnwirkung.
     *
     * SEIT IDA-233 LIEGT DAS FELD HINTER EINEM KNOPF („Verfall angeben" bzw.
     * dem Ampelchip einer vorhandenen Angabe) — es wird erst aufgeklappt, wie
     * die Helferin es auch tut. Der Greifer nennt den Artikel VORN, aus
     * demselben Grund wie beim Leerknopf (`CheckFlow.tsx`).
     */
    await page.getByRole("button", { name: /^E2E Check Kompressen.*: Verfall/ }).click();
    await page.getByLabel(/^Verfall E2E Check Kompressen/).fill("2090-09");

    /*
     * SEIT DRK-304 MUSS HIER GEZAEHLT WERDEN. Die Position startet bei 0, und
     * „Weiter" bleibt gesperrt, solange sie niemand angefasst hat — eine 0, die
     * niemand gezaehlt hat, waere sonst eine unwiderrufliche Leerbuchung auf den
     * Fahrzeugbestand.
     *
     * Die Menge (3, das Soll) wird seit IDA-233 GETIPPT statt dreimal „+"
     * gedrueckt — das ist der Weg, der im echten Browser an Fokus, Markieren
     * und Tastatur haengt und den jsdom nicht sieht. Keine Luecke, keine
     * Nachfuellung, dieselbe Zusicherung am Ende. `toBeEnabled()` steht
     * dazwischen, weil ein Klick auf einen gesperrten Knopf in Playwright nicht
     * scheitert, sondern in sein Zeitbudget laeuft und sich als etwas anderes
     * meldet (Falle 10, zweite Testregel).
     *
     * Seit 2026-12-03 steht „Weiter" erst da, wenn alles erledigt ist; bis dahin
     * steht an seiner Stelle der Zaehlstand mit „Weiterzählen". Seit IDA-442
     * je FACH: „Fach gezählt" erscheint erst, wenn das Fach gezaehlt ist, deckt
     * auf, was fehlt, und „Fach fertig" schliesst es — einen Nachfuellschritt
     * gibt es nicht mehr.
     */
    const weiter = page.getByRole("button", { name: "Weiter", exact: true });
    const gezaehlt = page.getByRole("button", { name: "Fach gezählt" });
    await expect(page.getByRole("button", { name: "Weiterzählen" })).toBeVisible();
    await expect(weiter, "unberuehrte Positionen muessen „Weiter\" sperren").toHaveCount(0);
    const menge = page.getByRole("textbox", { name: /^E2E Check Kompressen/ });
    await menge.click();
    await expect(gezaehlt, "ein Tipp ins Feld ist noch keine Zaehlung").toHaveCount(0);
    await page.keyboard.type("3");
    await expect(menge).toHaveValue("3");
    await expect(gezaehlt).toBeEnabled();
    await gezaehlt.click();
    // Erst jetzt steht das Soll da — die Zaehlung stimmt, nichts zu holen.
    await expect(page.locator("[data-rolle='aufdeck']")).toContainText("stimmt");
    await page.getByRole("button", { name: "Fach fertig" }).click();
    await expect(weiter).toBeEnabled();

    await weiter.click(); // Zaehlen und Auffuellen → Sauerstoff
    /*
     * IDA-490: Sauerstoff ist der letzte Schritt — den Schritt „Fahrzeug" (IDA-449, WOLKE) gibt es
     * nicht mehr; das Fahrzeug prüft der Technische Check der Fahrzeugverwaltung.
     */
    const abschliessen = page.getByRole("button", { name: "Abschließen" });
    /*
     * IDA-377: der Druck startet LEER, „Abschließen" ist bis zur Ablesung gesperrt — der
     * Nennfuelldruck war eine Vorbelegung, die eine nie abgelesene Flasche als voll buchte.
     */
    await expect(abschliessen, "ohne abgelesenen Druck kein Abschluss").toBeDisabled();
    const druck = page.locator("[data-rolle='o2-liste'] input[type='text']");
    /*
     * IDA-448: getauscht wird gegen eine volle Flasche aus dem Handlager. Danach ist der Verfall
     * vom Etikett der neuen Flasche Pflicht — mit Druck allein bleibt der Abschluss gesperrt.
     */
    await page.getByRole("button", { name: "Flasche getauscht" }).click();
    await druck.fill("280");
    await expect(abschliessen, "ohne Verfall der neuen Flasche kein Abschluss").toBeDisabled();
    await page.getByLabel("Verfall der neuen Flasche E2E O2 300").fill("2031-04");
    await expect(abschliessen).toBeEnabled();
    await abschliessen.click();

    await expect(page.getByText("Check abgeschlossen")).toBeVisible();
    await expect(page.getByText("1 Flasche getauscht")).toBeVisible();
    expect(o2Verfall("e2e-o2"), "der Tausch muss den neuen Verfall schreiben").toBe("2031-04");

    const nachher = letzterCheck("e2e-fahrzeug");
    expect(nachher, "der Abschluss muss eine Check-Zeile schreiben").toBeTruthy();
    expect(nachher!.id, "es muss eine NEUE Zeile sein, nicht die alte").not.toBe(vorher?.id);
    expect(nachher!.ergebnis, "der gemeldete Verfall muss im Ergebnis stehen").toContain("2090-09");
    expect(JSON.parse(nachher!.ergebnis!).fahrzeug, "der Check schreibt keinen Fahrzeugteil mehr").toBeUndefined();
  });
});

test.describe("Task 2 (Typografie & Farbe, Teil A) — die Display-Familie im Helfer-Weg", () => {
  /**
   * DIE EINZIGE PRUEFUNG, DIE DEN URSPRUNGSFEHLER FAENGT. `helfer.module.css`
   * loeste `--lb-display` ueber Monate gegen ein nicht deklariertes
   * `--font-display` auf und fiel still auf "Arial Narrow" zurueck (Task 1
   * dieses Plans behebt die Deklaration in `globals.css`). Im Quelltext ist
   * ein fehlgeschlagener Font-Fallback von einer erfolgreichen Zuweisung NICHT
   * zu unterscheiden — beide sehen aus wie `font-family: var(--lb-display)`.
   * Nur ein echter Browser weiss, was am Ende dasteht.
   *
   * Gemessen wird die AUFGELOESTE VARIABLE und die tatsaechlich gerenderte
   * `fontFamily` — nicht `document.fonts`: ob die Schriftdatei geladen wurde,
   * ist eine andere (und flackernde) Frage; hier geht es nur darum, dass die
   * Kette der Variablen ueberhaupt traegt.
   *
   * KEIN `data-testid="helfer-marke"`: das gibt es im Markup nicht, und ein
   * neues einzufuehren waere eine Markup-Aenderung ausserhalb dieser Aufgabe.
   * Die Marke (`HelferRahmen.tsx:77`, Klasse `.marke`) ist stattdessen ueber
   * ihre CSS-Modul-Klasse erreichbar — gehasht, also ein Attribut-Teilselektor
   * statt `.marke` direkt (dieselbe Bauform wie `HelferRahmen.test.tsx:189`
   * fuer Vitest). `.first()` waehlt die AEUSSERE `div.marke`: der innere
   * `span.markeAkzent` matcht denselben Teilstring, steht im Dokument aber
   * NACH dem Div und erbt dessen `font-family` ohnehin per Kaskade.
   */
  test("der Helfer-Weg rendert die Display-Familie, nicht den Arial-Narrow-Fallback", async ({
    page,
  }) => {
    // Zustand selbst hergestellt (§12.3), nicht vom Seed geerbt: derselbe
    // Einstieg wie die uebrigen Tests dieser Datei, das aktive Token kommt aus
    // `beforeEach` oben — unabhaengig davon, was vorherige Dateien hinterlassen.
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);

    const stapel = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--font-display").trim(),
    );
    expect(stapel, "--font-display ist auf :root nicht aufgeloest").not.toBe("");
    // Haarlinie (IDA-347): die Suite-Rolle ist Geist; der Helfer-Weg liest ueber `--lb-display` Archivo (IDA-491).
    expect(stapel.split(",")[0]).toContain("Geist");

    // Und die Familie kommt auch an der Marke an, nicht nur an der Wurzel.
    const marke = page.locator('header [class*="marke"]').first();
    await expect(marke).toBeVisible();
    const gerendert = await marke.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(gerendert, `Marke rendert in: ${gerendert}`).toContain("Archivo");
    /*
     * NICHT `.not.toContain("Arial Narrow")`: `getComputedStyle().fontFamily`
     * gibt den VOLLEN deklarierten Stapel zurueck, nicht die eine Schrift, die
     * am Ende gezeichnet wird — "Arial Narrow" steht dort mit Absicht als
     * Fallback-Eintrag (`globals.css`: `var(--font-barlow-condensed), "Arial
     * Narrow", sans-serif`) und bliebe auch im REPARIERTEN Zustand im String.
     * Die tragende Aussage ist die REIHENFOLGE: Archivo muss die ERSTE Familie
     * sein, sonst waere sie nur irgendwo im Fallback-Stapel gelandet, statt die
     * Kette angefuehrt zu haben — genau das war der Ursprungsfehler.
     */
    expect(
      gerendert.split(",")[0],
      `Archivo muss die erste Familie im Stapel sein, nicht nur enthalten: ${gerendert}`,
    ).toContain("Archivo");
  });
});

/**
 * DRK-306 — DER LETZTE CHECK UND DAS LEEREN DES VERFALLSFELDES.
 *
 * ⚠️ WARUM DAS NICHT IN VITEST ERLEDIGT IST, obwohl `_ui/CheckFlow.test.tsx`
 * beide Zusagen bereits am DOM prueft: die eigentliche Aussage von AK4 ist eine
 * BEDIENBARKEITSAUSSAGE AUF DEM TELEFON. Ein natives `<input type="month">`
 * verhaelt sich am Schreibtisch und am Telefon verschieden — dort raeumt die
 * Ruecktaste das Feld, hier oeffnet sich ein Monatsradler, der IMMER einen Monat
 * liefert. jsdom kennt keine der beiden Bedienungen (es setzt `value` direkt)
 * und kann den Unterschied strukturell nicht sehen; es kann nur zeigen, dass der
 * Knopf das Richtige TUT, nicht dass es ihn im Bild ueberhaupt gibt.
 *
 * ⚠️ DIESER BLOCK SCHLIESST DEN CHECK NICHT AB und schreibt deshalb KEINE Zeile
 * — weder nach `checks` noch nach `lagerort_verfall`. Das ist Absicht: die
 * Datei fuehrt oben vollstaendig auf, was sie hinterlaesst, und ein geloeschter
 * Verfallseintrag waere eine RUECKNAHME im gemeinsamen Datenbestand eines
 * Workers. Was danach in der Datenbank steht, besitzt der Test in `§12.1
 * Punkt 1` weiter oben; hier zaehlt allein, was im Bild passiert.
 *
 * ⚠️ DIE VORBELEGUNG WIRD SELBST GESCHRIEBEN, nicht von der Testreihenfolge
 * geerbt. Der Verfallstest weiter oben legt fuer dasselbe Paar (Fahrzeug,
 * Artikel) einen Eintrag an — sich darauf zu verlassen, machte diesen Test von
 * einer fremden Deklarationsreihenfolge abhaengig und bei `--grep` still gruen,
 * OHNE die ??-Kette je zu beruehren. Genau diese Kette ist aber der Fund:
 * `verfallWert` loest ueber `verfallState[a] ?? verfall[a] ?? ""` auf, und ohne
 * einen SERVERSEITIGEN Vorwert kann kein Ruecksturz stattfinden.
 *
 * ⚠️ DER WERT LIEGT IM FERNEN BAND (`2090-…`), aus dem Grund, den
 * `e2e/seed-lagerbuch.ts` bei `E2E_VERFALL_FERN` ausschreibt: ein Datum
 * innerhalb der Warnschwelle machte die Zeile in `/verwaltung/verfall` warnend
 * und faerbte irgendwann eine fremde Spec rot, mit Ursache in dieser Datei.
 */
test.describe("DRK-306 — letzter Check und Verfall leeren", () => {
  // Telefonbreite: die Zusage von AK4 gilt fuer das Geraet, auf dem der Helfer
  // wirklich steht. Auf Schreibtischbreite waere derselbe Knopf eine
  // Bequemlichkeit, keine Behebung.
  test.use({ viewport: { width: 390, height: 844 } });

  const VORBELEGT = "2090-07";

  function verfallVorbelegen(): void {
    const db = new Database(DB_PFAD);
    // Dieselbe Bauform wie `sperre()` oben: die Audit-Trigger der Suite rufen
    // `suite_audit_id()`, und eine rohe `better-sqlite3`-Verbindung kennt die
    // Funktion nicht — ohne diese Zeile bricht schon das `prepare`.
    registerAuditFunctions(db);
    try {
      db.prepare(
        "insert into lagerort_verfall (id, lagerort_id, artikel_id, verfall, erfasst_at, quelle_typ, quelle_id)"
          + " values (?, ?, ?, ?, ?, 'system', 'e2e')"
          + " on conflict (lagerort_id, artikel_id) do update set verfall = excluded.verfall",
      ).run(
        "e2e-drk306-verfall", "e2e-fahrzeug", "e2e-check-artikel",
        VORBELEGT, Math.floor(Date.now() / 1000),
      );
      // IDA-412: ein artikelweites Datum verwirft das Fachdetail (`setzeVerfall`). Der rohe Insert
      // oben geht an diesem Weg vorbei; ein Fachdatum aus einem früheren Test stünde sonst davor.
      db.prepare(
        "delete from fach_verfall where soll_position_id in"
          + " (select id from soll_positionen where fahrzeug_id = ? and artikel_id = ?)",
      ).run("e2e-fahrzeug", "e2e-check-artikel");
    } finally {
      db.close();
    }
  }

  test("der Zaehlschritt nennt den letzten Check — und das Verfallsfeld ist leerbar", async ({
    page,
  }) => {
    verfallVorbelegen();

    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.goto(lagerbuchUrl("/helfer/check"));
    await page.getByRole("link", { name: /^E2E RTW/ }).click();
    await page.waitForURL(/\/helfer\/check\?fz=/);
    await vollcheckWaehlen(page);

    /*
     * AK1. Der Seed legt fuer `e2e-fahrzeug` drei abgeschlossene Checks an
     * (`seed-lagerbuch.ts`, zwei bis vier Stunden alt) — die Zeile MUSS also
     * einen Zeitpunkt tragen und nicht den Erstcheck-Satz. Geprueft wird die
     * FORM `TT.MM.JJJJ, HH:MM`, nicht der Wert: der haengt am Lauftag, und ein
     * fester Wert waere morgen rot. Das Jahr ist der Teil, der zaehlt — ohne es
     * ist ein Check von vor dreizehn Monaten von einem gestrigen nicht zu
     * unterscheiden.
     */
    const herkunft = page.locator("[data-rolle='letzter-check']");
    await expect(herkunft).toBeVisible();
    await expect(herkunft).toHaveText(/Letzter Check: \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}/);

    /*
     * IDA-233: das Feld ist zugeklappt, die vorhandene Angabe steht im Knopf
     * davor (Ampelchip „bis 07/90"). Der Knopf ist ein Tippziel des Helferwegs
     * und traegt dieselben 56px wie der Leerknopf unten.
     */
    const aufklappen = page.getByRole("button", { name: /^E2E Check Kompressen.*: Verfall/ });
    await expect(aufklappen).toContainText("07/90");
    const knopf = await aufklappen.boundingBox();
    expect(knopf!.height, "Bediendichte des Helferwegs: 56, nicht 44").toBeGreaterThanOrEqual(56);
    await aufklappen.click();

    // AK2, im Browser: der Wert aus der Datenbank steht im Feld, ohne dass
    // jemand etwas bestaetigt haette.
    const feld = page.getByLabel(/^Verfall E2E Check Kompressen/);
    await expect(feld).toHaveValue(VORBELEGT);

    /*
     * AK4. Der Knopf muss IM BILD und gross genug sein — das ist die Haelfte,
     * die nur ein echter Browser kennt: jsdom rechnet keine Layoutboxen, und
     * ein Knopf, den der 56er-Stepper daneben auf wenige Pixel zusammendrueckt,
     * bestuende jeden DOM-Test und waere mit Handschuhen trotzdem nicht zu
     * treffen.
     *
     * ⚠️ GEMESSEN WIRD 56, NICHT DIE WCAG-UNTERGRENZE 44 (Reviewbefund zu
     * DRK-306). Der Helferweg gehoert der Bediendichte 56/72 (`CLAUDE.md`,
     * Falle 4) — alles ohne Shell tut das. Eine 44er-Zusicherung liesse den
     * Knopf still auf die `FullShell`-Dichte zurueckfallen und bliebe dabei
     * gruen: der Test pruefte dann eine Grenze, die dieses Modul gar nicht
     * hat, und die Regression saehe genauso aus wie der Sollzustand.
     */
    const leeren = page.locator("[data-rolle='verfall-leeren']");
    await expect(leeren).toBeVisible();
    const kasten = await leeren.boundingBox();
    expect(kasten, "der Leerknopf muss eine Flaeche im Bild haben").not.toBeNull();
    expect(kasten!.width, "Bediendichte des Helferwegs: 56, nicht 44").toBeGreaterThanOrEqual(56);
    expect(kasten!.height, "Bediendichte des Helferwegs: 56, nicht 44").toBeGreaterThanOrEqual(56);

    await leeren.click();

    /*
     * ⚠️ DIE ZWEITE ZUSICHERUNG IST DIE EIGENTLICHE. Dass das Feld unmittelbar
     * nach dem Klick leer ist, saehe man auch bei einem `delete` im Zustand —
     * React rendert danach ohnehin neu, und ERST dieser Neuaufbau holt ueber die
     * ??-Kette den vorbelegten Monat zurueck. Playwright wartet auf den
     * eingetroffenen Wert; ein Ruecksturz waere hier ein leeres Feld, das sich
     * wieder fuellt.
     */
    await expect(feld).toHaveValue("");
    await expect(leeren).toHaveCount(0);
    await page.waitForTimeout(250);
    await expect(feld).toHaveValue("");
  });
});

test.describe("DRK-378 — die Nebennavigation gehoert derselben Bediendichte", () => {
  /**
   * DIE ENTSCHEIDUNG: „Beenden“ und „Zurueck“ stehen auf 56, nicht auf 44.
   *
   * Der Helferweg rendert OHNE Shell und liegt damit bei 56/72 (`CLAUDE.md`,
   * Falle 4) — eine EINSATZANFORDERUNG (Bedienung mit Handschuhen), keine
   * Stilfrage. 44 ist die `FullShell`-Dichte; sie haelt zwar WCAG 2.5.5 (AAA)
   * und ist damit nicht „zu klein“, aber sie ist hier die FALSCHE Dichte. Der
   * Unterschied zaehlt: wer mit Handschuhen nicht aussteigen oder zuruecksetzen
   * kann, sitzt auf dem falschen Artikel fest — teurer als eine Fehlbuchung,
   * denn die laesst sich korrigieren.
   *
   * ⚠️ WARUM DIE ZUSAGE AUF 56 UND NICHT AUF 44 LAUTET, ist derselbe
   * Reviewbefund wie beim Leerknopf oben (DRK-306): eine 44er-Zusicherung
   * liesse beide Elemente still auf die Shell-Dichte zurueckfallen und bliebe
   * dabei GRUEN — sie pruefte eine Grenze, die dieses Modul gar nicht hat.
   *
   * ⚠️ VITEST KANN DAS STRUKTURELL NICHT SEHEN: jsdom rechnet keine
   * Layoutboxen (`getBoundingClientRect()` liefert ueberall Nullen). Die Zahl
   * kennt nur ein echter Browser — dieselbe Klasse wie die Fallen 8 und 13.
   *
   * ⚠️ EINE REGEL JE ELEMENT, VIER FLAECHEN: `.rueckweg` teilen sich Entnahme,
   * Check, Auffuellansicht und der benannte Leerzustand, `.beenden` teilen sich
   * `HelferRahmen` und `AuffuellRahmen`. Deshalb genuegen hier zwei Messungen
   * fuer alle vier Flaechen — und deshalb ist eine flaechen-eigene Fassung die
   * falsche Antwort: die Auffuellansicht ist ausdruecklich die SPIEGELUNG der
   * Entnahme (DRK-313).
   */
  test.beforeEach(async ({ page }) => {
    // 390x844 ist das Telefonmass, auf dem der Helferweg tatsaechlich bedient
    // wird — und der Fall, in dem der Kopf am engsten ist.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
  });

  test("„Abmelden“ und „Zurueck“ messen 56px, nicht 44", async ({ page }) => {
    // IDA-377: „Abmelden" statt „Beenden".
    const beenden = page.getByRole("button", { name: "Abmelden" });
    await expect(beenden).toBeVisible();
    const beendenKasten = await beenden.boundingBox();
    expect(beendenKasten, "„Abmelden“ muss eine Flaeche im Bild haben").not.toBeNull();
    expect(
      beendenKasten!.height,
      "Bediendichte des Helferwegs: 56, nicht 44 (DRK-378)",
    ).toBeGreaterThanOrEqual(56);

    /*
     * ⚠️ DIE KOPFZEILE DARF DABEI NICHT DAVONLAUFEN. Gemessen (echter Chromium,
     * 390x844): der Kopf steht in der Kaertchen-Sitzung bei 44 UND bei 56 auf
     * 94,3px — Marke, Etikett und Restzeit sind zusammen 73,3px hoch und damit
     * ohnehin das hoechste Kind. Ohne Restzeit (angemeldetes Konto, DRK-305,
     * und `AuffuellRahmen`) waechst er von 74,4 auf 77,0px. Die 110px hier sind
     * die Schranke gegen eine kuenftige Aenderung, die den Kopf ueber das
     * Gemessene hinaus aufblaeht — nicht der gemessene Wert selbst, der waere
     * beim naechsten Schriftwechsel rot, ohne dass etwas kaputt waere.
     */
    const kopf = page.locator("header").first();
    const kopfKasten = await kopf.boundingBox();
    expect(kopfKasten, "der Kopf muss eine Flaeche im Bild haben").not.toBeNull();
    expect(
      kopfKasten!.height,
      "der 56er-Ausstieg darf die Kopfzeile nicht aufblaehen (gemessen: 94,3px)",
    ).toBeLessThan(110);

    // Der Rueckweg steht auf dem Artikelschritt — ueber den ECHTEN Klick aus
    // der Liste, damit die ID aus der Anwendung kommt und nicht aus dem Test.
    await page.getByRole("link", { name: /E2E Verbandpäckchen/ }).click();
    await page.waitForURL(/\/a\//);

    const zurueck = page.getByRole("link", { name: /^Zurück/ }).first();
    await expect(zurueck).toBeVisible();
    const zurueckKasten = await zurueck.boundingBox();
    expect(zurueckKasten, "„Zurück“ muss eine Flaeche im Bild haben").not.toBeNull();
    expect(
      zurueckKasten!.height,
      "Bediendichte des Helferwegs: 56, nicht 44 (DRK-378)",
    ).toBeGreaterThanOrEqual(56);
  });
});

test.describe("DRK-399 — „Ändern“ und die Geraeteknoepfe gehoeren derselben Bediendichte", () => {
  /**
   * DIE FORTSETZUNG VON DRK-378: dort standen „Beenden“ und „Zurueck“ auf 44,
   * hier die zwei Bedienelemente, die beim Messen danach uebrig blieben. Die
   * Begruendung ist dieselbe (56/72 ohne Shell, Bedienung mit Handschuhen,
   * `CLAUDE.md` Falle 4) und steht oben ausgeschrieben; hier steht nur, was an
   * DIESEN beiden Elementen anders ist — und das ist jeweils die Nachbarschaft,
   * nicht das Mass.
   *
   * ⚠️ VITEST SIEHT DIE HAELFTE: er liest die deklarierten Regeln
   * (`Entnahme.test.tsx`, `CheckFlow.test.tsx`), aber nicht, wohin die Flaeche
   * ragt und ob die Zeile umbricht. jsdom rechnet keine Layoutboxen.
   */
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
  });

  test("„Ändern“ misst 56px und ragt weder in den Stepper noch in den Buchen-Knopf", async ({
    page,
  }) => {
    await page.goto(lagerbuchUrl("/a/e2e-artikel"));
    const zeile = page.locator("[data-rolle='entnahme-ziel']");
    /*
     * Ohne gewaehltes Ziel steht hier seit DRK-406 der vollbreite Wahlknopf und
     * kein „Ändern“. Beide Wege fuehren auf dieselbe Wahlseite — welcher da ist,
     * haengt an einem Cookie, das ein frueherer Test derselben Sitzung setzen
     * kann; der Test stellt seinen Zustand deshalb selbst her (§12.3).
     */
    await zeile.getByRole("link").first().click();
    await page.waitForURL(/\/helfer\/ziel/);
    await waehleZiel(page, new RegExp(E2E_FAHRZEUG_NAME));
    await page.waitForURL(/\/a\/e2e-artikel/);
    await expect(zeile).toContainText(E2E_FAHRZEUG_NAME);

    const aendern = await zeile.getByRole("link", { name: "Ändern" }).boundingBox();
    const plus = await page.getByRole("button", { name: /erhöhen$/ }).boundingBox();
    const buchen = await page.getByRole("button", { name: "Entnahme buchen" }).boundingBox();
    expect(aendern && plus && buchen, "alle drei muessen eine Flaeche im Bild haben").toBeTruthy();

    expect(aendern!.height, "Bediendichte des Helferwegs: 56, nicht 44 (DRK-399)")
      .toBeGreaterThanOrEqual(56);
    /*
     * ⚠️ DIE EIGENTLICHE ZUSAGE. „Ändern“ steht rechts unter der „+“-Taste
     * (gemessen: 1px Abstand) und direkt ueber dem Buchen-Knopf (0px). Ein
     * negatives Randmass, das die 56 „unsichtbar“ machen wollte, schoebe die
     * Trefferflaeche in beide hinein: ein Tipp auf „+“ oeffnete die Zielwahl.
     * Der Preis ist gemessen und bewusst gezahlt — die Zeile waechst von 46 auf
     * 56px, der Buchen-Knopf rueckt 10px tiefer.
     */
    expect(aendern!.y, "„Ändern“ darf nicht in die „+“-Taste ragen")
      .toBeGreaterThanOrEqual(plus!.y + plus!.height);
    expect(aendern!.y + aendern!.height, "„Ändern“ darf nicht in den Buchen-Knopf ragen")
      .toBeLessThanOrEqual(buchen!.y);
  });

  test("die vier Geraeteknoepfe messen 56x56 und brechen nicht zusaetzlich um", async ({
    page,
  }) => {
    // „E2E Geräte RTW“ ist das Fahrzeug MIT Geraeteschritt (`seed-lagerbuch.ts`,
    // `geraeteFixtures`). Der Test schliesst den Check NICHT ab und schreibt
    // deshalb nichts: bis „Abschließen“ lebt alles im Zustand der Seite.
    await page.goto(lagerbuchUrl("/helfer/check"));
    await page.getByRole("link", { name: new RegExp(`^${E2E_FAHRZEUG_ANDERES_NAME}`) }).click();
    await page.waitForURL(/\/helfer\/check\?fz=/);
    await vollcheckWaehlen(page);

    /*
     * Einmal „−“ auf 0 zaehlt das leere Fach und gibt „Fach gezählt“ frei. In
     * einer Schleife, weil ein Klick vor der Hydrierung verpufft; „−“ auf einer
     * gezaehlten 0 bleibt 0, die Wiederholung ist also folgenlos. Seit IDA-442
     * folgen „Fach gezählt“ und „Fach fertig“ im selben Schritt.
     */
    const gezaehlt = page.getByRole("button", { name: "Fach gezählt" });
    await expect(async () => {
      await page.getByRole("button", { name: /^E2E Geräte Pflaster.*verringern$/ }).click();
      await expect(gezaehlt).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await gezaehlt.click();
    await page.getByRole("button", { name: "Fach fertig" }).click();
    const weiter = page.getByRole("button", { name: "Weiter", exact: true });
    await expect(page.getByText("Danach: Geräte")).toBeVisible();
    await weiter.click(); // Zaehlen und Auffuellen → Geraete

    const knoepfe = page.locator(
      "[data-rolle='geraet-fehlt'], [data-rolle='geraet-zustand']",
    );
    await expect(knoepfe).toHaveCount(4); // IDA-434: ohne „vorhanden"
    const kaesten = await knoepfe.evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { name: e.textContent?.trim() ?? "", y: r.y, rechts: r.right, w: r.width, h: r.height };
      }),
    );
    for (const k of kaesten) {
      expect(k.h, `„${k.name}“: Bediendichte des Helferwegs, 56 (DRK-399)`).toBeGreaterThanOrEqual(56);
      // „fehlt“ war als Trefferflaeche 42,5px schmal — die Hoehe allein reicht nicht.
      expect(k.w, `„${k.name}“: auch die Breite traegt 56 (DRK-399)`).toBeGreaterThanOrEqual(56);
    }

    /*
     * ⚠️ DER BEFUERCHTETE UMBRUCH, GEMESSEN: bei 390px standen die fuenf schon
     * mit 44 auf ZWEI Zeilen (3 + 2 — „Gebrauchsspuren“ passt nie in die erste)
     * und stehen mit 56 weiterhin auf zweien. Die Schranke faengt eine kuenftige
     * Aenderung, die eine dritte Zeile erzwingt; sie ist keine Stilvorgabe.
     */
    const zeilen = new Set(kaesten.map((k) => Math.round(k.y)));
    expect(zeilen.size, "die vier Knoepfe stehen am Telefon auf hoechstens zwei Zeilen").toBeLessThanOrEqual(2);
    const karte = await knoepfe.first().evaluate((e) => e.parentElement!.getBoundingClientRect().right);
    for (const k of kaesten) {
      expect(k.rechts, `„${k.name}“ ragt ueber die Zeile hinaus`).toBeLessThanOrEqual(karte + 0.5);
    }
    const seitwaerts = await page.evaluate(
      () => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth,
    );
    expect(seitwaerts, "die Seite darf nicht seitwaerts scrollen").toBe(0);
  });
});

test.describe("IDA-218 — „Ziel übernehmen“ steht ohne Scrollen im Bild", () => {
  /**
   * Der Knopf stand unter der ganzen Fahrzeugliste. Wer eine Einheit antippte,
   * sah ihn nicht und tippte auf den Tab, und die Wahl war verloren. Jetzt klebt
   * er über der Tab-Leiste. jsdom rechnet keine Layoutboxen, deshalb steht die
   * Zusage hier.
   *
   * Der Schirm ist bewusst niedrig: die Liste muss über die Kante ragen, sonst
   * stünde der Knopf auch ohne Sticky im Bild und der Test bewiese nichts. Das
   * prüft die erste Erwartung.
   */
  test("bei einer Liste über die Kante liegt der Knopf über der Tab-Leiste", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.waitForURL(/\/helfer$/);
    await page.goto(lagerbuchUrl("/helfer/ziel"));

    const leiste = await page.getByTestId("lb-tableiste").boundingBox();
    const letzte = await page.locator("[data-rolle='ziel-wahl']").last().boundingBox();
    expect(leiste && letzte, "Tab-Leiste und Liste muessen eine Flaeche haben").toBeTruthy();
    expect(letzte!.y + letzte!.height, "Vorbedingung: die Liste ragt unter die Tab-Leiste")
      .toBeGreaterThan(leiste!.y);

    await page.getByRole("radio", { name: /Keine Einheit/ }).check();
    const knopf = await page.getByRole("button", { name: "Ziel übernehmen" }).boundingBox();
    expect(knopf, "der Knopf muss eine Flaeche haben").toBeTruthy();
    expect(knopf!.y, "der Knopf steht im Bild").toBeGreaterThanOrEqual(0);
    expect(knopf!.y + knopf!.height, "der Knopf endet über der Tab-Leiste")
      .toBeLessThanOrEqual(leiste!.y);
  });
});

test.describe("IDA-222 — Kurzcheck oder Vollcheck", () => {
  /*
   * Schreibt nichts: der Test endet vor „Abschließen“. Er prueft die Strecke,
   * die nur ein Browser sieht — die Wahl ist eine Server-Navigation (`?art=`),
   * und die Stichprobe entsteht auf dem Server.
   */
  test("nach der Einheit kommt die Wahl, und der Kurzcheck zaehlt mit Begruendung", async ({ page }) => {
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.goto(lagerbuchUrl("/helfer/check"));
    await page.getByRole("link", { name: /^E2E RTW/ }).click();
    await page.waitForURL(/\/helfer\/check\?fz=/);

    const kurz = page.locator("[data-rolle='check-art-kurz']");
    await expect(kurz).toContainText("Kurzcheck");
    await expect(page.locator("[data-rolle='check-art-voll']")).toContainText("Vollcheck");

    await kurz.click();
    await page.waitForURL((u) => u.searchParams.get("art") === "kurz");
    await expect(page.locator("[data-rolle='check-art']")).toHaveText("Kurzcheck");
    await expect(page.locator("[data-rolle='zaehlliste']")).toBeVisible();
    await expect(page.locator("[data-rolle='stichprobe-grund']").first()).toBeVisible();
  });
});

test.describe("Zaehlschritt — EINE Leiste statt zwei (2026-12-03)", () => {
  /*
   * Im Praxistest standen am Listenende „0 von 1 gezählt" mit „Nächste offene" und darunter
   * „Noch 1 von 1 zu zählen" mit grauem „Weiter". Jetzt steht je Zustand genau eine Leiste da,
   * und sie laeuft am Telefon nicht seitlich ueber. Jsdom sieht weder Breite noch Umbruch.
   */
  for (const breite of [320, 390]) {
    test(`bei ${breite}px: offen nur der Stand, gezaehlt nur „Weiter", kein Ueberlauf`, async ({ page }, info) => {
      await page.setViewportSize({ width: breite, height: 760 });
      await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
      await page.goto(lagerbuchUrl("/helfer/check"));
      await page.getByRole("link", { name: new RegExp(`^${E2E_FAHRZEUG_ANDERES_NAME}`) }).click();
      await page.waitForURL(/\/helfer\/check\?fz=/);
      await vollcheckWaehlen(page);

      const stand = page.locator("[data-rolle='zaehl-stand']");
      const leiste = page.locator("[data-rolle='abschlussleiste']");
      const ueberlauf = () => page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[data-rolle='zaehl-stand'], [data-rolle='abschlussleiste'], [data-rolle='holliste-leiste'], [data-rolle='nf-zeile'], [data-rolle='hol-fach'], html")]
          .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.dataset.rolle ?? e.tagName));

      await expect(stand).toContainText(/\d+ von \d+ (Fach|Fächern) offen/);
      await expect(stand.getByRole("button", { name: "Weiterzählen" })).toBeVisible();
      await expect(leiste).toHaveCount(0);
      expect(await ueberlauf()).toEqual([]);
      await stand.scrollIntoViewIfNeeded();
      await info.attach(`offen-${breite}`, { body: await page.screenshot(), contentType: "image/png" });

      // IDA-442: gezaehlt, aufgedeckt, fertig — erst dann steht „Weiter" da.
      const gezaehlt = page.getByRole("button", { name: "Fach gezählt" });
      await expect(async () => {
        await page.getByRole("button", { name: /^E2E Geräte Pflaster.*verringern$/ }).click();
        await expect(gezaehlt).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      await gezaehlt.click();
      expect(await ueberlauf()).toEqual([]);
      /*
       * IDA-458: es fehlt etwas, also steht „Holen · n Teile" neben „Weiterzählen" — zwei Knöpfe in
       * der Leiste, die am Telefon umbricht statt überzulaufen. Die Holliste ist ein eigener Schirm
       * und führt an dieselbe Stelle zurück.
       */
      const holen = stand.locator("[data-rolle='holen']");
      await expect(holen).toContainText(/^Holen · \d+ Teile?$/);
      await expect(stand.getByRole("button", { name: "Weiterzählen" })).toBeVisible();
      expect(await ueberlauf()).toEqual([]);
      await info.attach(`holen-${breite}`, { body: await page.screenshot(), contentType: "image/png" });
      await holen.click();
      await expect(page.locator("[data-rolle='holliste-stand']")).toContainText("Stand jetzt");
      await expect(page.locator("[data-rolle='nf-zeile']").first()).toContainText("E2E Geräte Pflaster");
      // IDA-476: Stammplatz als Gruppenkopf, darunter der Nachfüllplatz — beide umbrechen.
      await expect(page.locator("[data-rolle='hol-fach']").first()).toContainText("Handlager, Ebene 12, Fach A3");
      await expect(page.locator("[data-rolle='nf-nachfuell']").first())
        .toContainText("E2E Einräum-Schrank, Ebene 3, Fach RESERVE-LANG-0001");
      expect(await ueberlauf()).toEqual([]);
      await info.attach(`holliste-${breite}`, { body: await page.screenshot(), contentType: "image/png" });
      await page.locator("[data-rolle='holliste-fertig']").click();
      await expect(page.locator("[data-rolle='holliste-stand']")).toHaveCount(0);
      await page.getByRole("button", { name: "Fach fertig" }).click();
      const weiter = page.getByRole("button", { name: "Weiter", exact: true });
      await expect(weiter).toBeVisible();
      await expect(stand).toHaveCount(0);
      await expect(leiste).toContainText("Alles gezählt");
      expect(await ueberlauf()).toEqual([]);
      await leiste.scrollIntoViewIfNeeded();
      await info.attach(`gezaehlt-${breite}`, { body: await page.screenshot(), contentType: "image/png" });
    });
  }
});
