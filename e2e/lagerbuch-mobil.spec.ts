import { test, expect, type Page } from "@playwright/test";
import { devLogin, warteAufSpaltenaufteilung } from "./fixtures";
import {
  E2E_TOKEN_HELFER,
  LAGERBUCH_ADMIN_GRUPPE,
  LAGERBUCH_HOST,
  lagerbuchUrl,
} from "./helpers/lagerbuch";

/**
 * DREI BREITEN, NICHT ZWEI (Spec §12.2, docs/design/README.md:199-212).
 *
 * „Wer nur die Enden misst, prueft die Mitte nicht; die Mitte ist jedes Tablet
 * im Hochformat. Der Desktop-Lauf ist keine Zugabe: ein Test, der nur bei
 * 390px misst, kann eine display:none-Regel gar nicht widerlegen."
 *
 * jsdom kann Media Queries STRUKTURELL nicht auswerten — ein Vitest, der „auf
 * 390px ist X unsichtbar" behauptet, geht IMMER durch, weil es im DOM sucht
 * statt einen Browser zu befragen. Diese Datei ist die einzige Stelle, an der
 * die Aussage ueberhaupt entsteht.
 *
 * KEINE UEBERSCHNEIDUNG mit lagerbuch-verwaltung.spec.ts (Teil 5, T150): dort
 * stehen die aria-current-Zusage und die scrollWidth-Zusage DER MODULNAV bei
 * 1280x720 gegen die .modulnav-Reparatur. Hier steht nur, was an MEHREREN
 * Breiten gemessen wird — das DOKUMENT, Tapflaechen/Feldschrift und der
 * Etikettenbogen.
 *
 * Host, Admin-Gruppe und URLs kommen ausschliesslich aus
 * `e2e/helpers/lagerbuch.ts` (Festlegung H9, Ruling A9) — kein Literal wie
 * "http://lagerbuch.localtest.me:3100" oder `["lagerbuch-admin"]`.
 *
 * JEDER Test traegt ein POSITIVES Merkmal, das beweist, dass er die RICHTIGE
 * Seite misst und nicht eine 404: Status 200 UND ein Anker, der nur auf der
 * echten Seite existiert. Ohne (oder mit falschem) `groups` bezeugt der Lauf
 * sonst den 404 aus §11.5 Zustand 19 — und eine 404-Seite hat weder Ueberlauf
 * noch zu kleine Tapziele, besteht also jede Zusicherung hier stillschweigend
 * (Ruling A9, `e2e/helpers/lagerbuch.ts` Kopfkommentar). `/verwaltung/etiketten`
 * liegt in der (druck)-Routegruppe und traegt DESHALB KEIN `suite-header`
 * (`lagerbuch-etiketten.spec.ts:115-120`) — der Anker ist dort `lb-basis`.
 */

const BREITEN = [
  { name: "Telefon", width: 390, height: 844 },
  /*
   * DIE MITTE. 834x1112 ist das iPad im Hochformat — der einzige der drei
   * Viewports zwischen dem Suite-Breakpoint (768) und dem Desktop.
   */
  { name: "Tablet hoch", width: 834, height: 1112 },
  /*
   * KEINE ZUGABE. Ein Test, der nur bei 390px misst, kann eine
   * `display:none`-Regel gar nicht widerlegen: dort sagen die richtige und
   * die kaputte Fassung beide „sichtbar".
   */
  { name: "Desktop", width: 1280, height: 720 },
] as const;

/**
 * Die drei Seiten mit dem groessten Ueberlaufrisiko: die breiteste Tabelle
 * (Artikel), die Kachelreihe der Uebersicht und der Etikettenbogen mit seinem
 * festen Millimeterraster. Je Seite ein eigener, echter Anker — antds interne
 * Klassen sind kein Ersatz dafuer (Global Constraints).
 *
 * ⚠️ REVIEW-FIX (Befund 1, 11.08.2026): `suite-header` sitzt auf SHELL-Ebene
 * und existiert auf JEDER Arbeitsseite des Moduls — er unterscheidet nicht
 * zwischen `/verwaltung/artikel` und `/verwaltung`. Ein stiller Redirect
 * (Route-Kollaps auf `/verwaltung`) bestand die alte Fassung dieses Tests
 * unbemerkt: HTTP 200, `suite-header` da, Dashboard laeuft nicht ueber — genau
 * der Fehlerzustand, den der Anker ausschliessen soll (Falle 3: „in welchem
 * falschen Zustand waere die Zusicherung auch gruen?"). Jetzt seitenspezifisch:
 * das Suchfeld (nur auf der Artikelliste) und ein
 * Textanker fuer `/verwaltung` (dort existiert kein Testid — keins in einer
 * Produktionsdatei ergaenzt, das waere ausserhalb des Testumfangs).
 */
const SEITEN: { pfad: string; anker: (page: Page) => Promise<void> }[] = [
  {
    pfad: "/verwaltung/artikel",
    anker: async (page) => {
      await expect(page.getByRole("searchbox", { name: "Artikel, Fach oder Charge" })).toBeVisible();
    },
  },
  {
    pfad: "/verwaltung",
    anker: async (page) => {
      // Kein Testid auf dieser Seite — Textanker statt neuem
      // data-testid in Produktionscode.
      await expect(page.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
    },
  },
  {
    pfad: "/verwaltung/etiketten",
    anker: async (page) => {
      // (druck)-Routegruppe: KEIN suite-header (lagerbuch-etiketten.spec.ts:119).
      await expect(page.getByTestId("lb-basis")).toBeVisible();
    },
  },
];

/**
 * Alles, was rechts aus dem Sichtfeld ragt — MIT Namen, damit ein Fehlschlag
 * den Verursacher nennt und nicht nur eine Zahl. Lokal in dieser Datei, NICHT
 * in `e2e/helpers/lagerbuch.ts`: A9 legt fest, was diese Datei traegt (Host,
 * Gruppe, Port, URLs, Token-Codes), und ein Layout-Helfer gehoert nicht dazu
 * (Vorbild: `e2e/files-mobil.spec.ts:346-366` haelt ihn ebenfalls lokal).
 */
/**
 * ⚠️ `doc` ALLEIN IST FUER DEN HELFER-ZWEIG BLIND, und das hat einen gemeldeten
 * Defekt durchgelassen (2026-08-14: „auf mobile laesst sich die Helfer-View
 * verschieben, die ist zu breit").
 *
 * `.rahmen` traegt `overflow: hidden` (`_ui/helfer.module.css`) — damit KANN
 * `document.documentElement.scrollWidth` dort nie ueber die Fensterbreite
 * gehen, gleichgueltig wie breit der Inhalt wird. Gescrollt wird eine Ebene
 * tiefer: `.inhalt` (das `<main>`) hat `overflow-y: auto`, und ein
 * `overflow-x: visible` daneben zieht der Browser auf `auto` hoch (CSS
 * Overflow 3, §3). Gemessen wurden dort 416px Inhalt in einem 390px-Kasten,
 * waehrend `doc` unveraendert 390 meldete und der Test gruen blieb.
 *
 * Deshalb misst `innen` JEDEN Scrollkasten der Seite. Das ist keine
 * Verdopplung von `doc`: die beiden treffen verschiedene Bauformen — `doc` die
 * Seiten ohne eigenen Rahmen (Verwaltung), `innen` die mit.
 *
 * `schuldige` bleibt am Fenster gemessen und ist damit auch fuer `innen`
 * brauchbar: was rechts aus dem SICHTFELD ragt, ist genau das, was den inneren
 * Kasten aufgeblasen hat.
 */
async function ueberlauf(page: Page) {
  return page.evaluate(() => ({
    vw: window.innerWidth,
    doc: document.documentElement.scrollWidth,
    innen: [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 1)
      .map((el) => {
        const klasse = typeof el.className === "string" ? el.className : "";
        return `${el.tagName}.${klasse.slice(0, 40)} ${el.scrollWidth}>${el.clientWidth}`;
      })
      .slice(0, 5),
    schuldige: [...document.querySelectorAll("body *")]
      .filter((el) => {
        const b = el.getBoundingClientRect();
        return b.right > window.innerWidth + 1 && b.width > 1 && b.height > 1;
      })
      .map((el) => {
        const b = el.getBoundingClientRect();
        const klasse = typeof el.className === "string" ? el.className : "";
        return `${el.tagName}.${klasse.slice(0, 40)} rechts=${Math.round(b.right)}`;
      })
      .slice(0, 5),
  }));
}

for (const b of BREITEN) {
  test.describe(`${b.name} (${b.width}x${b.height})`, () => {
    test.use({ viewport: { width: b.width, height: b.height } });

    test.describe("Waagerechter Ueberlauf", () => {
      for (const seite of SEITEN) {
        test(`${seite.pfad} laeuft nicht ueber`, async ({ page }) => {
          await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });

          const antwort = await page.goto(lagerbuchUrl(seite.pfad));
          expect(antwort?.status(), `${seite.pfad}: HTTP`).toBe(200);
          // ERST NACHWEISEN, DASS ES DIE RICHTIGE SEITE IST — sonst misst der
          // Rest hier eine 404, die konstruktionsbedingt nicht ueberlaeuft.
          await seite.anker(page);
          await page.waitForLoadState("networkidle"); await warteAufSpaltenaufteilung(page);

          /*
           * Das DOKUMENT darf nicht waagerecht scrollen. Breite Inhalte
           * (Tabellen) duerfen es sehr wohl in ihrem eigenen Container —
           * deshalb wird documentElement gemessen und nicht der Tabellenrumpf.
           * `Table` traegt dafuer scroll={{ x: "max-content" }} (Teil 5, §2).
           */
          const mass = await ueberlauf(page);
          expect(
            mass.doc,
            `${seite.pfad} bei ${b.width}px: ${mass.schuldige.join(" | ")}`,
          ).toBeLessThanOrEqual(mass.vw);
        });
      }
    });

    test.describe("Der Etikettenbogen", () => {
      /**
       * Das Raster ist `repeat(auto-fill, 48.5mm)` — es bricht von selbst um.
       * Der Test belegt, dass die KACHEL ihre Millimeter behaelt: waere sie
       * prozentual, passte der Bogen zwar auf jeden Bildschirm und auf kein
       * Etikettenblatt (`druck.css:49-63`).
       */
      test(`Kachelbreite bleibt bei ${b.width}px in Millimetern`, async ({ page }) => {
        await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });

        const antwort = await page.goto(lagerbuchUrl("/verwaltung/etiketten"));
        expect(antwort?.status(), "/verwaltung/etiketten: HTTP").toBe(200);
        await page.waitForLoadState("networkidle");

        // Kein .first() (Global Constraints): .nth(0) greift auf ein Element,
        // dessen Anwesenheit die Zeile darueber im selben Test bereits
        // erzwungen hat (Seed liefert immer mindestens einen Artikel/Token).
        const kachel = page.locator(".lb-etikett").nth(0);
        await expect(kachel).toBeVisible();
        const box = await kachel.boundingBox();
        expect(box, "Kachel hat keinen Kasten").not.toBeNull();
        // 48.5mm bei 96dpi ≈ 183.3px. Toleranz 2px fuer Rundung und Rahmen.
        expect(box!.width, `Kachel bei ${b.width}px`).toBeGreaterThan(181);
        expect(box!.width, `Kachel bei ${b.width}px`).toBeLessThan(186);
      });
    });
  });
}

/**
 * §6.7.3 / §7.7.2: KEIN Eingabeelement unter 16px, und §7.7.2: 44px Tapmass.
 * Gemessen wird NUR bei 390px, weil dort die Finger sind — anders als der
 * Ueberlauf und die Etikettenkachel oben ist das keine Aussage ueber eine
 * verschobene Media Query, sondern ueber Touch-Ergonomie, die es bei 834px
 * und 1280px so nicht gibt.
 */
test.describe("Tapflaechen und Feldschrift bei 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  /**
   * Der Suite-Riegel `core/theme/feldschrift.test.ts` hat dafuer bekannte
   * Luecken, und ein Quelltext-Scan sieht ohnehin nur Deklarationen, nicht
   * die aufgeloeste Kaskade (Falle 5) — nur ein echter Browser sieht das.
   *
   * ⚠️ DER AUSSCHLUSS FUER `.ant-select-input` IST MIT DRK-190/DRK-191 FORT,
   * UND ZWAR WEIL DIE URSACHE BEHOBEN IST, NICHT WEIL DER BEFUND VERJAEHRT WAERE.
   * Hier stand ab dem 11.08.2026 eine begruendete Ausnahme: das Eingabefeld
   * eines antd-`Select` mass 14px, war aber `readonly` und ohne Wert, zeigte
   * also nie sichtbaren Text. Zwei Dinge haben sich seither geaendert. Erstens
   * ist der alte Grund fuer die 16px weg — `app/layout.tsx` sperrt den Zoom
   * suiteweit, iOS zoomt nirgends mehr — und der neue ist der umgekehrte: ohne
   * Zoom kann niemand mehr heranholen, was zu klein ist, und das gilt fuer
   * jeden sichtbaren Text. Zweitens ist das Feld eben NICHT immer leer: 21 der
   * 44 Auswahlfelder der Suite haben eine Suche, und der getippte Text steht
   * genau dort.
   *
   * Die Quelle der 14px war `antd/es/select/style/select-input.js`
   * (`.ant-select-input { font-size: inherit }`, geerbt von `.ant-select` mit
   * `token.fontSize` = 14); die alte Ausnahme in `globals.css` zielte auf
   * `.ant-select-selector` und lief seit antd 6 ins Leere. `globals.css` setzt
   * dem Auswahlfeld jetzt `--ant-select-font-size`/`-line-height`/`-font-height`
   * (16px / 1.5 / 24px), `core/theme/selektschrift.test.ts` misst das an antds
   * erzeugtem CSS, und dieser Test hier misst die Kaskade im Browser — ohne
   * Ausnahme. Der Select ist damit nicht laenger ein Sonderfall, sondern der
   * interessanteste Fall der gemessenen Menge.
   */
  test("kein Eingabefeld unter 16px", async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });

    const antwort = await page.goto(lagerbuchUrl("/verwaltung/artikel"));
    expect(antwort?.status(), "/verwaltung/artikel: HTTP").toBe(200);
    // Seitenspezifisches Merkmal (Review-Fix Befund 2): Status 200 + „hat
    // Eingabefelder" gilt auch auf der Login-Seite und praktisch jeder
    // Suite-Seite. Dieses Suchfeld steht nur auf der Artikelliste.
    await expect(page.getByRole("searchbox", { name: "Artikel, Fach oder Charge" })).toBeVisible();
    await page.waitForLoadState("networkidle");

    // ERST NACHWEISEN, DASS ES ETWAS ZU MESSEN GIBT — sonst erfuellt eine
    // leere Menge „kein Feld unter 16px" muehelos, ohne je etwas zu pruefen
    // (Lehre 3 aus T167/T168: in welchem falschen Zustand waere das gruen?).
    // Das Suchfeld traegt ein Eingabefeld ausserhalb
    // jedes Modals — kein Formular oeffnen noetig.
    const felder = page.locator(
      "input:not([type=radio]):not([type=checkbox]):not([type=hidden]), textarea, select",
    );
    expect(
      await felder.count(),
      "die Seite muss Eingabefelder tragen, sonst misst der Test nichts",
    ).toBeGreaterThan(0);

    const zuKlein = await page.evaluate(() =>
      [...document.querySelectorAll("input, textarea, select")]
        .map((e) => ({
          tag: e.tagName,
          groesse: parseFloat(getComputedStyle(e).fontSize),
          typ: (e as HTMLInputElement).type ?? "",
        }))
        // Kontrollkaestchen und Schalter tragen keine Textgroesse.
        .filter((e) => !["checkbox", "radio", "hidden"].includes(e.typ))
        .filter((e) => e.groesse < 16),
    );
    expect(zuKlein).toEqual([]);
  });

  /**
   * §7.7.2: 44px Tapmass, gemessen auf einer Verwaltungsseite mit echten
   * Zeilenaktionen. Der Helfer-Zweig traegt seine eigene Zusage in
   * `lagerbuch-helfer.spec.ts`, deshalb steht sie hier nicht ein zweites Mal.
   *
   * KEIN defensiver Uebersprung (Global Constraints): statt unsichtbare
   * Bedienelemente per `if (!isVisible()) continue` zu ignorieren, werden alle
   * Kaesten in EINEM `page.evaluate` gemessen und Nulldimensionen (nicht
   * gerendert, z. B. eine geschlossene Modal-Aktion) als Datenfilter
   * ausgeschlossen — dieselbe Bauform wie `zuKleineZiele` in
   * `e2e/files-mobil.spec.ts`. Die Kandidatenzahl wird VORHER separat
   * bestaetigt, damit eine leere Fundmenge nicht unbemerkt als „bestanden"
   * durchgeht — ueber DENSELBEN Elementselektor wie die Messung selbst
   * (Review-Fix Minor: `getByRole("button")` und `querySelectorAll("button")`
   * sind keine deckungsgleichen Mengen, `a role="button"` zaehlte sonst mit,
   * ohne je gemessen zu werden).
   *
   * ⚠️ DIE MESSUNG WAR ENGER ALS DIE ZUSAGE, DIE SIE TRAGEN SOLL. Sie las nur
   * `button` und nur die HOEHE; das im Docstring genannte Vorbild liest
   * `a[href], button, input, textarea, select` und BEIDE Kanten. Durch fielen
   * damit (a) jeder Knopf, der 44 px hoch, aber schmaler ist — also genau die
   * Icon-only-Zeilenaktion, fuer die §7.7.2 existiert (`BestellListe.tsx`
   * rendert eine als `<Button shape="circle">`) — und (b) jede `<a>`-Aktion und
   * jeder Link der Modulnavigation, die auf `/verwaltung/bestellung`
   * mitrendern. §7.7.2
   * spricht vom Tapmass, also von der FLAECHE. Die Luecke war still: sie sah aus
   * wie Deckung.
   *
   * ⚠️ Der Radio-/Checkbox-Sonderfall des Vorbilds wird MITUEBERNOMMEN, nicht
   * weggelassen: dort wird bewusst das umschliessende `<label>` gemessen und
   * nicht der 22px-UA-Knopf („das ganze Label ist das Ziel"). Wer stur den
   * `<input>` misst, meldet Fehlschlaege, die keine sind, und repariert am Ende
   * eine richtige Entscheidung weg.
   */
  test("jede Zeilenaktion ist mindestens 44 x 44 px", async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });

    const antwort = await page.goto(lagerbuchUrl("/verwaltung/bestellung"));
    expect(antwort?.status(), "/verwaltung/bestellung: HTTP").toBe(200);
    // Seitenspezifisches Merkmal (Review-Fix Befund 2): Status 200 + „hat
    // Knoepfe" gilt auf praktisch jeder Suite-Seite. `lb-kopieren` existiert
    // nur auf der Bestellliste (`BestellListe.tsx:213`).
    await expect(page.getByTestId("lb-kopieren")).toBeVisible();
    await page.waitForLoadState("networkidle");

    // ⚠️ Vorbedingung und Messung lesen DIESELBE Menge — sonst bestaetigt die
    // Vorbedingung Kandidaten, die nie gemessen werden (und umgekehrt).
    const ZIELE = "a[href], button, input, textarea, select";
    const kandidaten = page.locator(ZIELE);
    const n = await kandidaten.count();
    expect(n, "die Seite muss Bedienelemente tragen, sonst misst der Test nichts").toBeGreaterThan(
      0,
    );

    const zuKlein = await page.evaluate((ziele) =>
      [...document.querySelectorAll(ziele)]
        .map((el) => {
          // Bei Radio/Checkbox ist das umschliessende `<label>` das Tapziel,
          // nicht der 22px-UA-Knopf — 1:1 aus `files-mobil.spec.ts`.
          const typ = el.getAttribute("type");
          const ziel = typ === "radio" || typ === "checkbox" ? (el.closest("label") ?? el) : el;
          const box = ziel.getBoundingClientRect();
          const text = (
            el.getAttribute("aria-label") ||
            el.textContent ||
            ziel.textContent ||
            el.id ||
            el.tagName
          )
            .trim()
            .slice(0, 30);
          return { text, w: Math.round(box.width), h: Math.round(box.height) };
        })
        // Nulldimensionen sind nicht gerendert (display:none, geschlossenes
        // Modal) — ein „0x0"-Befund waere ein Phantom, kein echter Fund.
        .filter((z) => (z.w > 0 || z.h > 0) && (z.w < 44 || z.h < 44))
        .map((z) => `${z.text} ${z.w}x${z.h}`),
      ZIELE,
    );
    expect(zuKlein, "Bedienelemente unter 44 x 44 px").toEqual([]);
  });
});

test.describe("Der lange Artikelname bei 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  /**
   * DIE ZEILE, DIE DEN SCHRUMPFENDEN QR FAENGT (§8.4, 8-I Punkt 2).
   *
   * `.lb-etikett` ist ein Flex-Container. Saesse `flex: none` am SVG statt am
   * Umschlag `.lb-etikettQr`, koennte der Umschlag schrumpfen — und ein
   * LANGER Artikelname draengte den Code unter 20mm. Genauso, wenn
   * `text-overflow: ellipsis` wirkungslos ist, weil die Textknoten inline
   * geblieben sind: dann gibt es nichts zu kuerzen, und der Text nimmt sich
   * den Platz.
   *
   * Beides ist am Bildschirm nur an EINER Zahl zu sehen, und §8.4 sagt es
   * woertlich: „wird winzig, OHNE dass ein Test anschlaegt". Dieser Test ist
   * der Anschlag.
   *
   * ⚠️ DER SEED MUSS EINEN BEWUSST LANGEN ARTIKELNAMEN LIEFERN (Ruling A10):
   * `e2e/seed-lagerbuch.ts` traegt seit diesem Task „E2E Check Kompressen
   * steril 10x10cm" (35 Zeichen) statt der frueheren 20. Die Grenze unten
   * bleibt bei 28 — sie wird NICHT abgesenkt, das machte die Zeile zum No-op.
   *
   * Der lange Name wird ueber EIGENE ITERATION der Kacheln gefunden statt
   * ueber parallele Index-Listen (drei getrennte `.allTextContents()`-Arrays
   * koennten bei einer strukturellen Aenderung der Kachel auseinanderlaufen):
   * die Kachel mit dem laengsten Titel wird direkt aus `.lb-etikett` selbst
   * bestimmt, und QR/Titel/Unterzeile werden INNERHALB dieser einen Kachel
   * gemessen.
   */
  test("der QR behaelt 20mm auch bei einem langen Artikelnamen", async ({ page }) => {
    await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });

    const antwort = await page.goto(lagerbuchUrl("/verwaltung/etiketten"));
    expect(antwort?.status(), "/verwaltung/etiketten: HTTP").toBe(200);
    await page.waitForLoadState("networkidle");

    const kacheln = page.locator(".lb-etikett");
    const n = await kacheln.count();
    expect(n, "der Seed muss mindestens ein Etikett liefern").toBeGreaterThan(0);

    let langIndex = -1;
    let laengster = "";
    for (let i = 0; i < n; i += 1) {
      const titel = (await kacheln.nth(i).locator(".lb-etikettTitel").textContent()) ?? "";
      if (titel.length > laengster.length) {
        laengster = titel;
        langIndex = i;
      }
    }
    expect(laengster.length, "der Seed braucht einen Artikelnamen ueber 28 Zeichen").toBeGreaterThan(
      28,
    );
    const kachel = kacheln.nth(langIndex);

    const qr = kachel.locator(".lb-etikettQr > svg");
    const qrBox = await qr.boundingBox();
    expect(qrBox, "QR-SVG hat keinen Kasten").not.toBeNull();
    // 20mm bei 96dpi ≈ 75.6px. Toleranz nach unten 2px.
    expect(qrBox!.width, "QR-Breite").toBeGreaterThan(74);
    expect(qrBox!.height, "QR-Hoehe").toBeGreaterThan(74);

    /**
     * Und die zweite Haelfte derselben Ursache: Titel und Unterzeile stehen
     * UNTEREINANDER. Blieben sie inline, saessen sie nebeneinander — und
     * text-overflow:ellipsis waere wirkungslos.
     */
    const titelBox = await kachel.locator(".lb-etikettTitel").boundingBox();
    const subBox = await kachel.locator(".lb-etikettSub").boundingBox();
    expect(titelBox, "Titel hat keinen Kasten").not.toBeNull();
    expect(subBox, "Unterzeile hat keinen Kasten").not.toBeNull();
    expect(subBox!.y, "Unterzeile steht unter dem Titel").toBeGreaterThanOrEqual(
      titelBox!.y + titelBox!.height - 1,
    );

    /**
     * IDA-275: der lange Name BRICHT UM (mehr als eine 11px-Zeile hoch), und
     * die Unterzeile bleibt dabei ganz in der Kachel — die Kachel schneidet mit
     * `overflow: hidden`, ein Ueberstand waere auf dem Etikett still weg.
     */
    expect(titelBox!.height, "der lange Titel bricht um").toBeGreaterThan(2 * 11);
    const kachelBox = await kachel.boundingBox();
    expect(kachelBox, "Kachel hat keinen Kasten").not.toBeNull();
    expect(subBox!.y + subBox!.height, "Unterzeile endet in der Kachel").toBeLessThanOrEqual(
      kachelBox!.y + kachelBox!.height + 0.5,
    );
    expect(titelBox!.y, "Titel beginnt in der Kachel").toBeGreaterThanOrEqual(kachelBox!.y - 0.5);
  });
});

/**
 * DER HELFER-ZWEIG BEI DREI BREITEN (12.08.2026, Betreiberentscheidung 14).
 *
 * ⚠️ WARUM ER BISHER FEHLTE UND WARUM DAS JETZT NICHT MEHR TRAGBAR IST: der
 * Ueberlauftest oben deckt drei VERWALTUNGSseiten ab. Solange der Helfer-Weg
 * auf 560px gekappt war, konnte er konstruktionsbedingt nicht ueberlaufen —
 * die Luecke war ungefaehrlich. Mit der zweiten Fassung ab 768px ist sie es
 * nicht mehr: `.fachraster` und `.karteRaster` erzeugen echte Rasterbreiten.
 *
 * KEIN devLogin. Der Helfer-Zweig kennt keine Anmeldung, sondern eine
 * Token-Sitzung: `/t/<code>` loest den Code ein und setzt das Sitzungscookie.
 * Ein `devLogin` hier fuehrte auf die Verwaltung und bezeugte die falsche
 * Seite — derselbe Fehlerzustand, gegen den Ruling A9 die Anker oben verlangt.
 *
 * ⚠️ ABWEICHUNG VON DER PLANVORLAGE (Task 7): der Brief-Entwurf zitierte Token
 * `100-100` und Fahrzeug `fz-rtw-1` aus `_lib/seedLokal.ts` — das ist der
 * LOKALE Dev-Seed (`pnpm seed:lokal`), nicht die Daten, die
 * `e2e/seed-lagerbuch.ts` fuer den Playwright-`webServer` anlegt. Dort heisst
 * der Helfer-Code `E2E_TOKEN_HELFER` ("111-111", `e2e/helpers/lagerbuch.ts`)
 * und das einzige Check-Fahrzeug `e2e-fahrzeug` ("E2E RTW",
 * `e2e/seed-lagerbuch.ts:170`) — 1:1 aus dem bestehenden
 * `lagerbuch-helfer.spec.ts:418-420`. Mit den Brief-Literalen liefe dieser
 * Block gegen einen 404/leeren Zugang, nicht gegen den Helfer-Zweig.
 */
test.describe("Der Helfer-Zweig laeuft bei keiner Breite ueber", () => {
  const HELFER_SEITEN: { pfad: string; anker: (page: Page) => Promise<void> }[] = [
    {
      pfad: "/helfer",
      anker: async (page) => {
        await expect(page.getByTestId("lb-tableiste")).toBeVisible();
        await expect(page.getByText("Artikel wählen", { exact: true })).toBeVisible();
      },
    },
    {
      pfad: "/helfer/check?fz=e2e-fahrzeug&art=voll",
      anker: async (page) => {
        await expect(page.getByTestId("lb-tableiste")).toBeVisible();
        // Der Zaehlbildschirm, nicht die Fahrzeugwahl — nur er traegt das Raster.
        await expect(page.locator("[data-rolle='zaehlliste']")).toBeVisible();
      },
    },
  ];

  for (const b of BREITEN) {
    test.describe(`${b.name} (${b.width}x${b.height})`, () => {
      test.use({ viewport: { width: b.width, height: b.height } });

      for (const seite of HELFER_SEITEN) {
        test(`${seite.pfad} laeuft nicht ueber`, async ({ page }) => {
          // E2E_TOKEN_HELFER = "111-111" (`e2e/helpers/lagerbuch.ts`), die
          // EINE Quelle fuer die Token-Codes in dieser Suite (Ruling A9).
          const einloesen = await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
          expect(einloesen?.status(), `/t/${E2E_TOKEN_HELFER}: HTTP`).toBe(200);

          const antwort = await page.goto(lagerbuchUrl(seite.pfad));
          expect(antwort?.status(), `${seite.pfad}: HTTP`).toBe(200);
          await seite.anker(page);
          await page.waitForLoadState("networkidle");

          const mass = await ueberlauf(page);
          expect(
            mass.doc,
            `${seite.pfad} bei ${b.width}px: ${mass.schuldige.join(" | ")}`,
          ).toBeLessThanOrEqual(mass.vw);
          /*
           * DIE ZUSAGE, DIE HIER GEFEHLT HAT. `.rahmen { overflow: hidden }`
           * haelt `doc` fuer diesen Zweig konstant auf der Fensterbreite — die
           * Zeile darueber konnte den gemeldeten Defekt gar nicht sehen
           * (gemessen: `<main>` 416 in 390, `doc` 390, Test gruen). Der
           * Helfer schob die Liste dabei mit dem Finger seitwaerts.
           *
           * Ausfuehrliche Begruendung an `ueberlauf` oben in dieser Datei.
           */
          expect(
            mass.innen,
            `${seite.pfad} bei ${b.width}px scrollt innen: ${mass.schuldige.join(" | ")}`,
          ).toEqual([]);
        });
      }

      /*
       * IDA-443: die Rückfrage unter dem Zählfeld ist eine volle Zeile in der Zählzeile — mit
       * Knopf. Sie darf nicht seitwärts schieben, und „Stimmt so" ist ein 56er-Tippziel (Falle 4).
       */
      test("die Rückfrage bei hoher Zahl läuft nicht über", async ({ page }) => {
        expect((await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`)))?.status()).toBe(200);
        expect((await page.goto(lagerbuchUrl("/helfer/check?fz=e2e-fahrzeug&art=voll")))?.status()).toBe(200);
        const feld = page.locator("[data-rolle='zaehlzeile'] input[type='text']").first();
        await feld.fill("999");
        const frage = page.locator("[data-rolle='zaehl-rueckfrage']");
        await expect(frage).toContainText("Das ist viel mehr als erwartet.");
        const knopf = frage.locator("[data-rolle='zaehl-stimmt-so']");
        expect((await knopf.boundingBox())!.height).toBeGreaterThanOrEqual(56);

        const mass = await ueberlauf(page);
        expect(mass.doc, mass.schuldige.join(" | ")).toBeLessThanOrEqual(mass.vw);
        expect(mass.innen, mass.schuldige.join(" | ")).toEqual([]);

        await knopf.click();
        await expect(frage).toHaveCount(0);
        await expect(feld).toHaveValue("999");
      });

      /*
       * IDA-445: „+1 Pkg." steht im Bedienband links vom Stepper. Am Telefon bricht die Gruppe in
       * eine eigene Zeile um — der Knopf darf nicht über den Rand schieben, der Verfallsknopf nicht
       * abgeschnitten werden, und alles bleibt ein 56er-Tippziel (Falle 4).
       */
      test("„+1 Packung“ passt ins Bedienband und zählt", async ({ page }) => {
        expect((await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`)))?.status()).toBe(200);
        expect((await page.goto(lagerbuchUrl("/helfer/check?fz=e2e-fahrzeug&art=voll")))?.status()).toBe(200);
        const zeile = page.locator("[data-rolle='zaehlzeile']").first();
        const plusPackung = zeile.locator("[data-rolle='packung-plus']");
        await expect(plusPackung).toHaveText("+1 Pkg.");
        await expect(zeile.locator("[data-rolle='packung-angabe']")).toHaveText("1 Pkg. = 10 Stk.");

        const knopf = (await plusPackung.boundingBox())!;
        const karte = (await zeile.boundingBox())!;
        const minus = (await zeile.getByRole("button", { name: /verringern$/ }).boundingBox())!;
        const plus = (await zeile.getByRole("button", { name: /erhöhen$/ }).boundingBox())!;
        const verfall = (await zeile.locator("[data-rolle='verfall-knopf']").boundingBox())!;
        expect(knopf.height).toBeGreaterThanOrEqual(56);
        expect(minus.width).toBeGreaterThanOrEqual(56);
        expect(plus.x + plus.width, "Stepper ragt aus der Zeile").toBeLessThanOrEqual(karte.x + karte.width + 0.5);
        expect(knopf.x, "„+1“ liegt links vom Stepper").toBeLessThan(minus.x);
        // Nebeneinander (breit) oder die Gruppe in eigener Zeile darunter (Telefon) — nie übereinander.
        const nebeneinander = verfall.x + verfall.width <= knopf.x;
        const darunter = verfall.y + verfall.height <= knopf.y;
        expect(nebeneinander || darunter, "Verfallsknopf und „+1“ überlappen").toBe(true);
        expect(verfall.width, "der Verfallsknopf bleibt antippbar").toBeGreaterThanOrEqual(44);

        const mass = await ueberlauf(page);
        expect(mass.doc, mass.schuldige.join(" | ")).toBeLessThanOrEqual(mass.vw);
        expect(mass.innen, mass.schuldige.join(" | ")).toEqual([]);

        await plusPackung.click();
        await plusPackung.click();
        await expect(zeile.locator("input[type='text']")).toHaveValue("20");
      });
    });
  }

  /**
   * DIE REITERLEISTE WECHSELT DIE SEITE — die eine Zusage, die ein
   * Quelltext-Scan nicht besitzen kann. `bauform.test.ts` sieht `order: -1`
   * als Deklaration; ob die Leiste dadurch tatsaechlich ueber dem Inhalt
   * landet, sieht nur ein Browser (Falle 5: die Regel steht richtig da und
   * greift nur nicht).
   */
  test("Reiterleiste steht bei 390px unten und bei 1280px oben", async ({ page }) => {
    const kante = async () => {
      const leiste = await page.getByTestId("lb-tableiste").boundingBox();
      const inhalt = await page.locator("main").boundingBox();
      expect(leiste, "Reiterleiste hat keinen Kasten").not.toBeNull();
      expect(inhalt, "Inhaltsbereich hat keinen Kasten").not.toBeNull();
      return { leiste: leiste!, inhalt: inhalt! };
    };

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(lagerbuchUrl(`/t/${E2E_TOKEN_HELFER}`));
    await page.goto(lagerbuchUrl("/helfer"));
    await expect(page.getByTestId("lb-tableiste")).toBeVisible();
    const schmal = await kante();
    expect(schmal.leiste.y, "bei 390px gehoert die Leiste unter den Inhalt")
      .toBeGreaterThan(schmal.inhalt.y);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.reload();
    await expect(page.getByTestId("lb-tableiste")).toBeVisible();
    const breit = await kante();
    expect(breit.leiste.y, "bei 1280px gehoert die Leiste ueber den Inhalt")
      .toBeLessThan(breit.inhalt.y);
  });
});
