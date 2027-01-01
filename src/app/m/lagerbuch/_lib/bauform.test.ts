import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * DIE MODULWEITEN QUELLTEXT-ZUSICHERUNGEN (§3.8.2).
 *
 * Sie belegen NICHT, dass etwas wirkt, sondern dass eine BAUFORM eingehalten
 * ist. Genau dafuer sind sie die richtige Ebene — jede Zeile hier faengt einen
 * Fehler, der typkorrekt, lint-sauber und fuer `pnpm build` unsichtbar waere.
 * Vorbild: `src/core/ikonen/ikonen.test.ts` riegelt Falle 7 repo-weit ab.
 *
 * DIE SCANS WAREN BIS TEIL 4 DURCHWEG IN DER EIGENSCHAFTSFORM (Festlegung G3):
 * sie tolerieren Dateien, die es noch nicht gibt. Das war noetig, weil `_ui/`,
 * `_actions/` und die drei Weichen-Dateien erst ab Teil 4 entstehen — und ein
 * Scan, der die EXISTENZ behauptet, waere am ersten Tag rot und wuerde
 * abgeschaltet statt repariert.
 *
 * WER SIE VERSCHAERFT:
 *   Teil 4 ergaenzt HIER den `usePathname`-Scan (§7.8.2), Teil 5 / T109
 *   reconciliert ihn mit der einen namentlichen Ausnahme `_ui/useUrlFilter.ts`.
 *   Die Weichen-Zusicherung traegt seit Teil 4 eine Existenzpflicht. Es entsteht
 *   KEINE zweite Scan-Datei.
 *
 * ⚠️ STAND NACH TEIL 6, T173 (der Abnahme). Der Satz „ALLE Scans stehen in der
 * Eigenschaftsform" ist seither FALSCH, und wer ihn weiter liest, haelt zwei
 * Bloecke fuer harmloser, als sie sind. Existenzpflicht tragen jetzt:
 *
 *   - der Weichen-Block (E9, eingeloest von T173): ALLE DREI Dateien —
 *     `page.tsx` (T81), `a/[artikelId]/page.tsx` (T83) und `g/[code]/page.tsx`
 *     (T164, Teil 6) — bis T173 bedingt in `NOCH_NICHT`.
 *   - der Gate-Flaechen-Block (B2, ganz unten): ALLE DREI Dateien; sie
 *     existieren seit Welle 4 (`_actions/*`) und Welle 7 (`t/[code]/route.ts`).
 *
 * Alles Uebrige steht weiter in der Eigenschaftsform — insbesondere die
 * CSS-Scans unter `§7.7.x` und der `artikelFilter.ts`-Scan (B1).
 */

const MODUL = join(process.cwd(), "src/app/m/lagerbuch");
const SELBST = join(MODUL, "_lib/bauform.test.ts");

/**
 * DIE SCHRIFTVARIABLEN, DIE VON AUSSERHALB DES MODULS KOMMEN — HERGELEITET,
 * NICHT BEHAUPTET.
 *
 * Hier stand `VOM_LAYOUT = /^--font-(display|body|mono)$/`, ein fest
 * verdrahtetes Muster mit der Begruendung, diese drei laegen auf `:root`. Das
 * war eine BEHAUPTUNG, und sie war falsch: das Layout registrierte nur Geist,
 * die drei Namen standen nirgends, und `helfer.module.css` rendete im Fallback
 * "Arial Narrow" — still, ueber Monate. Der Riegel war die Augenbinde.
 *
 * Der Mangel war nicht die Ausnahme, sondern dass niemand sie nachprueft. Die
 * Menge wird deshalb GELESEN — und seit dem 12.08.2026 aus ZWEI Quellen, weil
 * es zwei gibt:
 *
 *   - `src/app/layout.tsx` registriert ueber `next/font` die SCHRIFTNAMEN
 *     (`--font-geist-sans`, `--font-barlow`, `--font-barlow-condensed`, …).
 *     Genau diese liest `helfer.module.css` heute.
 *   - `src/app/globals.css` deklariert auf `:root` die ROLLEN DER SUITE
 *     (`--font-display`, `--font-body`, `--font-mono`), die auf die
 *     Schriftnamen aufloesen und vom Rest der Suite gelesen werden.
 *
 * Nur eine der beiden Quellen zu lesen waere wieder eine Augenbinde, nur mit
 * anderer Blickrichtung: `globals.css` allein kennt `--font-barlow` nicht und
 * machte jede Nutzung im Helfer-Weg faelschlich zur „fremden Variable"; das
 * Layout allein kennt die Rollen nicht. Die VEREINIGUNG ist die Menge der
 * Namen, die auszerhalb dieses Moduls tatsaechlich einen Wert bekommen.
 *
 * Wer eine Registrierung oder eine Deklaration entfernt, schrumpft diese Menge
 * — und die Pruefung unten wird rot, statt weiter zu schweigen.
 *
 * Die Regexe binden bewusst an die SYNTAXSTELLE (`variable:` bzw. `name:`) und
 * nicht an das blosze Vorkommen des Namens: beide Dateien tragen lange
 * Kommentarbloecke, in denen genau diese Namen im Fliesztext stehen.
 */
const GLOBALS = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const WURZEL_LAYOUT = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/[^\n]*/g, "");
const VOM_LAYOUT = new Set([
  ...[...WURZEL_LAYOUT.matchAll(/variable:\s*["'`](--font-[\w-]+)["'`]/g)].map((t) => t[1]!),
  ...[...GLOBALS.matchAll(/(--font-[\w-]+)\s*:/g)].map((t) => t[1]!),
]);

/** Jede .ts/.tsx-Datei unter dem Modulbaum, rekursiv — diese Datei ausgenommen. */
function quellDateien(wurzel: string = MODUL): string[] {
  if (!existsSync(wurzel)) return [];
  const treffer: string[] = [];
  for (const eintrag of readdirSync(wurzel)) {
    const pfad = join(wurzel, eintrag);
    if (statSync(pfad).isDirectory()) {
      // `migrations/` ist erzeugter SQL-/JSON-Bestand und enthaelt keinen TS-Code.
      if (eintrag === "migrations") continue;
      treffer.push(...quellDateien(pfad));
      continue;
    }
    if (!/\.tsx?$/.test(eintrag)) continue;
    if (pfad === SELBST) continue;
    /**
     * ⚠️ TESTDATEIEN SIND AUSGENOMMEN, und das ist keine Bequemlichkeit.
     *
     * `absender.test.ts` MUSS `kopf({ "x-forwarded-for": … })` schreiben — das
     * ist der Fall, der belegt, dass der Header in keiner Richtung gelesen wird.
     * `zugang.test.ts` MUSS „auf `isModuleAdmin` umstellen" als Mutation
     * benennen. Ein Scan, der Testdateien mitliest, macht damit genau die Tests
     * rot, die die Zusicherung tragen — und wird dann abgeschaltet statt
     * repariert.
     *
     * Der Verlust ist klein und benannt: eine Verletzung, die AUSSCHLIESSLICH in
     * einer Testdatei steht, bleibt unentdeckt. Testdateien werden nicht
     * ausgeliefert; die Bauform-Aussage gilt dem Produktionsbaum.
     *
     * `*.spec.ts(x)` zaehlt mit: heute traegt keine Datei im Modul diese Endung,
     * aber die `e2e/`-Konvention der Suite kennt sie, und ein Scan, der sie
     * uebersieht, macht genau die Datei rot, die eine Zusicherung TRAEGT.
     */
    if (/\.(?:test|spec)\.tsx?$/.test(eintrag)) continue;
    treffer.push(pfad);
  }
  return treffer;
}

/**
 * Kommentare werden VOR dem Vergleich geleert — inhaltlich, nicht zeilenweise:
 * die Zeilenzahl bleibt gleich, damit die `datei:zeile`-Meldung weiter stimmt.
 *
 * ⚠️ OHNE DAS IST JEDER DIESER SCANS AUF SEINER EIGENEN BEGRUENDUNG ROT.
 * `_lib/zugang.ts` schreibt in seinem Kopfkommentar „`session.user.isAdmin`
 * kommt in diesem Modul NIRGENDS vor" und „BEWUSST NICHT `isModuleAdmin`";
 * `_lib/absender.ts` schreibt „WARUM `x-forwarded-for` HIER GAR NICHT
 * VORKOMMT". Das sind genau die Saetze, die den Scan erklaeren — und sie
 * duerfen ihn nicht ausloesen.
 *
 * BEWUSST NUR ZWEI FORMEN: Blockkommentare und Zeilen, deren getrimmter Inhalt
 * mit `//` BEGINNT. Ein nachgestelltes `// …` am Ende einer Codezeile bleibt
 * stehen. Grund: ein naiver `//`-Stripper wuerde bei
 * `const u = "https://example.org"` den Rest der Zeile leeren und koennte damit
 * eine Verletzung VERSTECKEN. Ein Scan darf falsch-positiv sein und laut, nie
 * falsch-negativ und still.
 */
function ohneKommentare(quelle: string): string {
  let imBlock = false;
  return quelle
    .split("\n")
    .map((zeile) => {
      if (imBlock) {
        const zu = zeile.indexOf("*/");
        if (zu === -1) return "";
        imBlock = false;
        return " ".repeat(zu + 2) + zeile.slice(zu + 2);
      }
      const auf = zeile.indexOf("/*");
      if (auf !== -1 && !zeile.slice(0, auf).includes("*/")) {
        const zu = zeile.indexOf("*/", auf + 2);
        if (zu === -1) { imBlock = true; return zeile.slice(0, auf); }
        return zeile.slice(0, auf) + " ".repeat(zu + 2 - auf) + zeile.slice(zu + 2);
      }
      return zeile.trimStart().startsWith("//") ? "" : zeile;
    })
    .join("\n");
}

/**
 * Wie `ohneKommentare`, zusaetzlich werden Zeichenkettenliterale (Inhalt UND
 * Anfuehrungszeichen) geleert. Zeilenumbrueche innerhalb eines Template-Literals
 * bleiben erhalten, damit die Zeilenzahl stabil bleibt.
 *
 * Nur fuer den POSITIVEN Host-Riegel-Nachweis noetig: `toMatch` behauptet, dass
 * ein Muster VORKOMMT, und ein String wie `"requireLagerbuchHost("` als reiner
 * Text erfuellte diese Behauptung sonst, OHNE dass der Riegel je liefe — das
 * waere ein Scan, der still nichts faengt, die gefaehrliche Richtung. Die
 * uebrigen Scans hier sind alle NEGATIV (`toEqual([])`); dort macht ein Treffer
 * in einem Zeichenkettenliteral den Test hoechstens fälschlich ROT, nie still
 * gruen, und bleibt deshalb bewusst ungefiltert (siehe `trefferAuf`).
 */
function ohneKommentareUndZeichenketten(quelle: string): string {
  const bereinigt = ohneKommentare(quelle);
  let ergebnis = "";
  let i = 0;
  while (i < bereinigt.length) {
    const z = bereinigt[i]!;
    if (z === '"' || z === "'" || z === "`") {
      ergebnis += " ";
      i++;
      while (i < bereinigt.length && bereinigt[i] !== z) {
        if (bereinigt[i] === "\\") i++;
        else if (bereinigt[i] === "\n") ergebnis += "\n";
        i++;
      }
      if (i < bereinigt.length) { ergebnis += " "; i++; }
      continue;
    }
    ergebnis += z;
    i++;
  }
  return ergebnis;
}

function trefferAuf(muster: RegExp, dateien = quellDateien()): string[] {
  const funde: string[] = [];
  for (const pfad of dateien) {
    const zeilen = ohneKommentare(readFileSync(pfad, "utf8")).split("\n");
    zeilen.forEach((zeile, i) => {
      if (muster.test(zeile)) funde.push(`${relative(process.cwd(), pfad)}:${i + 1}: ${zeile.trim()}`);
    });
  }
  return funde;
}

describe("kein session.user.isAdmin im Modul", () => {
  it("findet keinen Treffer auf isAdmin", () => {
    /**
     * Ein 1:1-Port von `lagerbuch/src/lib/auth/cordon.ts:14-20` ist TYPKORREKT
     * (beide Felder sind `boolean`), laeuft durch `pnpm build` — und BEIDE
     * Dev-Logins der Suite setzen `isAdmin = true`. Die E2E blieben also gruen,
     * waehrend die gesamte Lagerbuch-Verwaltung fuer jeden Suite-Betreiber offen
     * stuende (Falle 13).
     *
     * `isAdmin` heisst in der Suite „ist BETREIBER" (`core/auth/config.ts`, Callback `session`),
     * nicht „darf lagerbuch verwalten". Betrieb und Einsicht sind zwei Rollen:
     * hinter /verwaltung liegen das Journal mit KLARNAMEN und der Etikettenbogen
     * mit den Token-Codes IM KLARTEXT — dem Secret selbst.
     */
    expect(trefferAuf(/\bisAdmin\b/), "session.user.isAdmin ist fuer dieses Modul verboten (Betreiber-Entscheidung 3)")
      .toEqual([]);
  });
});

describe("keine Suite-Admin-Abkuerzung im Modul", () => {
  it("findet keinen der vier core-Riegel", () => {
    /**
     * `isModuleAdmin`, `requireModuleAdmin`, `moduleAdminPageOrNotFound` und
     * `canAdminModule` sind fertig, gut und die FALSCHEN fuer dieses Modul
     * (§3.6.3): alle vier tragen die Suite-Admin-Abkuerzung
     * (`core/groups.ts:103-105` steigt fuer den Suite-Admin unbedingt mit `true`
     * aus). Ein Import sieht wie Wiederverwendung aus.
     *
     * `canAdminModule` ist dabei der teuerste: es ist die hausuebliche
     * SICHTBARKEITSfrage und zeigte dem Suite-Admin einen Verwaltungs-Eintrag,
     * dessen Ziel `requireLagerbuchAdmin` mit 404 beantwortet — genau der
     * Zustand, den `docs/design/README.md` ausschliesst („fuehrt KEIN Weg
     * dorthin, wo die aufrufende Person nicht hindarf?").
     */
    expect(trefferAuf(/\b(?:isModuleAdmin|requireModuleAdmin|moduleAdminPageOrNotFound|canAdminModule)\b/),
      "Navigation UND Riegel lesen istLagerbuchAdmin auf demselben Viewer (§3.6.3)")
      .toEqual([]);
  });
});

describe("kein x-forwarded-for im Modul", () => {
  it("findet keinen Treffer, in keiner Schreibweise", () => {
    /**
     * §3.5.2. Die Zeile wieder einzubauen sieht wie eine VERBESSERUNG aus („wir
     * lesen doch auch die Proxy-Kette") und ist der ganze Fehler: der
     * Suite-Container ist direkt erreichbar, und dann setzt der Anfragende den
     * Header vollstaendig selbst — erster wie letzter Eintrag ergeben einen
     * frischen Eimer je Versuch.
     */
    expect(trefferAuf(/x-forwarded-for/i), "Der Absenderschluessel liest ausschliesslich cf-connecting-ip (§3.5.2)")
      .toEqual([]);
  });
});

describe("Teil 4, T87 — die Weichen-Dateien existieren UND tragen ein PRAEDIKAT, keinen Riegel", () => {
  /**
   * §3.2.1, Regel „Riegel in Layouts und Actions, Praedikat in Weichen".
   *
   * Diese drei Dateien haben je DREI gueltige Faelle, und der dritte ist immer
   * „keine Sitzung" — bei /a und /g das Gate mit returnTo, auf dem Gate die
   * Anzeige des Gates selbst. EIN RIEGEL HIER SCHICKT JEDEN ANONYMEN SCAN EINES
   * REGALETIKETTS NACH /login (§11.5, Zustand 18) — genau der Ausfall, gegen den
   * `requiresAuth: false` gebaut ist.
   *
   * Der Fehler ist typkorrekt, lint-sauber und fuer `pnpm build` unsichtbar; ein
   * E2E faende ihn nur mit einem Abruf OHNE Cookie, und genau der fehlt heute.
   *
   * ⚠️ DIE VERSCHAERFUNG (E9), eingeloest von T87 (zwei der drei Dateien) und
   * seit T173 (Teil 6, Ruling A8) VOLLSTAENDIG: alle drei Dateien sind Pflicht.
   * Bis hierher galt „falls die Datei existiert" — ein Scan mit Existenzpflicht
   * in Welle 1 waere am ersten Tag rot gewesen und abgeschaltet statt repariert
   * worden. Was die Eigenschaftsform nicht halten konnte: eine Weiche, die
   * ihren Host-Riegel verliert, NACHDEM der Scan zuletzt bewusst gefahren
   * wurde, war in ihr nicht von einer noch nicht gebauten Datei zu
   * unterscheiden — verschwindet eine der drei Dateien, bleibt die
   * Eigenschaftsform gruen. Genau das ist der Zustand, in dem `/a/<id>` oder
   * `/g/<code>` ploetzlich ueber einen anderen Weg beantwortet wird.
   *
   * ⚠️ EINGELOEST: `g/[code]/page.tsx` (Barcode-Deep-Link, Teil 6/T164) stand
   * bis T173 bedingt in `NOCH_NICHT` und lief nur ueber ein
   * `it.runIf(existsSync(...))` — sie war GRUEN, solange die Datei fehlte. Ab
   * T173 ist sie PFLICHT, ohne `runIf`, wie die anderen beiden.
   */
  /**
   * ⚠️ JE WEICHE IHR PRAEDIKAT — seit DRK-305 sind es nicht mehr ueberall
   * dieselben zwei Namen.
   *
   * Die ZUSAGE ist unveraendert und steht unten im negativen Halb: eine Weiche
   * fragt, sie riegelt nicht. Der POSITIVE Halb muss den Namen nennen, unter dem
   * gefragt wird, sonst ist er von einer Importzeile erfuellt (siehe die
   * Begruendung am Testkoerper) — und dieser Name ist seit DRK-305 je Datei
   * verschieden:
   *
   *   * Gate und Barcode-Deep-Link fragen weiter `istLagerbuchAdmin`: sie
   *     brauchen eine Ja/Nein-Antwort, um umzuleiten.
   *   * Die Regaletikett-Weiche braucht einen ZUGANG, keine Antwort — sie
   *     RENDERT fuer ein angemeldetes Konto (DRK-305). Die Gruppenpruefung liegt
   *     deshalb in `kontoZugangOderNull` (`_lib/helferZugang.ts`), und ein
   *     `istLagerbuchAdmin` daneben waere eine zweite Wahrheit ueber dieselbe
   *     Frage.
   *
   * Wer hier eine Datei ergaenzt, traegt ihr Praedikat mit ein; ein
   * gemeinsames Muster fuer alle drei waere entweder zu schwach (Alternation:
   * jede Datei bestuende mit dem Namen der anderen) oder falsch.
   */
  const PFLICHT: { rel: string; praedikat: RegExp }[] = [
    // das Gate (§7.2.4, T81)
    { rel: "page.tsx", praedikat: /\bistLagerbuchAdmin\s*\(/ },
    // Regaletikett-Weiche (§7.4.3, T83; Praedikat seit DRK-305)
    { rel: "a/[artikelId]/page.tsx", praedikat: /\bkontoZugangOderNull\s*\(/ },
    // Barcode-Deep-Link (§8.1, T164; Pflicht seit T173)
    { rel: "g/[code]/page.tsx", praedikat: /\bistLagerbuchAdmin\s*\(/ },
    /*
     * NACHTRAG 16.09.2026 (DRK-312) — die Ortsetikett-Weiche. Sie ist die
     * VIERTE Flaeche mit demselben dritten Fall („keine Sitzung" → Gate mit
     * returnTo) und faellt damit unter dieselbe Zusage; ohne Eintrag hier
     * waere sie genau die Datei, die der Kopfkommentar meint: eine, die NACH
     * dem letzten Task-Test entsteht.
     *
     * ⚠️ IHR PRAEDIKAT IST `kontoZugangOderNull`, nicht `istLagerbuchAdmin` —
     * wie bei der Regaletikett-Weiche und aus demselben Grund: sie braucht
     * einen ZUGANG, keine Ja/Nein-Antwort. Sie leitet Kaertchen und Konto an
     * DIESELBE Stelle, es gibt also gar keine Rollenfrage zu beantworten.
     */
    { rel: "o/[ortId]/page.tsx", praedikat: /\bkontoZugangOderNull\s*\(/ },
  ];

  for (const { rel, praedikat } of PFLICHT) {
    const pfad = join(MODUL, rel);

    it(`${rel} existiert`, () => {
      expect(existsSync(pfad), `${rel} fehlt (§7.2.4, §7.4.3, §8.1 — Teil 4/Teil 6)`).toBe(true);
    });

    it(`${rel} ruft requireLagerbuchHost`, () => {
      // Der Host-Riegel ist die EINE Ausnahme von „kein Riegel in einer Weiche":
      // er steht in beiden, und zwar als ERSTE Anweisung (§2.6). Er hat nichts
      // mit der Rollenfrage zu tun — er verhindert eine zweite funktionierende
      // Herkunft des Moduls.
      //
      // Ohne Kommentare UND ohne Zeichenketten: ein `// hier stand mal
      // requireLagerbuchHost` oder ein Text-Literal `"requireLagerbuchHost("`
      // erfuellte die Zusage sonst, ohne dass der Riegel je liefe — das ist der
      // POSITIVE Nachweis, den ein blosser Kommentar-Stripper still bestehen
      // liesse.
      expect(ohneKommentareUndZeichenketten(readFileSync(pfad, "utf8")), `${rel} ohne Host-Riegel`)
        .toMatch(/\brequireLagerbuchHost\s*\(/);
    });

    it(`${rel} benutzt das PRAEDIKAT, nicht den Riegel`, () => {
      /**
       * `requireLagerbuchAdmin()` wuerfe jede Person OHNE Sitzung nach /login —
       * also genau die Helferin, fuer die beide Seiten gebaut sind (§3.2.1).
       *
       * ⚠️ DER POSITIVE HALB HAENGT AM `(`, NICHT AM NAMEN. Die Dateien
       * IMPORTIEREN ihr Praedikat namentlich; ein Muster ohne Klammer
       * waere schon von der Importzeile erfuellt, und die Mutation „Aufruf
       * entfernen, Import stehen lassen" bliebe gruen. Gemessen: mit
       * `/istLagerbuchAdmin/` gruen, mit `/istLagerbuchAdmin\s*\(/` rot.
       *
       * ⚠️ WELCHES Praedikat je Datei gilt, steht an der `PFLICHT`-Liste oben
       * — seit DRK-305 ist es nicht mehr ueberall dasselbe.
       *
       * ⚠️ GELESEN WIRD OHNE KOMMENTARE (Befund 45): beide Dateien tragen
       * `requireLagerbuchAdmin()` woertlich in ihrem Begruendungskommentar, weil
       * §3.2.1 genau das konserviert haben will. Ueber den Rohtext waere dieser
       * Test deterministisch ROT, und die naheliegende „Reparatur" waere das
       * Loeschen genau dieser Begruendung.
       *
       * ⚠️ `isModuleAdmin` UND `moduleAdminPageOrNotFound` STEHEN HIER BEWUSST
       * NICHT (Regel 4, Abweichung vom abgedruckten Testkoerper): der Block
       * „keine Suite-Admin-Abkuerzung im Modul" weiter oben haelt beide bereits
       * MODULWEIT und damit strikt staerker — eine Kopie hier koennte nie
       * ausloesen, ohne dass dort schon rot waere, und laese sich trotzdem als
       * eigene Absicherung. `requireHelferSitzung` steht dagegen zu Recht in der
       * Liste: es ist im Modul erlaubt (`helfer/layout.tsx`) und nur in einer
       * WEICHE falsch.
       */
      expect(ohneKommentareUndZeichenketten(readFileSync(pfad, "utf8")),
             `${rel} fragt das Praedikat nicht — ein blosser Import genuegt nicht`)
        .toMatch(praedikat);
      expect(trefferAuf(/\b(?:requireLagerbuchAdmin|requireHelferSitzung)\b/, [pfad]),
        "Weichen tragen ein Praedikat (viewerOderNull + istLagerbuchAdmin, "
        + "helferZugangOderNull, kontoZugangOderNull) — nie einen werfenden Riegel (§3.2.1)")
        .toEqual([]);
    });
  }
});

describe("die Rueckkante konto.ts → zugang.ts traegt AUSSCHLIESSLICH Typen", () => {
  it("findet in konto.ts keinen WERT-Import aus zugang.ts", () => {
    /**
     * DIE INVARIANTE LAUTET GENAU EINEN SATZ: `konto.ts` importiert aus
     * `zugang.ts` ausschliesslich Typen (`import type { Viewer }`, Festlegung
     * G4). Mehr ist nicht einzuhalten, und weniger genuegt nicht.
     *
     * WAS EIN VERSTOSS KOSTET. `zugang.ts` importiert `merkeNutzer` als WERT von
     * `konto.ts`. Kaeme aus der Gegenrichtung ein Wert-Import hinzu, entstuende
     * ein echter Modulzyklus: TypeScript erlaubt ihn, ESM loest ihn zur Laufzeit
     * mit `undefined` auf, und der Fehler ist ein `merkeNutzer is not a
     * function` auf GENAU EINEM Codepfad — dem ersten Verwaltungsaufruf. Kein
     * Typcheck, kein Lint und kein `pnpm build` sieht das.
     *
     * ⚠️ NICHT DIE BEGRUENDUNG ABSCHREIBEN, DIE BISHER IM UMLAUF WAR. Es hiess,
     * die Zyklus-Immunitaet haenge daran, dass `merkeNutzer` und
     * `istLagerbuchAdmin` `function`-DEKLARATIONEN bleiben. Das stimmt nicht:
     * `konto.ts:1-3` hat heute KEINEN einzigen Laufzeit-Import aus `zugang.ts`
     * (`DB` und `Viewer` sind beide `import type`), es gibt also GAR KEINEN
     * Zyklus; `konto.ts` ist vollstaendig ausgewertet, bevor `zugang.ts` je
     * `merkeNutzer` ruft, und ob das Symbol eine Deklaration oder ein `const`
     * ist, ist belanglos. Die Hoisting-Frage wuerde erst relevant, WENN die
     * Rueckkante ein Wert-Import waere — also genau in dem Zustand, den dieser
     * Scan verhindert. Wer die falsche Begruendung erbt und sie widerlegt,
     * entfernt danach den Scan.
     *
     * ⚠️ FALSCH-POSITIV auf die legitime Inline-Form
     * `import { type Viewer } from "./zugang"`: das Muster sieht nur, dass nach
     * `import` eine geschweifte Klammer kommt. Das ist die LAUTE Richtung und
     * damit hinnehmbar — wer darueber stolpert, schreibt `import type { … }`.
     */
    expect(
      trefferAuf(/^import\s+\{[^}]*\bViewer\b/, [join(MODUL, "_lib/konto.ts")].filter((p) => existsSync(p))),
      "konto.ts importiert aus zugang.ts ausschliesslich Typen (Festlegung G4) — sonst ein echter Modulzyklus",
    ).toEqual([]);
  });
});

describe('kein "use client" unter _lib/ und _db/', () => {
  it("findet keine Direktive", () => {
    /**
     * Falle 6, `CLAUDE.md`. Ein WERT aus einem "use client"-Modul kommt in
     * einer Server Component NICHT an — sie bekommt eine Client-Referenz statt
     * des Wertes, HTTP 500 fuer die ganze Seite. TypeScript ist zufrieden,
     * `pnpm build` findet nichts, und VITEST KANN ES STRUKTURELL NICHT FINDEN:
     * dort ist "use client" ein wirkungsloser String.
     *
     * Nur dieser Scan sieht es. Er ergaenzt den aus T4 (Teil 1) um die Dateien,
     * die seither dazugekommen sind.
     */
    const unterLibUndDb = quellDateien().filter((p) => /\/_(?:lib|db)\//.test(p));
    expect(trefferAuf(/^\s*["']use client["']/, unterLibUndDb),
      'Werte fuer Server Components gehoeren in ein Modul OHNE "use client" (Falle 6)')
      .toEqual([]);
  });
});

// ————————————————————————————————————————————————————————————————————————
// TEIL 4, T64 — das Stylesheet des Helfer-Wegs und seine Riegel.
//
// ⚠️ ZWEI KLASSEN VON ZUSICHERUNGEN LIEGEN HIER UNTEREINANDER, und sie sind
// bewusst NICHT gleich gebaut:
//
//   1. Der Block „T64 — das Stylesheet …" steht NICHT in Eigenschaftsform.
//      `_ui/helfer.module.css` entsteht in DIESEM Task; er ist der Rotlauf von
//      T64 selbst.
//   2. Alles darunter steht in EIGENSCHAFTSFORM („falls die Datei existiert").
//      Ihre Subjekte entstehen erst in den Wellen 3 bis 7. Ein Scan, der am
//      ersten Tag rot ist, wird abgeschaltet statt repariert — genau der
//      Fehler, gegen den Teil 2 diese Datei ueberhaupt so gebaut hat.
//
// ⚠️ JEDER Quelltext-Scan hier liest `ohneKommentare(...)`, nie den Rohtext —
// auch die CSS-Scans, denn `ohneKommentare` leert `/* … */` genauso. Ohne das
// traefe der `outline: none`-Scan die Zeile, die ihn BEGRUENDET, und die
// naheliegende „Reparatur" waere das Loeschen genau dieser Begruendung.
// ————————————————————————————————————————————————————————————————————————

const HELFER_CSS = join(MODUL, "_ui/helfer.module.css");

/**
 * Jede `.css` unter dem Modulbaum, rekursiv.
 *
 * ⚠️ EIN EIGENER SAMMLER, und das ist kein Versehen: `quellDateien()` liefert
 * ausschliesslich `.ts`/`.tsx` und gaebe hier IMMER `[]` zurueck — ein
 * leer-gruener Scan, der aussieht, als pruefte er etwas. Er laeuft ueber ALLE
 * `.css` unter `m/lagerbuch/**`, nicht nur `_ui/*.module.css`, sonst fiele
 * `(druck)/druck.css` (§6.10.2) heraus.
 */
function cssDateien(wurzel: string = MODUL): string[] {
  if (!existsSync(wurzel)) return [];
  const treffer: string[] = [];
  for (const eintrag of readdirSync(wurzel)) {
    const pfad = join(wurzel, eintrag);
    if (statSync(pfad).isDirectory()) {
      if (eintrag === "migrations") continue;
      treffer.push(...cssDateien(pfad));
      continue;
    }
    if (eintrag.endsWith(".css")) treffer.push(pfad);
  }
  return treffer;
}

/** Der Koerper der ERSTEN Regel, deren Selektor `muster` trifft — `{` bis `}`. */
function regelKoerper(css: string, muster: RegExp): string {
  const t = muster.exec(css);
  if (!t) return "";
  const auf = css.indexOf("{", t.index);
  const zu = css.indexOf("}", auf);
  return auf === -1 || zu === -1 ? "" : css.slice(auf + 1, zu);
}

/** Kommentare weg, At-Regel-Klammern aufloesen — dann Selektor/Koerper je Regel. */
function cssRegeln(quelle: string): { selektor: string; koerper: string }[] {
  const css = ohneKommentare(quelle).replace(/@[a-z-]+[^{;]*\{/gi, "");
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((t) => ({
    selektor: t[1]!.trim(),
    koerper: t[2]!,
  }));
}

describe("Teil 4, T64 — das Stylesheet des Helfer-Wegs existiert und traegt seinen Variablensatz", () => {
  /**
   * DIESE Zusicherungen sind NICHT in Eigenschaftsform: sie sind der Rotlauf
   * von T64 selbst. `helfer.module.css` entsteht in DIESEM Task, nicht spaeter.
   *
   * Die fuenfzehn Neutralen stehen hier und nicht nur die acht Ampelwerte (E8),
   * weil `_ui/BarcodeScanner.tsx` AUCH unter `.modul` rendert (Teil 5, T138):
   * beide Traeger muessen denselben Satz fuehren, sonst ist der Scanner auf
   * einem der beiden Aeste still ungestylt — eine nicht aufloesbare
   * CSS-Variable ist gueltiges CSS und faellt auf `transparent` zurueck.
   */
  const NEUTRALE = [
    "--lb-rot", "--lb-rot-dk", "--lb-rot-bg", "--lb-tinte", "--lb-stahl", "--lb-linie",
    "--lb-papier", "--lb-karte", "--lb-gelb", "--lb-gelb-bg", "--lb-ok", "--lb-ok-bg",
    "--lb-display", "--lb-body", "--lb-mono",
  ];
  /** §6.6.2 — die fachsemantische Palette. `grau` steht AUSSERHALB der Rangfolge. */
  const AMPEL = [
    "--lb-ampel-ok-text", "--lb-ampel-ok-flaeche",
    "--lb-ampel-gelb-text", "--lb-ampel-gelb-flaeche",
    "--lb-ampel-rot-text", "--lb-ampel-rot-flaeche",
    "--lb-ampel-grau-text", "--lb-ampel-grau-flaeche",
  ];
  /** Die Fassung ohne Kommentare — sonst sind mehrere dieser Scans auf ihrer
   *  eigenen Begruendung rot (siehe Kopf dieses Abschnitts). */
  const lies = () => ohneKommentare(readFileSync(HELFER_CSS, "utf8"));

  it("die Datei existiert", () => {
    expect(existsSync(HELFER_CSS)).toBe(true);
  });

  it("kein Knopf traegt Rot als Flaeche (Falle 3, IDA-395)", () => {
    const css = lies();
    expect(css).not.toMatch(/\.knopfRot\b/);
    for (const klasse of ["knopf", "knopfTinte", "knopfGeist", "abschlussGo"]) {
      const koerper = regelKoerper(css, new RegExp(`(?:^|\\})\\s*\\.${klasse}\\s*\\{`, "m"));
      expect(koerper, `.${klasse} fehlt`).not.toBe("");
      expect(koerper, `.${klasse} ist rot`).not.toMatch(/background[^;]*--lb-rot/);
    }
  });

  it("`.rahmen` traegt alle fuenfzehn Neutralen UND die acht Ampelwerte", () => {
    // Nicht „irgendwo in der Hell-Haelfte", sondern IM KOERPER von `.rahmen`:
    // eine Variable, die nach `:root` wandert, waere sonst gruen — und genau
    // dann faende `_ui/BarcodeScanner.tsx` sie unter `.modul` nicht.
    const koerper = regelKoerper(lies(), /(?:^|\})\s*\.rahmen\s*\{/m);
    expect(koerper, "`.rahmen`-Regel fehlt").not.toBe("");
    for (const name of [...NEUTRALE, ...AMPEL]) {
      expect(koerper, `${name} fehlt unter .rahmen`).toMatch(new RegExp(`${name}\\s*:`));
    }
  });

  it("der Dunkelzweig setzt DIESELBEN zwanzig Farbnamen neu", () => {
    // Eine Farbe, die im Dunkelzweig fehlt, bleibt auf ihrem Hellwert stehen —
    // still, und nur auf dunklen Geraeten sichtbar. Die drei Schriftstapel
    // gehoeren NICHT dazu: sie sind moduskonstant.
    const koerper = regelKoerper(lies(), /:root\[data-theme="dark"\]\s+\.rahmen\s*\{/);
    expect(koerper, "Dunkelzweig fehlt").not.toBe("");
    for (const name of [...NEUTRALE.filter((n) => !/display|body|mono/.test(n)), ...AMPEL]) {
      expect(koerper, `${name} fehlt im Dunkelzweig`).toMatch(new RegExp(`${name}\\s*:`));
    }
  });

  it("schaltet ueber `data-theme`, nicht ueber `prefers-color-scheme`", () => {
    // `prefers-color-scheme` braeche den Fall „System dunkel, Umschalter hell"
    // — die Suite fuehrt den Modus im Cookie `iuk-theme-pref` und stempelt ihn
    // serverseitig auf <html data-theme> (src/app/layout.tsx).
    const css = lies();
    expect(css).toMatch(/:root\[data-theme="dark"\]\s+\.rahmen/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it("greift ausschliesslich auf `--lb-*` zurueck (und auf die drei `--font-*`)", () => {
    // Der Traeger-Vertrag in seiner scharfen Form: `_ui/BarcodeScanner.tsx`
    // rendert AUCH unter `.modul` aus `verwaltung.module.css`. Jede Variable,
    // die nur EINER der beiden Traeger kennt, ist auf dem anderen Ast still
    // `transparent`. Die `--font-*` sind die Ausnahme — sie kommen von
    // auszerhalb des Moduls und haengen an `<html>`, also ueber beiden
    // Traegern. SEIT DEM 12.08.2026: vorher kamen sie von NIRGENDS, die drei
    // next/font-Aufrufe fehlten seit der Portierung (siehe den Scan „die
    // Schriftstapel des Helfer-Wegs kommen wirklich von auszerhalb" unten).
    //
    // ⚠️ HIER STAND EINE AUSNAHMELISTE, UND SIE WAR DIE AUGENBINDE.
    //
    // `VOM_LAYOUT = /^--font-(display|body|mono)$/` nahm genau die drei Namen
    // aus BEIDEN Pruefungen heraus, mit der Begruendung, sie kaemen vom
    // Wurzel-Layout. Das stimmte nicht: das Layout registrierte nur Geist, die
    // drei Namen waren NIRGENDS deklariert, und der Helfer-Weg rendete im
    // Fallback "Arial Narrow". Der Test war an dieser Stelle nicht der Riegel,
    // sondern der Grund, warum es niemand sah.
    //
    // Die Ausnahme BLEIBT — `deklariert` unten wird ausschliesslich aus den
    // `.rahmen`/Dunkelzweig-Koerpern DIESER Datei gebaut und kann eine
    // `--font-*`-Registrierung aus `app/layout.tsx` oder eine Deklaration aus
    // `app/globals.css` strukturell nie enthalten, ganz gleich, ob sie dort
    // korrekt steht oder nicht. Ersatzlos streichen ist deshalb unerfuellbar.
    // Der Mangel war nicht die Ausnahme, sondern dass sie eine BEHAUPTUNG war,
    // die niemand nachpruefte (fest verdrahtet, glaubt sich selbst). Heute
    // wird `VOM_LAYOUT` aus BEIDEN Quellen GELESEN (oben bei den
    // Modulkonstanten) — sie weiss es, statt es zu behaupten. Wer eine
    // Registrierung oder Deklaration entfernt, schrumpft die Menge, und dieser
    // Test wird rot statt weiter zu schweigen
    // (`core/theme/schriftstapel.test.ts` haelt die Gegenseite der SUITE fest:
    // dass `layout.tsx` die Familie liefert, aus der `--font-display` seinen
    // Wert zieht).
    //
    // ⚠️ DAS PRAEFIX ALLEIN TRUEG NICHT. `color: var(--lb-tinte2)` faengt mit
    // `--lb-` an und ist trotzdem NIRGENDS deklariert — genau der Ausfall, den
    // der Absatz darueber beschreibt („faellt auf `transparent` zurueck").
    // Deshalb zusaetzlich die MENGENPRUEFUNG gegen die tatsaechlich
    // deklarierten Namen aus beiden Traeger-Koerpern.
    const css = lies();
    const hell = regelKoerper(css, /(?:^|\})\s*\.rahmen\s*\{/m);
    const dunkel = regelKoerper(css, /:root\[data-theme="dark"\]\s+\.rahmen\s*\{/);
    expect(hell, "`.rahmen`-Regel fehlt").not.toBe("");
    expect(dunkel, "Dunkelzweig fehlt").not.toBe("");
    const deklariert = new Set(
      [...`${hell}\n${dunkel}`.matchAll(/(--[\w-]+)\s*:/g)].map((t) => t[1]!),
    );

    // Vakuum-Riegel fuer die hergeleitete Ausnahmemenge: eine LEERE
    // `VOM_LAYOUT` waere die stille ersatzlose Streichung durch die Hintertuer
    // — der Test liefe dann zwar ins Leere statt falsch gruen zu sein, aber
    // die Ursache bliebe unklar. Die Menge ist die VEREINIGUNG aus den
    // `next/font`-Registrierungen in `app/layout.tsx` und den `--font-*`-
    // Deklarationen in `app/globals.css`; heute sind das acht Namen.
    //
    // ⚠️ DIE SCHRANKE BLEIBT BEWUSST BEI DREI und wandert NICHT auf den
    // Ist-Stand mit — aus demselben Grund, aus dem die `genutzt`-Schranke
    // weiter unten auf 10 statt auf 20 steht: beide Quellen duerfen wachsen und
    // schrumpfen. Eine Untergrenze auf dem Ist-Stand waere eine
    // Stolperdrahtleine fuer den naechsten Umsetzer, kein Riegel. Drei faengt,
    // worum es geht: dass die Herleitung ueberhaupt etwas findet.
    expect(
      VOM_LAYOUT.size,
      "weder layout.tsx noch globals.css liefern --font-*-Namen — der Scan liefe ins Leere",
    ).toBeGreaterThanOrEqual(3);

    const genutzt = new Set(
      [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((t) => t[1]!),
    );
    // Der Vakuum-Riegel, den dieser Scan als einziger mengenbasierter Scan der
    // Datei nicht hatte: `toEqual([])` ist auf der LEEREN Menge gruen. Wer beim
    // „Aufraeumen" alle `var(--lb-…)` durch Literalfarben ersetzt, bekaeme eine
    // bestandene Pruefung gemeldet — und der Zweck des Blocks (derselbe Satz
    // unter `.rahmen` UND unter `.modul`, Teil 5 T138) waere still weg.
    //
    // ⚠️ BEWUSST 10 UND NICHT DER IST-STAND 20: `helfer.module.css` gehoert T64
    // und darf wachsen und schrumpfen. Eine Untergrenze auf dem Ist-Stand waere
    // eine Stolperdrahtleine fuer den naechsten Umsetzer, kein Riegel.
    expect(genutzt.size, "keine einzige `var(--…)`-Nutzung — der Scan waere leer-gruen")
      .toBeGreaterThanOrEqual(10);

    const fremde = [...genutzt]
      .filter((n) => !n.startsWith("--lb-") && !VOM_LAYOUT.has(n));
    expect([...new Set(fremde)], "nur --lb-* und die --font-* aus layout.tsx/globals.css sind erlaubt")
      .toEqual([]);

    const unaufloesbar = [...genutzt]
      .filter((n) => !deklariert.has(n) && !VOM_LAYOUT.has(n));
    expect(unaufloesbar,
      "benutzt, aber weder unter `.rahmen`/Dunkelzweig deklariert noch eine `--font-*` aus layout.tsx/globals.css")
      .toEqual([]);
  });

  it("`.rahmen` kappt weiter auf 560px, aber ueber `--lb-bahn` statt ueber eine Zahl", () => {
    /**
     * ⚠️ DIESER TEST HAT SEINE AUSSAGE GESCHAERFT (12.08.2026,
     * Betreiberentscheidung 14). Vorher: `expect(css).toMatch(/max-width:\s*560px/)`
     * gegen den ROHTEXT der Datei. Diese Form war schon dann gruen, wenn die
     * Zeichenfolge IRGENDWO stand, egal an welchem Selektor — sie haette eine
     * Verschiebung der Kappung an einen anderen Traeger nicht bemerkt. Ein Test,
     * der nach einem Umbau gruen bleibt und dabei etwas anderes bezeugt als sein
     * Name sagt, ist schlimmer als keiner.
     *
     * ⚠️ UND `.rahmen` BEHAELT SEINE KAPPUNG — das ist die Korrektur nach dem
     * ersten Review. Der erste Entwurf machte `.rahmen` sofort vollbreit und
     * kappte stattdessen die drei Baender per `padding-inline`, ohne Media
     * Query. Dieser Ausdruck ist BREITENSTETIG: sein Umschlagpunkt liegt bei
     * `--lb-bahn`, also bei 560px, nicht bei 768px. Zwischen 561 und 767px lief
     * der Kartenhintergrund dadurch randlos statt auf 560px, und die
     * Inhaltsbreite sprang von 532 auf 560px — ein klarer Verstoss gegen „unter
     * 768px aendert sich kein Pixel". Aufgehoben wird die Kappung jetzt
     * ausschliesslich im Desktop-Zweig (Task 2).
     */
    const koerper = regelKoerper(lies(), /(?:^|\})\s*\.rahmen\s*\{/m);
    expect(koerper, "`.rahmen`-Regel fehlt").not.toBe("");
    expect(koerper, "die App-Huelle bleibt: innerer Scrollbereich statt Dokumentfluss")
      .toMatch(/height:\s*100dvh/);
    expect(koerper, "`--lb-bahn` ist die EINE Quelle der Bahnbreite")
      .toMatch(/--lb-bahn:\s*560px/);
    expect(koerper, "die Kappung leitet sich ab, statt die Zahl zu wiederholen")
      .toMatch(/max-width:\s*var\(--lb-bahn\)/);
  });

  it("erhoeht die Suite-Untergrenze im Verfallsfeld auf 18px und senkt sie NIE", () => {
    // §7.7.2 Punkt 2: die Einzeiligkeit wird aufgegeben, nicht die
    // Schriftgroesze. `.verfallZeile input` (0,1,1) ueberstimmt
    // `input {font-size:16px}` (0,0,1) regulaer — nach OBEN.
    const css = lies();
    expect(css).toMatch(/\.verfallZeile\s+input\s*\{[^}]*font-size:\s*18px/);
    expect(css).toMatch(/\.verfallZeile\s+input\s*\{[^}]*min-height:\s*56px/);
  });

  it("gibt jeder Stepper-Flaeche 56px — das Suite-Tap-Mass", () => {
    // core/theme/tokens.ts:33 setzt TAP = 56 mit der Begruendung „Bedienung mit
    // Handschuhen … eine Einsatzanforderung, keine Stilfrage". lagerbuch liegt
    // heute bei 42x42 (lagerbuch/src/app/globals.css:73) bzw. 30x30 in der sm-Variante (:75).
    const css = lies();
    expect(css).toMatch(/\.stepTaste\s*\{[^}]*width:\s*56px/);
    expect(css).toMatch(/\.stepTaste\s*\{[^}]*height:\s*56px/);
    expect(css).not.toMatch(/\.stepper\.sm|\.stepperSm/);
  });

  it("setzt `tabular-nums` an den drei Ziffernstellen", () => {
    // Im ganzen lagerbuch-Repo kommt die Eigenschaft NULL Mal vor; die
    // Ausrichtung haengt heute allein an IBM Plex Mono. Auf dem Helfer-Weg
    // werden Ziffern VERGLICHEN — Soll gegen Ist, Bestand, Druck in bar.
    const css = lies();
    for (const klasse of ["stepWert", "bestandsZahl", "mengenChip"]) {
      expect(css, `${klasse} ohne tabular-nums`).toMatch(
        new RegExp(`\\.${klasse}\\s*\\{[^}]*font-variant-numeric:\\s*tabular-nums`),
      );
    }
  });

  it("behaelt den `prefers-reduced-motion`-Zweig des Scanstrichs", () => {
    // Die einzige Animation des Wegs, und sie hat den Zweig heute schon
    // (lagerbuch/src/app/globals.css:158-160). Ihn beim Portieren zu verlieren ist eine
    // Verschlechterung, die niemand meldet.
    //
    // ⚠️ Das ist die EINE Media Query dieser Datei und die ausdrueckliche
    // Ausnahme zu „NULL Media Queries" (§2 Punkt 16): der Constraint zielt auf
    // BREITEN-Abfragen, und `prefers-reduced-motion` ist keine. Wer §2
    // woertlich nimmt und die Zeile streicht, verliert einen Zweig, den der
    // Alt-Bestand heute schon hat.
    expect(lies()).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  it("setzt Fokus mit `outline-offset` und nirgends `outline: none` ohne Ersatz", () => {
    const css = lies();
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline-offset/);
    expect(css).not.toMatch(/outline:\s*none/);
  });

  it("traegt den Button-Reset aus der Alt-Anwendung, gescopet auf :where(.rahmen)", () => {
    /**
     * Nachbesserung 12.08.2026: `<button>` hatte im Helfer-Zweig keinen Reset —
     * ein Stueck Alt-Bestand (lagerbuch/src/app/globals.css:39), das beim
     * Portieren verlorenging. `.stepTaste` trug dadurch den UA-Default des
     * Browsers: grauer Hintergrund, ein 2px `outset`-Rahmen.
     *
     * ⚠️ `:where(.rahmen)`, NICHT `.rahmen`: der nackte Klassen-Selektor
     * `.rahmen button` haette Spezifitaet (0,1,1) — eine Klasse plus ein
     * Elementselektor — und schluege damit `.beenden`/`.knopfRot`/
     * `.knopfTinte`/`.knopfGeist`/`.abschlussGo` (alle 0,1,0), unabhaengig von
     * ihrer Position im Stylesheet: der rote Primaerknopf waere transparent
     * geworden. `:where(.rahmen)` nimmt der Klasse ihren Spezifitaetsbeitrag,
     * uebrig bleibt nur `button` (0,0,1) — jede Button-Klasse gewinnt damit
     * wie zuvor. Mutationsprobe: `:where(.rahmen)` durch `.rahmen` ersetzt,
     * dieser Test bleibt gruen (er prueft nur, DASS der Reset da ist, nicht
     * WELCHE Spezifitaet er hat) — deshalb die explizite `:where(`-Zusicherung
     * unten, die genau diese Mutation faengt.
     */
    const css = lies();
    expect(css, "Selektor muss :where(.rahmen) button lauten, nicht .rahmen button")
      .toMatch(/:where\(\.rahmen\)\s+button\s*\{/);
    const koerper = regelKoerper(css, /:where\(\.rahmen\)\s+button\s*\{/);
    expect(koerper, "Button-Reset-Regel fehlt").not.toBe("");
    expect(koerper).toMatch(/font:\s*inherit/);
    expect(koerper).toMatch(/cursor:\s*pointer/);
    expect(koerper).toMatch(/background:\s*none/);
    expect(koerper).toMatch(/border:\s*none/);
    expect(koerper).toMatch(/color:\s*inherit/);
  });

  it("die Zaehlliste ist im Desktop-Zweig ein Raster", () => {
    // Der teuerste Bildschirm des Zweigs: bei 1440px waren drei Positionen
    // gleichzeitig lesbar, die Sticky-Leiste verdeckte eine vierte. Der Wert
    // des ganzen Umbaus haengt an dieser einen Regel.
    //
    // ⚠️ ABWEICHUNG VOM BRIEFTEXT: dort lief die Zusicherung ausschliesslich
    // gegen den Media-Block-Ausschnitt und war damit unerfuellbar —
    // `display: grid` gehoert per Vorgabe in die BASIS (sonst gilt die Klasse
    // dem Scan `rahmen.test.tsx:60-68` als nicht deklariert), der Media-Block
    // traegt NUR die Spaltenzahl. Geprueft werden deshalb beide Haelften.
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const auf = css.search(/@media[^{]*min-width/);
    expect(auf, "kein min-width-Zweig gefunden").toBeGreaterThan(-1);
    expect(css.slice(0, auf), "`.fachraster` ist in der Basis kein Grid").toMatch(
      /\.fachraster\s*\{[^}]*display:\s*grid/,
    );
    expect(css.slice(auf), "der Desktop-Zweig setzt die Spaltenzahl nicht").toMatch(
      /\.fachraster\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit/,
    );
    /**
     * ⚠️ NACHTRAG AUS DEM REVIEW VON TASK 3: `align-items: start` und
     * `gap: 0 18px` standen in der Basisregel, aber ungeschuetzt. Genau diese
     * zwei Eigenschaften sind es, an denen die Zaehlliste optisch kaputtgeht,
     * wenn sie jemand entfernt — ohne `align-items: start` zieht Grid jede
     * Fachkarte auf die Hoehe der hoechsten in derselben Rasterzeile
     * (`align-items` in der `.fachraster`-Basisregel), und eine fehlende
     * `gap` liesse die Spalten aneinanderkleben.
     */
    expect(css.slice(0, auf), "`.fachraster` ohne `align-items: start`").toMatch(
      /\.fachraster\s*\{[^}]*align-items:\s*start/,
    );
    expect(css.slice(0, auf), "`.fachraster` ohne `gap: 0 18px`").toMatch(
      /\.fachraster\s*\{[^}]*gap:\s*0\s+18px/,
    );
  });

  it("das Listenraster repariert seine Trenner — sonst franst die obere Reihe aus", () => {
    /**
     * ⚠️ DAS IST DER EIGENTLICHE INHALT DIESES TASKS, nicht das Grid.
     * Die Basisregel `.zeile:first-child { border-top: none }` ist im Grid EINMAL wahr,
     * nicht je Spalte: die rechte Zelle der obersten Reihe traegt dann eine
     * Linie, die linke nicht. Der Fehler ist rein optisch, faellt in keinem
     * Test auf und sieht nach Schlamperei aus, nicht nach einem Bug.
     *
     * `:nth-child(-n + 2)` nimmt beide Zellen der ersten Reihe aus,
     * `:nth-child(2n)` gibt jeder rechten Zelle ihre senkrechte Kante.
     *
     * ⚠️ ABWEICHUNG VOM BRIEFTEXT: dort lief auch die `display: grid`-Zusicherung
     * gegen den Media-Block-Ausschnitt und war damit unerfuellbar — dieselbe
     * Korrektur wie beim `.fachraster`-Test oben: `display: grid` gehoert per
     * Vorgabe in die BASIS (sonst gilt die Klasse dem Scan
     * `rahmen.test.tsx:60-68` als nicht deklariert), der Media-Block traegt nur
     * die feste Spaltenzahl und die Trenner. Geprueft werden deshalb beide
     * Haelften getrennt.
     *
     * ⚠️ FIX-RUNDE 1: die zentrale Invariante fehlte. Ohne eine Zusicherung auf
     * `grid-template-columns: 1fr 1fr` im Media-Zweig blieben alle Assertions
     * gruen, auch wenn genau diese eine Zeile fehlt — die Liste faellt dann
     * still auf eine Spalte zurueck, waehrend `nth-child(2n)` weiter jede
     * gerade Zeile mit einer sinnlosen `border-inline-start` versieht. Die
     * Gegenprobe (Zeile entfernt, Testlauf) bestaetigt das.
     */
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const auf = css.search(/@media[^{]*min-width/);
    const zweig = css.slice(auf);
    expect(css.slice(0, auf), "kein Grid auf `.karteRaster` in der Basis").toMatch(
      /\.karteRaster\s*\{[^}]*display:\s*grid/,
    );
    expect(zweig, "der Desktop-Zweig setzt keine zwei Spalten").toMatch(
      /\.karteRaster\s*\{[^}]*grid-template-columns:\s*1fr\s+1fr/,
    );
    expect(zweig, "die erste Reihe wird nicht von der Trennlinie ausgenommen").toMatch(
      /\.karteRaster\s+\.zeile:nth-child\(-n\s*\+\s*2\)/,
    );
    expect(zweig, "die rechte Spalte bekommt keine senkrechte Kante").toMatch(
      /\.karteRaster\s+\.zeile:nth-child\(2n\)/,
    );
  });

  it("Detailansichten bekommen eine Lesebahn, nicht die volle Bahn", () => {
    // 1200px sind fuer eine Liste richtig und fuer eine Detailseite falsch: ein
    // 24px-Titel ueber 1200px hat 90 % Weissraum neben sich. `.lesebahn` ist
    // die schmalere Bahn fuer Ansichten mit wenig, aber wichtigem Inhalt.
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const zweig = css.slice(css.search(/@media[^{]*min-width/));
    expect(zweig, "`.lesebahn` kappt im Desktop-Zweig nicht").toMatch(
      /\.lesebahn\s*\{[^}]*max-width:\s*720px/,
    );
  });

  it("`.leer` (LeerZustand) bekommt im Desktop-Zweig dieselbe 720px-Kappung wie `.lesebahn`", () => {
    // Der Leerzustand ist die noch kargere Detailansicht: ein Titel, ein
    // Absatz, ein Rueckweg-Link — weniger Inhalt als die Entnahme, die als
    // Begruendung fuer `.lesebahn` diente. Ohne eigene Kappung spannt sich
    // `.leer` weiter ueber die volle 1200px-Bahn.
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const zweig = css.slice(css.search(/@media[^{]*min-width/));
    expect(zweig, "`.leer` kappt im Desktop-Zweig nicht").toMatch(
      /\.leer\s*\{[^}]*max-width:\s*720px/,
    );
  });

  it("`.abschluss` (Sticky-Abschlussleiste) zentriert im Desktop-Zweig ihren Inhalt statt sich zu kappen", () => {
    // Nachbesserung 12.08.2026, zweite Runde: eine 720px-Kappung (erster
    // Versuch, wie bei `.lesebahn`) wurde probiert und wieder verworfen — sie
    // traf keine Spaltenkante des `.fachraster`-Rasters darueber und stand als
    // schwebender Kasten im Raum. Die Leiste bleibt deshalb VOLLBREIT
    // (buendig zum Raster), und stattdessen wird ihr INHALT zentriert:
    // `justify-content: center` auf der Leiste, `.abschlussInfo` OHNE
    // `flex: 1`, sonst zoege der Text die Gruppe wieder auseinander.
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const zweig = css.slice(css.search(/@media[^{]*min-width/));
    expect(zweig, "`.abschluss` zentriert ihren Inhalt im Desktop-Zweig nicht").toMatch(
      /\.abschluss\s*\{[^}]*justify-content:\s*center/,
    );
    expect(
      zweig,
      "`.abschlussInfo` gibt ihr `flex: 1` im Desktop-Zweig nicht ab — der Text zoege die Gruppe wieder auseinander",
    ).toMatch(/\.abschlussInfo\s*\{[^}]*flex:\s*initial/);
  });
});

// ————————————————————————————————————————————————————————————————————————
// TEIL 4 (§7.12.2, §7.8.2) — SIEBEN Scans, alle in EIGENSCHAFTSFORM.
//
// Eigenschaftsform heisst: eine fehlende Datei ist KEIN Fehlschlag. Ein Scan,
// der am ersten Tag rot ist, wird abgeschaltet statt repariert. Die
// VERSCHAERFUNG auf „diese Dateien existieren" ist namentlich T87 (Abnahme) —
// dasselbe Muster, das der Weichen-Block weiter oben schon benutzt.
//
// Fuenf davon stehen im Plan (§7.12.2, §7.8.2). ZWEI sind Betreiberentscheidung
// vom 05.08.2026 und stehen dort NICHT:
//   B1 — der `falte()`-Scan auf `_lib/artikelFilter.ts` (Uebergabe Teil 3,
//        Punkt 9): kein Netz sichert die Bindung, ein Rueckfall auf
//        `.toLowerCase()` bliebe empirisch belegt gruen.
//   B2 — der Reihenfolge-Scan der drei Gate-Flaechen (Befund 15): die Zusage
//        steht in Teil 4 DREIMAL woertlich in drei Dateien und hatte kein
//        mechanisches Netz.
// ————————————————————————————————————————————————————————————————————————

describe("§7.7.1 — der eine Breakpoint, und dieses Modul erfindet keinen zweiten", () => {
  it("`_ui/helfer.module.css` enthaelt KEINE `@media (max-width`", () => {
    // jsdom wertet Media Queries nicht aus; nur ein Quelltext-Scan besitzt die
    // Aussage. Eine Ansicht, die es nur in EINER Fassung gibt, kann keinen
    // zweiten Breakpoint einfuehren.
    if (!existsSync(HELFER_CSS)) return;
    expect(ohneKommentare(readFileSync(HELFER_CSS, "utf8"))).not.toMatch(/@media[^{]*max-width/i);
  });

  it("hat GENAU EINEN min-width-Zweig, und der nennt kein max-width", () => {
    /**
     * Betreiberentscheidung 14 (12.08.2026) hebt „NULL Media Queries fuer die
     * Breite" auf — fuer GENAU EINE Abfrage, nicht fuer beliebig viele. Der
     * urspruengliche Grund von §7.7.1 traegt weiter: zwei Breakpoints heissen
     * drei Fassungen, und die dritte prueft niemand.
     *
     * ⚠️ UND SIE DARF KEIN `max-width` ENTHALTEN. Eine kombinierte Abfrage wie
     * `(min-width: 768px) and (max-width: 1200px)` loest den 767.98-Scan
     * darunter aus — und zwar zu Recht: bei exakt 1200px gaelten sonst beide
     * Seiten, und die Reihenfolge im Stylesheet entschiede.
     */
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const zweige = [...css.matchAll(/@media([^{]*min-width[^{]*)\{/g)];
    expect(zweige.length, "genau ein min-width-Zweig").toBe(1);
    expect(zweige[0]![1], "der Zweig schaltet bei 768px").toMatch(/min-width:\s*768px/);
    expect(zweige[0]![1], "kein max-width im selben Zweig").not.toMatch(/max-width/);
  });

  it("der Desktop-Zweig setzt die Bahn um und dreht die Reiterleiste nach oben", () => {
    // Die zwei Zusagen, die den Zweig ueberhaupt rechtfertigen. Ohne sie waere
    // er eine leere Abfrage, die den Test darueber bestehen laesst.
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const auf = css.search(/@media[^{]*min-width/);
    expect(auf, "kein min-width-Zweig gefunden").toBeGreaterThan(-1);
    const zweig = css.slice(auf);
    expect(zweig, "die Bahn weitet nicht auf").toMatch(/--lb-bahn:\s*1200px/);
    expect(zweig, "`.rahmen` gibt seine Kappung nicht ab").toMatch(
      /\.rahmen\s*\{[^}]*max-width:\s*none/,
    );
    // ⚠️ GEPRUEFT WIRD `.inhalt`, NICHT `.tableiste`. Ein `order: -1` auf der
    // Leiste schoebe sie auch vor den roten Streifen — gemessen, und es sieht
    // aus wie eine Trennlinie mitten im Kopf. Der Schub geht auf den Inhalt.
    expect(zweig, "die Reiterleiste wandert nicht nach oben").toMatch(
      /\.inhalt\s*\{[^}]*order:\s*1/,
    );
    expect(zweig, "`order: -1` auf der Leiste schiebt sie vor den Streifen")
      .not.toMatch(/\.tableiste\s*\{[^}]*order:/);
  });

  it("die Kappung der drei Baender steht NUR im Desktop-Zweig", () => {
    /**
     * ⚠️ DIE ZUSICHERUNG, DIE AUS DEM ERSTEN REVIEW ENTSTANDEN IST. Der erste
     * Entwurf setzte dieses `padding-inline` in die BASISREGELN der drei
     * Klassen, ohne Media Query. Der Ausdruck ist breitenstetig und schlug
     * damit schon ab 561px zu, nicht erst ab 768 — der Kartenhintergrund lief
     * randlos, die Inhaltsbreite sprang um 28px. „Unter 768px aendert sich kein
     * Pixel" war damit verletzt, ohne dass ein Test es gesehen haette.
     *
     * Der Scan prueft BEIDE Richtungen: im Zweig muss es stehen, davor nicht.
     * Nur die zweite Haelfte faengt den Rueckfall.
     */
    const css = ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
    const auf = css.search(/@media[^{]*min-width/);
    expect(auf, "kein min-width-Zweig gefunden").toBeGreaterThan(-1);
    const davor = css.slice(0, auf);
    const zweig = css.slice(auf);

    expect(zweig, "die Baender kappen im Desktop-Zweig nicht ueber --lb-bahn").toMatch(
      /padding-inline:\s*max\([^;]*--lb-bahn/,
    );
    expect(davor, "eine Kappung VOR dem Breakpoint schlaegt schon ab 561px zu")
      .not.toMatch(/padding-inline:\s*max\(/);
  });

  it("jede `max-width`-Abfrage im ganzen Modulbaum schreibt 767.98", () => {
    // 767.98 und nicht 768: bei exakt 768px gelten sonst BEIDE Seiten, und die
    // Reihenfolge im Stylesheet entscheidet. Der Scan laeuft ueber ALLE .css
    // unter m/lagerbuch/** — nicht nur `_ui/*.module.css`, sonst fiele
    // `(druck)/druck.css` heraus (§6.10.2). lagerbuch schaltet heute bei 760px
    // (lagerbuch/src/app/globals.css:250); derselbe Fall, an beiden Enden unsichtbar.
    //
    // GELESEN WIRD NUR DIE PRAELUDE einer `@media`-Regel: `max-width` als
    // LAYOUT-Eigenschaft (`.rahmen{max-width:560px}`) ist kein Breakpoint.
    const dateien = cssDateien();
    expect(dateien.length, "kein einziges Stylesheet im Modul — der Scan waere leer-gruen")
      .toBeGreaterThanOrEqual(1);
    const verstoesse: string[] = [];
    for (const pfad of dateien) {
      const css = ohneKommentare(readFileSync(pfad, "utf8"));
      for (const regel of css.matchAll(/@media([^{]*)\{/g)) {
        for (const t of regel[1]!.matchAll(/max-width:\s*([\d.]+)px/gi)) {
          if (t[1] !== "767.98") {
            verstoesse.push(`${relative(process.cwd(), pfad)}: max-width: ${t[1]}px`);
          }
        }
      }
    }
    expect(verstoesse).toEqual([]);
  });
});

describe("§7.7.4 / Falle 2 — kein `--ant-` ausserhalb eines antd-Baums", () => {
  it("keine `_ui/*.css` nennt `--ant-`", () => {
    // antd deklariert seine Variablen auf SEINER Scope-Klasse, nicht auf :root.
    // Eigenes Markup sieht sie nie — und eine nicht aufloesbare CSS-Variable ist
    // GUELTIGES CSS und faellt still auf `transparent` zurueck.
    const dateien = cssDateien(join(MODUL, "_ui"));
    expect(dateien.length, "kein Stylesheet unter _ui/ — der Scan waere leer-gruen")
      .toBeGreaterThanOrEqual(1);
    const verstoesse = dateien
      .filter((p) => ohneKommentare(readFileSync(p, "utf8")).includes("--ant-"))
      .map((p) => relative(process.cwd(), p));
    expect(verstoesse).toEqual([]);
  });

  it("keine `_ui/*.tsx` nennt `--ant-` in einem Inline-Style", () => {
    // Der Taschenlampenschalter faerbt sich per Inline-Style (§7.6.4). Wer beim
    // Portieren `var(--rot)` reflexartig durch `var(--ant-color-primary)`
    // ersetzt, bekommt einen Knopf OHNE Hintergrundfarbe — still.
    //
    // ⚠️ EIGENSCHAFTSFORM: `_ui/` traegt heute nur das Stylesheet, die Menge ist
    // also LEER und der Scan behauptet nichts. Zaehne bekommt er ab Welle 3.
    const verstoesse = quellDateien(join(MODUL, "_ui"))
      .filter((p) => p.endsWith(".tsx"))
      .filter((p) => ohneKommentare(readFileSync(p, "utf8")).includes("--ant-"))
      .map((p) => relative(process.cwd(), p));
    expect(verstoesse).toEqual([]);
  });
});

describe("§7.7.2 — die Luecke in `core/theme/feldschrift.test.ts`, modul-lokal geschlossen", () => {
  /**
   * Das Suite-Gate liest NUR die Langform `font-size:` und filtert auf
   * Selektoren, die `input|textarea|select` nennen. Drei zu kleine Felder des
   * Bestands kommen dadurch DURCH: `.input` mit `font:500 14px …`
   * (lagerbuch/src/app/globals.css:80), `.combo-input` (:83) und `.stepper.sm .stepval` mit 15px
   * (:76) — obwohl `.stepval` (Stepper.tsx:52) ein echtes `<input>` IST.
   *
   * Wer den gruenen Suite-Test als bestandene Pruefung liest, portiert drei zu
   * kleine Felder in eine Anwendung OHNE Zoom (`maximumScale: 1`,
   * `userScalable: false`). Die 16px-Untergrenze und der gesperrte Zoom sind
   * ausdruecklich EINE Regel.
   *
   * Deshalb zwei Erweiterungen gegenueber dem Suite-Gate:
   *   1. auch die `font:`-KURZSCHREIBWEISE wird gelesen;
   *   2. die FELDKLASSEN dieses Moduls zaehlen als Feld, obwohl ihr Selektor
   *      das Wort „input" nicht enthaelt.
   */
  const FELDKLASSEN = /\b(input|textarea|select)\b|\.(codefeld|stepWert|suchfeld|feld|verfallZeile)\b/;

  it("keine Feldregel unter 16px — Langform UND Kurzschreibweise", () => {
    const verstoesse: string[] = [];
    let geprueft = 0;
    for (const pfad of cssDateien(join(MODUL, "_ui"))) {
      for (const { selektor, koerper } of cssRegeln(readFileSync(pfad, "utf8"))) {
        if (!FELDKLASSEN.test(selektor)) continue;
        geprueft++;
        const lang = /font-size:\s*([\d.]+)px/.exec(koerper);
        // Kurzschreibweise: `font: 700 20px/1 var(--lb-display)` — die Groesse
        // ist der erste px-Wert nach optionalen Stil-/Gewichtsangaben.
        const kurz = /font:\s*[^;]*?([\d.]+)px/.exec(koerper);
        for (const treffer of [lang, kurz]) {
          if (treffer && Number(treffer[1]) < 16) {
            verstoesse.push(`${relative(process.cwd(), pfad)}: ${selektor} -> ${treffer[1]}px`);
          }
        }
      }
    }
    // Ohne diese Zeile waere der Scan bei leerer Regelmenge vakuum-gruen und
    // saehe wie eine bestandene Pruefung aus.
    expect(geprueft, "keine einzige Feldregel geprueft").toBeGreaterThanOrEqual(5);
    expect(verstoesse).toEqual([]);
  });
});

describe("§7.7 — der Helfer-Weg passt in 390px, weil jedes Stueck nachgeben DARF", () => {
  /*
   * DER GEMELDETE DEFEKT VOM 14.08.2026: „auf mobile laesst sich die
   * Helfer-View verschieben, die ist zu breit." Gemessen im Browser bei 390px:
   * `<main>` scrollWidth 416 gegen clientWidth 390, `.fachraster` 402 gegen
   * 362 — der Helfer schob die Zaehlliste mit dem Finger seitwaerts, und der
   * „+"-Knopf des Steppers stand auszerhalb des Bildschirms.
   *
   * KEINE EINZIGE REGEL WAR FALSCH GESCHRIEBEN. Es waren vier Voreinstellungen
   * von CSS, die alle dasselbe sagen — „ich schrumpfe nicht unter meinen
   * Inhalt" — und die man jede einzeln aushebeln muss:
   *   1. `1fr` ist `minmax(auto, 1fr)`; das `auto` ist die min-content-Breite
   *      der Spur (CSS Grid 1, §7.2.3.1).
   *   2. Ein Flex-Kind steht auf `min-width: auto` (CSS Flexbox 1, §4.5) —
   *      hier das native `<input type="month">` mit gemessenen ~150px.
   *   3. Ein langes Wort bricht ohne `overflow-wrap` nicht.
   *   4. Dasselbe `min-width: auto` noch einmal in der Schrittleiste.
   *
   * WAS DIESER SCAN BESITZT: dass die vier Gegenmaszahmen DASTEHEN. Dass sie
   * WIRKEN, besitzt `e2e/lagerbuch-mobil.spec.ts` — es misst seit demselben Tag
   * auch die INNEREN Scrollkaesten. Bis dahin sah es nur
   * `document.scrollWidth`, und den haelt `.rahmen { overflow: hidden }`
   * konstant: der Defekt lief durch einen gruenen Test hindurch.
   */
  const regeln = cssRegeln(readFileSync(HELFER_CSS, "utf8"));
  /*
   * DAS ERSTE Vorkommen, nicht das einzige — `cssRegeln` faltet die At-Rules
   * weg (`:472`), der Desktop-Block am Dateiende steht danach flach neben der
   * Basis. `.fachraster` und `.karteRaster` haben dort legitim eine ZWEITE,
   * mehrspaltige Fassung; die Zusagen hier gelten der Basis, also dem Telefon.
   * Ein `toHaveLength(1)` waere deshalb rot, ohne dass etwas kaputt ist.
   */
  const regel = (selektor: string) => {
    const treffer = regeln.filter((r) => r.selektor === selektor);
    expect(treffer.length, `Regel \`${selektor}\` fehlt in helfer.module.css`).toBeGreaterThan(0);
    return treffer[0]!.koerper;
  };

  it("die Kartenraster duerfen unter ihren Inhalt schrumpfen", () => {
    // `1fr` allein waere `minmax(auto, 1fr)` und zoege die min-content-Breite
    // der breitesten Zeile in die Spur — die Liste waere wieder zu breit,
    // waehrend `.karte { overflow: hidden }` nur INNERHALB der (schon zu
    // breiten) Karte klippt.
    expect(regel(".fachraster")).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(regel(".karteRaster")).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });

  it("das Verfallsfeld bekommt eine volle Zeile UND einen Boden von 0", () => {
    // `flex: 1 0 100%` gibt ihm die ganze Kartenbreite (§7.7.2 Punkt 2 wollte
    // das; im `.zeileHaupt` bekam es nur dessen Spalte). `min-width: 0` am
    // Input nimmt ihm den ~150px-Boden, mit dem er die Zeile aufblies.
    expect(regel(".verfallZeile")).toMatch(/flex:\s*1 0 100%/);
    expect(regel(".verfallZeile input")).toMatch(/min-width:\s*0/);
    // Und die Zeile muss umbrechen duerfen, sonst faellt nichts nach unten.
    expect(regel(".zeile")).toMatch(/flex-wrap:\s*wrap/);
  });

  it("ein Artikelname ohne Leerzeichen bricht, statt abgeschnitten zu werden", () => {
    // Neben dem 56er-Stepper bleiben am Telefon ~110px. „Patientenuebersicht"
    // misst bei 15px/600 rund 150px — ohne Umbruch bliebe nur, die Karte
    // breiter zu machen (Ueberlauf) oder von `overflow: hidden` geklippt zu
    // werden. Beides ist schlechter als ein Umbruch im Wort.
    expect(regel(".zeileName")).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("die Schrittleiste bricht um, statt seitwaerts auszuweichen", () => {
    // Vier Schritte („Zaehlen · Nachfuellen · Geraete · Sauerstoff") messen
    // zusammen ueber 440px gegen 358px verfuegbare Breite.
    expect(regel(".schritte")).toMatch(/flex-wrap:\s*wrap/);
    expect(regel(".schritt")).toMatch(/min-width:\s*0/);
    // IDA-277: `flex: 1` hiesse Grundbreite 0 — die Reihe bricht dann nie um,
    // und `flex-wrap` oben steht richtig da und greift nicht (Falle 5).
    expect(regel(".schritt")).toMatch(/flex:\s*1 1 auto/);
  });
});

describe("§7.1 — die Ansichtsklasse wird nicht still unterlaufen", () => {
  it("keine Datei auf `_ui/`, `helfer/`, `a/`, `t/` oder `page.tsx` importiert `antd` oder `@ant-design/icons`, ausser den Verwaltungsbausteinen", () => {
    // `core/ikonen/ikonen.test.ts` faengt repo-weit NUR die Icons. Ein
    // `import { Card } from "antd"` in `_ui/Entnahme.tsx` waere typkorrekt,
    // lint-sauber, gebaut — und heraus kaeme eine Verwaltungsanmutung auf einem
    // Telefon, plus 96px Ueberlauf gegen 100dvh (Falle 41).
    //
    // ⚠️ DER SCAN LAEUFT UEBER DEN GANZEN OEFFENTLICHEN AST, nicht nur `_ui/`.
    // Der Global Constraint sagt woertlich „in KEINER Datei dieses Plans, auch
    // nicht in einer Client-Insel". An der Ordnergrenze `_ui/` zu enden hiesse:
    // ein `import { Card } from "antd"` in `helfer/entnahme/page.tsx`,
    // `a/[artikelId]/page.tsx`, `t/[code]/route.ts` oder `page.tsx` liefe durch
    // — `core/ikonen/ikonen.test.ts` faengt repo-weit nur die ICONS, nicht `antd`
    // selbst, und `typecheck`, `lint` und `build` sehen nichts. Dieselbe
    // Ast-Liste benutzt der `useSearchParams`-Scan unten.
    //
    // `verwaltung/` bleibt bewusst aussen vor: DAS ist der antd-Zweig.
    //
    // AUSNAHMELISTE: die Verwaltungsbausteine aus Teil 5 leben im selben Ordner
    // und DUERFEN antd. Die Liste ist namentlich, nicht gemustert — ein
    // Praefix-Muster liesse die naechste Datei durch, die zufaellig so heisst.
    //
    // ⚠️ STAND NACH T87 (06.08.2026) — der Absatz „EIGENSCHAFTSFORM: die Menge
    // ist heute 0 Dateien … Zaehne ab Welle 3" ist ueberholt und war deshalb
    // gefaehrlich: er las sich wie eine Erlaubnis, den Scan leer laufen zu
    // lassen. Gemessen sind es **18** Dateien: zwoelf `_ui/*.tsx` + drei unter
    // `helfer/` (`page.tsx`, `layout.tsx`, `check/page.tsx`) +
    // `a/[artikelId]/page.tsx` + `t/[code]/route.ts` + `page.tsx` = 18.
    // Die Untergrenze unten haelt das fest.
    //
    // ⚠️ NACHTRAG 13.08.2026: `Brotkrume.tsx` ist aus dieser Liste GELOESCHT,
    // weil die Datei geloescht ist (ihr Rueckweg liegt jetzt in
    // `core/shell/Seitenkopf`). Ein Ausnahmename fuer eine nicht mehr
    // existierende Datei ist nicht bloss Ballast: er wuerde einer kuenftigen
    // Datei desselben Namens den antd-Import STILL durchwinken. Die Liste
    // zaehlt damit elf Namen.
    //
    // NACHTRAG 14.09.2026 (DRK-294): `KategorieEingabe.tsx` kommt dazu — das
    // Kategoriefeld, das der Dialog „Neuer Artikel" und die Stammdaten der
    // Schublade teilen. Beide Nutzer sind Verwaltung; zwoelf Namen.
    //
    // NACHTRAG 14.09.2026 (DRK-293): `SammelDrawer.tsx` kommt dazu — die
    // Schublade, die mehrere Artikel gemeinsam bearbeitet. Sie haengt allein an
    // `verwaltung/(arbeit)/artikel/ArtikelTable.tsx` und liegt nur deshalb
    // neben `ArtikelDrawer.tsx`, weil die beiden dieselben Bausteine teilen.
    // Dreizehn Namen.
    //
    // NACHTRAG 15.09.2026 (DRK-297, Aufgabe 11): `OrtVerteilung.tsx` kommt
    // dazu — die Chip-Reihe „Liegt in" der Chargentabelle, ausgelagert in eine
    // eigene Datei, weil sie antds `Tooltip` braucht. Ihr einziger Verwender
    // ist `ArtikelDrawer.tsx`, also Verwaltung. Vierzehn Namen.
    //
    // NACHTRAG 19.09.2026 (DRK-201): `SeiteLaedt.tsx` kommt dazu — der
    // Ladezustand der sechs dynamischen Detailrouten der Verwaltung. Er ist
    // Verwaltung und nichts anderes: unter `helfer/`, `a/`, `t/`, `o/` und
    // `auffuellen/` liegt keine Ladegrenze, und dort soll auch keine liegen.
    // ⚠️ GERADE DIESE DATEI MUSS antd BENUTZEN DUERFEN, und das ist keine
    // Bequemlichkeit: `<Card loading />` ist der EINZIGE RSC-sichere
    // Ladezustand, den das Repo fuehrt. Die naheliegende Alternative
    // `Skeleton.Button` waere ein Compound-Zugriff und in einer Server
    // Component `undefined` — HTTP 500 genau dann, wenn der Ladezustand
    // greifen soll. Fuenfzehn Namen.
    //
    // NACHTRAG 24.09.2026 (DRK-424): `SeiteLaedt.tsx` ist wieder GESTRICHEN —
    // nicht weil die Begruendung fiel, sondern weil die Datei nach
    // `core/shell/` gewandert ist (feedback braucht sie als zweites Modul).
    // Derselbe Grund wie bei `Brotkrume.tsx`: ein Ausnahmename fuer eine
    // Datei, die hier nicht mehr liegt, winkte eine kuenftige gleichnamige
    // STILL durch. Vierzehn Namen; seit IDA-234 fuenfzehn (`Verwaltungsluft.tsx`, Polster-Insel des Rahmens).
    // Seit IDA-239 achtzehn: `Fachgruppen.tsx` (Soll und Vorlage), `Stammdaten.tsx`
    // (BZ-Geraet und Sauerstoffflasche) und `LinkKnopf.tsx` — alle drei nur in der Verwaltung.
    // Seit IDA-378 neunzehn: `MonatsFeld.tsx`, das Monatsfeld des Wareneingangs in `ArtikelDrawer.tsx`.
    // Seit IDA-445 dazu `EinheitEingabe.tsx` (Einheit und Packung in „Neuer Artikel" und den Stammdaten)
    // und `AufStueckUmstellen.tsx` (Dialog in den Stammdaten der Schublade) — beide nur Verwaltung.
    // Seit IDA-476 `ReihenfolgeDialog.tsx` (Fachinhalt und Fachplan ordnen), nur Verwaltung.
    // Seit IDA-537 `feldFehler.ts` (Feldsätze an antd-Formulare), nur Typen und nur Verwaltung.
    const VERWALTUNG = new Set([
      "Chip.tsx", "Plakette.tsx", "SeitenKopf.tsx", "Kachel.tsx",
      "Suchfeld.tsx", "Trefferanzeige.tsx", "LoeschDialog.tsx", "LoeschButton.tsx",
      "VerwaltungsRahmen.tsx", "ArtikelDrawer.tsx", "DruckRahmen.tsx",
      "KategorieEingabe.tsx", "SammelDrawer.tsx", "OrtVerteilung.tsx", "Verwaltungsluft.tsx",
      "Stammdaten.tsx", "LinkKnopf.tsx", "MonatsFeld.tsx", "FachFeld.tsx",
      "EinheitEingabe.tsx", "AufStueckUmstellen.tsx", "ReihenfolgeDialog.tsx",
      "feldFehler.ts",
      // IDA-538: das Fachblatt der Verwaltung (Fahrzeuge, Taschen, Vorlagen), `_ui/fachblatt/`.
      "FachBlatt.tsx", "FachInhalt.tsx", "WeitereTaten.tsx", "Blatt.tsx", "PositionBlatt.tsx", "Umlegen.tsx", "VerbundeneEinheiten.tsx",
    ]);
    //
    // NACHTRAG 16.09.2026 (DRK-313): `auffuellen/` kommt als fuenfter Ast dazu.
    // Die Auffuellansicht ist im Entnahme-Stil gebaut — 56/72er Bediendichte,
    // eigener Traeger, kein antd —, liegt aber NICHT unter `helfer/`, weil ein
    // Kaertchen sie nie erreicht. Ohne diese Zeile liefe genau dort ein
    // `import { Card } from "antd"` durch, und zwar auf der Flaeche, die dem
    // Helfer-Ast am aehnlichsten sieht.
    const WURZEL = join(MODUL, "page.tsx");
    const dateien = [
      // NACHTRAG 16.09.2026 (DRK-312): `o/` ist der vierte oeffentliche Ast —
      // die Ortsetikett-Weiche. Ohne den Eintrag liefe ein `import { Card }
      // from "antd"` dort durch, und der Scan bliebe gruen.
      // NACHTRAG 16.09.2026 (DRK-313): `auffuellen/` ist der fuenfte, aus
      // demselben Grund — dieselbe Ansichtsklasse, derselbe Verzicht auf antd.
      ...["_ui", "helfer", "a", "t", "o", "auffuellen"].flatMap((d) => quellDateien(join(MODUL, d))),
      ...(existsSync(WURZEL) ? [WURZEL] : []),
    ];
    // Ohne diese Zeile meldet der Scan „bestanden" ueber NULL Dateien — und
    // genau das passiert bei jeder Aenderung, die die Astliste von der Platte
    // entkoppelt (Umbenennung von `_ui/` oder `helfer/`, ein zusaetzlicher
    // Ausschluss in `quellDateien()`, eine Verschiebung von `a/[artikelId]`).
    // Zwoelf der dreizehn `_ui/*.tsx` tragen einen EIGENEN antd-Scan; SIEBEN der
    // neunzehn Dateien haben keinen (`_ui/Restzeit.tsx`, `page.tsx`,
    // `helfer/page.tsx`, `helfer/layout.tsx` — gar keine eigene Testdatei —,
    // `helfer/check/page.tsx`, `a/[artikelId]/page.tsx`, `t/[code]/route.ts`).
    // Fuer die faellt ein leerer Modulscan nicht auf.
    // NACHGEMESSEN am Merge-Stand von DRK-312 und DRK-313: 41 Dateien ueber die
    // sechs Aeste plus die Modulwurzel = 42. Die aelteren Zahlen in den
    // Absaetzen darueber sind Momentaufnahmen ihrer Zeit, nicht die Untergrenze.
    expect(dateien.length, "leere Dateimenge — der Scan waere leer-gruen").toBeGreaterThanOrEqual(42);
    const verstoesse: string[] = [];
    for (const pfad of dateien) {
      if (VERWALTUNG.has(pfad.split("/").pop()!)) continue;
      const q = ohneKommentare(readFileSync(pfad, "utf8"));
      if (/from\s+"antd(\/|")|from\s+"@ant-design\/icons/.test(q)) {
        verstoesse.push(relative(process.cwd(), pfad));
      }
    }
    expect(verstoesse).toEqual([]);
  });

  it("KEINE Datei im Modul importiert `lucide-react`", () => {
    // Der Alt-Bestand importiert es in JEDER Datei dieses Zweigs; die Suite hat
    // es gar nicht im Baum. Ein Import scheiterte an der Aufloesung — aber erst
    // im Build, nicht im Review, und die naheliegende „Reparatur" ist dann,
    // lucide zu INSTALLIEREN statt die Zeile zu streichen.
    //
    // ⚠️ `quellDateien()` und NICHT ein eigener Sammler ohne Testdatei-Filter:
    // die Testdateien der Wellen 3 bis 7 tragen `lucide-react` in ihrem EIGENEN
    // Verbots-Regex. Ein Scan, der sie mitliest, macht genau die Tests rot, die
    // die Zusicherung tragen (siehe die Begruendung an `quellDateien`).
    const dateien = quellDateien();
    expect(dateien.length, "leere Dateimenge — der Scan waere leer-gruen").toBeGreaterThanOrEqual(50);
    expect(trefferAuf(/lucide-react/, dateien), "lucide-react ist in dieser Suite nicht installiert")
      .toEqual([]);
  });
});

describe("§7.8.2 / Falle 63 — nur zwei `usePathname`-Dateien im Modul", () => {
  it("findet ausschliesslich `_ui/useUrlFilter.ts` und die Reiter der Verwaltung", () => {
    // `core/routing.ts:54-67` behandelt bereits praefixierte Pfade eigens und
    // schliesst `/m/*` bewusst NICHT aus dem Matcher aus. Auf diesem zweiten Weg
    // beginnt `/m/lagerbuch/helfer/check` nicht mit `/helfer/check`, und die
    // Tab-Leiste markierte dauerhaft „Entnahme" — auch im Fahrzeug-Check.
    //
    // Der Server kennt das aktive Navigationssegment ohnehin. `HelferRahmen`
    // bekommt es als Prop. Ausschliesslich der URL-Filter braucht den relativen
    // Pfad als Schreibziel; jede zweite Datei waere ein Rueckfall in Falle 63.
    // Dieser vollstaendige Modulscan ist der einzige, der das VOR dem E2E sieht.
    //
    // IDA-538: `_ui/Bereichsreiter.tsx` liest den Pfad, weil ein Layout in der Verwaltung ihn nicht
    // kennt, und nimmt den inneren Vorspann `/m/lagerbuch` vorher ab. Auf dem Helfer-Ast steht er nicht.
    const dateien = quellDateien();
    expect(dateien.length, "leere Dateimenge — der Scan waere leer-gruen").toBeGreaterThanOrEqual(50);
    const fundstellen = dateien
      .filter((pfad) => /\busePathname\b/.test(ohneKommentare(readFileSync(pfad, "utf8"))))
      .map((pfad) => relative(MODUL, pfad));
    expect(fundstellen,
      "nur useUrlFilter und Bereichsreiter duerfen den Pfad lesen (Falle 63)")
      .toEqual(["_ui/Bereichsreiter.tsx", "_ui/useUrlFilter.ts"]);
  });

  it("kein `useSearchParams`, kein `router.push`/`router.replace` auf dem Helfer-Ast", () => {
    // §7.8.2 Punkt 6: `useSearchParams` hat in lagerbuch NULL Konsumenten; der
    // Filterzustand wird serverseitig als `searchParams`-Prop gelesen. Die
    // Fahrzeugwahl wird ein <Link> (§7.9.1), kein Client-Schreiber. Damit
    // entsteht die Suspense-Falle rund um `useSearchParams` auf diesem Ast gar
    // nicht — solange es so bleibt.
    //
    // ⚠️ STAND NACH T87 (06.08.2026) — der Absatz „EIGENSCHAFTSFORM: von den
    // vier Aesten existiert heute nur `_ui/` … Zaehne ab Welle 3" ist ueberholt.
    // Gemessen sind es **17** Dateien: dieselbe Menge wie beim antd-Scan oben,
    // aber OHNE `page.tsx` — dieser Block sammelt nur ueber die vier Aeste, die
    // Modulwurzel gehoert nicht dazu. Deshalb 17 und nicht 18.
    //
    // Eigene `useSearchParams`/`router.push`-Scans haben nur `ArtikelSuche`,
    // `CheckFlow`, `Entnahme`, `FahrzeugWahl` und `a/[artikelId]/page.test.tsx`
    // — ohne die Untergrenze meldete dieser Block „bestanden" ueber null
    // Dateien, sobald die Astliste von der Platte abreisst.
    //
    // NACHTRAG 16.09.2026 (DRK-312/DRK-313): `o/` und `auffuellen/` kommen als
    // fuenfter und sechster Ast dazu — dieselbe Astliste wie beim antd-Scan
    // oben, und aus demselben Grund.
    const AST = ["_ui", "helfer", "a", "t", "o", "auffuellen"].map((d) => join(MODUL, d));
    const dateien = AST.flatMap((wurzel) => quellDateien(wurzel));
    // NACHGEMESSEN: 41 — dieselbe Menge wie oben OHNE die Modulwurzel.
    expect(dateien.length, "leere Dateimenge — der Scan waere leer-gruen").toBeGreaterThanOrEqual(41);
    const verstoesse: string[] = [];
    for (const pfad of dateien) {
      // Die Verwaltungsbausteine im selben `_ui/`-Ordner duerfen beides
      // (`LinkKnopf` seit IDA-239: ein Knopf, der in der Verwaltung navigiert).
      if (/\/(Suchfeld|Trefferanzeige|useUrlFilter|LoeschDialog|ArtikelDrawer|LinkKnopf)\./.test(pfad)) continue;
      if (/useSearchParams|router\.(push|replace)/.test(ohneKommentare(readFileSync(pfad, "utf8")))) {
        verstoesse.push(relative(process.cwd(), pfad));
      }
    }
    expect(verstoesse).toEqual([]);
  });
});

describe("B1 / §5.13.2 — `_lib/artikelFilter.ts` faltet ueber `falte()`, nicht selbst", () => {
  /**
   * BETREIBERENTSCHEIDUNG vom 05.08.2026 (Uebergabe Teil 3, Punkt 9). Der Plan
   * kennt diesen Scan nicht; sein einziger `falte`-Scan (T71) liest
   * `_ui/ArtikelSuche.tsx` und beruehrt `artikelFilter.ts` nirgends.
   *
   * WARUM ES EIN NETZ BRAUCHT: die Datei faltet an ZWEI Stellen. Ein Rueckfall
   * auf `.toLowerCase()` traefe bei den heutigen Zeichen zufaellig dieselbe
   * Entscheidung und bliebe damit gruen — empirisch belegt. Er liefe aber der
   * SQL-Haelfte (`lb_falte`, registriert in `_db/client.ts`) auseinander,
   * sobald sich die Faltung je aendert. Die Praemisse von §5.13.2 heisst „EINE
   * Faltung, EIN Ort"; sie ist genau dann eingehalten, wenn hier kein zweiter
   * Ort entsteht.
   */
  const FILTER = join(MODUL, "_lib/artikelFilter.ts");

  it("importiert `falte` aus `./suche`, ruft es zweimal und faltet nirgends selbst", () => {
    if (!existsSync(FILTER)) return;
    const q = ohneKommentare(readFileSync(FILTER, "utf8"));
    expect(q, "die eine Faltung des Moduls kommt aus _lib/suche.ts (§5.13.2)")
      .toMatch(/import\s*\{[^}]*\bfalte\b[^}]*\}\s*from\s*["']\.\/suche["']/);
    expect([...q.matchAll(/\bfalte\s*\(/g)].length, "beide Faltstellen laufen ueber falte()")
      .toBeGreaterThanOrEqual(2);
    expect(q, "ein eigenes toLowerCase() waere der zweite Ort — genau der, den §5.13.2 ausschliesst")
      .not.toMatch(/\.toLoc(?:ale)?LowerCase\s*\(|\.toLowerCase\s*\(/);
  });
});

describe("B2 / Befund 15 — die Riegelreihenfolge der drei Gate-Flaechen", () => {
  /**
   * BETREIBERENTSCHEIDUNG vom 05.08.2026 (Befund 15, die von §0 verlangte
   * Entscheidung). Die Zusage
   *
   *   Host → Sperre (OHNE Datenbankzugriff) → normalisieren → `redeemToken`
   *        → Erfolg: Cookie, KEIN Budgetverbrauch
   *
   * steht in Teil 4 DREIMAL woertlich in drei verschiedenen Dateien und hatte
   * bis hierher kein mechanisches Netz — nur drei voneinander unabhaengige,
   * mock-basierte Unit-Testsaetze. Genau die Konstellation, in der die dritte
   * Kopie die Reihenfolge verliert und kein Gate es sieht.
   * `_lib/gateSchranke.ts` (`gateFehlversuchBuchen`) benennt diesen Fehler als in DIESER Suite
   * bereits produktiv eingetreten (feedback, 15 Ehrenamtliche aus einem
   * Vereins-WLAN).
   *
   * ⚠️ DIE EIGENSCHAFTSFORM IST VON T87 (Abnahme) EINGELOEST — die Auflage
   * lautete: „dort wird die `existsSync`-Bedingung durch eine EXISTENZPFLICHT
   * ersetzt, dasselbe Muster, das der Weichen-Block oben bereits vorschreibt."
   * Die drei Dateien entstanden in Welle 4 (`_actions/*`) und Welle 7
   * (`t/[code]/route.ts`); seit Welle 8 existieren alle drei, und der erste
   * Test unten verlangt das jetzt. Bis dahin behauptete dieser Block nichts —
   * ein Scan, der am ersten Tag rot ist, wird abgeschaltet statt repariert.
   *
   * ⚠️ DIE EXISTENZPFLICHT SITZT AUF `flaechen()`, NICHT AUF `existsSync`
   * ALLEIN, und das ist der Punkt: `flaechen()` filtert ZWEIMAL — einmal auf
   * die Existenz und einmal auf `einloeseAbschnitt() !== null`. Eine Flaeche,
   * die ihr `redeemToken(` verliert, faellt still aus ALLEN DREI Tests heraus,
   * ohne dass einer rot wird. Ein Scan auf `existsSync` allein liesse genau
   * diesen zweiten Ausgang offen.
   *
   * ⚠️ GELESEN WIRD `ohneKommentareUndZeichenketten`: Test 1 ist ein POSITIVER
   * Nachweis, und ein Textliteral `"redeemToken("` erfuellte ihn sonst, ohne
   * dass der Riegel je liefe — ein Scan, der still nichts faengt.
   *
   * ⚠️ WAS DIESES NETZ NICHT DECKT — und woran es stattdessen haengt.
   * Ein Quelltext-Scan sieht POSITION, nicht BEDINGTHEIT. Zwei der sechs
   * Glieder der Zusage oben liegen deshalb ausserhalb dessen, was hier
   * behauptet werden kann:
   *   - „KEIN Budgetverbrauch im Erfolgsfall": ein UNBEDINGTES
   *     `gateFehlversuchBuchen()` NACH `redeemToken()` — also eines, das auch
   *     bei Erfolg bucht — ist hier gruen. Test 3 unten sichert genau eine
   *     Aussage zu, und nur sie: es wird nicht VOR der Einloesung gebucht.
   *   - „Erfolg: Cookie": dass im Erfolgsfall eine Sitzung gesetzt wird, prueft
   *     hier kein `it()`.
   * AUFLAGE: beides gehoert in die mock-basierten Unit-Tests der Flaechen —
   * T73 (`_actions/gate.ts`), T74 (`_actions/sitzung.ts`) und T82
   * (`t/[code]/route.ts`), dazu T81 (`page.tsx`, das Gate selbst). Wer dort
   * einen dieser beiden Faelle nicht abdeckt, hat ihn NIRGENDS abgedeckt — die
   * Existenz dieses Blocks ersetzt ihn nicht.
   */
  const GATE_FLAECHEN = ["_actions/gate.ts", "_actions/sitzung.ts", "t/[code]/route.ts"];
  /**
   * ⚠️ DER HOST-RIEGEL HAT ZWEI FORMEN — und welche gilt, entscheidet die
   * DATEI, nicht dieser Block. `_lib/host.ts` fuehrt eine WERFENDE
   * (`requireLagerbuchHost`, fuer Layouts, Seiten und Server Actions) und eine
   * NICHT-werfende (`lagerbuchHostOderNull`, fuer Route Handler), und
   * `_lib/host.ts:52-67` schreibt die Zuordnung je Datei VERBINDLICH fest:
   * `t/[code]/route.ts` steht dort ausdruecklich in der zweiten Spalte, weil ein
   * `notFound()` keine brauchbare Antwort auf einen GESCANNTEN QR-Code ist.
   *
   * ⚠️ DESHALB WIRD DAS MUSTER JE FLAECHE GEFUEHRT UND NICHT AUF BEIDE FORMEN
   * GEWEITET. Ein Muster, das beide Formen nimmt, macht diesen Block fuer
   * `_actions/gate.ts` und `_actions/sitzung.ts` blind: die beiden koennten
   * still auf die NICHT-werfende Form umschwenken — eine Server Action, die auf
   * fremdem Host `null` bekommt und WEITERLAEUFT statt zu werfen —, ohne dass
   * hier etwas rot wuerde. Gemessen: mit dem geweiteten Muster blieb genau diese
   * Mutation in `_actions/gate.ts` 31/31 gruen, mit dem Muster je Flaeche ist
   * sie rot („Riegel „Host" fehlt ganz").
   *
   * Der Riegel-Durchlauf unten nimmt `HOST_FORM[schluessel] ?? HOST_VORGABE`.
   * Wer eine vierte Gate-Flaeche eintraegt (N-3), bekommt damit die WERFENDE
   * Form als Vorgabe — und muss sie hier ausdruecklich ausnehmen, wenn sie ein
   * Route Handler ist.
   */
  const HOST_VORGABE = /\brequireLagerbuchHost\s*\(/;
  const HOST_FORM: Record<string, RegExp> = {
    "t/[code]/route.ts": /\blagerbuchHostOderNull\s*\(/, // Route Handler, `_lib/host.ts:58-67`
  };

  /**
   * Die vier Riegel EINER Flaeche, in der zugesicherten Reihenfolge. Als
   * Funktion und nicht als Modulebenen-`const`, weil der Host-Riegel je Flaeche
   * verschieden ist (siehe oben). An keinem der Muster haengt ein `g` — ein
   * gehisstes `/g`-Muster truege `lastIndex` zwischen den Flaechen weiter.
   */
  const riegelFuer = (schluessel: string): { name: string; muster: RegExp }[] => [
    { name: "Host",          muster: HOST_FORM[schluessel] ?? HOST_VORGABE },
    { name: "Sperre",        muster: /\bgateGesperrt\s*\(/ },
    { name: "normalisieren", muster: /\bnormalisiereCode\s*\(/ },
    { name: "Einloesung",    muster: /\bredeemToken\s*\(/ },
  ];

  /**
   * Der Ausschnitt EINER Flaeche, der die einloesende Funktion traegt — vom
   * letzten `export` VOR dem `redeemToken(`-Treffer bis zum naechsten `export`
   * danach. `null`, wenn die Datei gar nicht einloest.
   *
   * ⚠️ WARUM NICHT DER GANZE DATEITEXT: `muster.exec(q)` liefert das ERSTE
   * Vorkommen in der ganzen Datei. Traegt eine Flaeche mehr als eine
   * exportierte Funktion — fuer `_actions/gate.ts` und `_actions/sitzung.ts`
   * der Normalfall —, koennen die vier Erst-Vorkommen aus VERSCHIEDENEN
   * Funktionen stammen. Die Reihenfolgeaussage waere dann bedeutungslos, ohne
   * rot zu werden: eine zweite Action, die `requireLagerbuchHost()` frueh im
   * Text ruft, „erfuellte" den Host-Riegel fuer die Einloese-Action mit.
   *
   * ⚠️ DAS `/g` STEHT HIER DRIN UND NICHT AN EINEM MODULEBENEN-`const`: ein
   * gehisstes `/g`-Muster traegt `lastIndex` zwischen den Flaechen weiter. An
   * den Mustern aus `riegelFuer()` oben haengt aus demselben Grund korrekt
   * KEIN `g`.
   *
   * ⚠️ DER SCHNITT IST EINE OBERGRENZE, keine exakte Funktionsgrenze: liegt die
   * einloesende Funktion als LOKALE Funktion hinter einem exportierten Wrapper,
   * beginnt der Ausschnitt beim Wrapper und ist damit eine Obermenge. Das ist
   * schwaecher als eine echte Funktionsgrenze, aber nie schwaecher als der
   * ganze Dateitext von vorher.
   */
  const einloeseAbschnitt = (q: string): string | null => {
    const einloesung = /\bredeemToken\s*\(/.exec(q);
    if (!einloesung) return null;
    const exporte = [...q.matchAll(/\bexport\b/g)].map((m) => m.index);
    const start = exporte.filter((i) => i <= einloesung.index).pop() ?? 0;
    const ende = exporte.find((i) => i > einloesung.index) ?? q.length;
    return q.slice(start, ende);
  };

  /**
   * Die vorhandenen Gate-Flaechen, jede schon ohne Kommentare und Literale und
   * auf ihren Einloese-Abschnitt verengt.
   *
   * Ausloeser ist die EINLOESUNG: eine Datei ohne `redeemToken(` ist keine
   * Gate-Flaeche, und KEINER der drei Tests behauptet ueber sie etwas — so, wie
   * der Kopf dieses Blocks es festlegt.
   *
   * ⚠️ `schluessel` IST DER EINTRAG AUS `GATE_FLAECHEN`, nicht `pfad`: `pfad`
   * ist auf `process.cwd()` bezogen und traegt das Modulpraefix. `HOST_FORM`
   * wird ueber `schluessel` geschlagen; wer hier `pfad` nimmt, faellt still auf
   * `HOST_VORGABE` zurueck.
   */
  const flaechen = (): { schluessel: string; pfad: string; abschnitt: string }[] =>
    GATE_FLAECHEN.map((schluessel) => ({ schluessel, datei: join(MODUL, schluessel) }))
      .filter(({ datei }) => existsSync(datei))
      .map(({ schluessel, datei }) => ({
        schluessel,
        pfad: relative(process.cwd(), datei),
        abschnitt: einloeseAbschnitt(ohneKommentareUndZeichenketten(readFileSync(datei, "utf8"))),
      }))
      .filter(
        (f): f is { schluessel: string; pfad: string; abschnitt: string } => f.abschnitt !== null,
      );

  it("Teil 4, T87 — alle drei Gate-Flaechen existieren UND loesen ein", () => {
    // DIE VERSCHAERFUNG (B2, Auflage aus T64). Ohne sie sind die drei Tests
    // darunter „vacuously true", sobald eine Datei fehlt oder aufhoert
    // einzuloesen — und beides sieht in der Ausgabe wie ein bestandener Lauf
    // aus. Verglichen wird eine aus der PLATTE gelesene Liste gegen die
    // Sollliste, in derselben Reihenfolge.
    expect(flaechen().map((f) => f.schluessel),
      "jede der drei Gate-Flaechen existiert und traegt redeemToken( (§3.9, B2)")
      .toEqual(GATE_FLAECHEN);
  });

  it("jede Flaeche, die einloest, traegt alle vier Riegel — in dieser Reihenfolge", () => {
    const verstoesse: string[] = [];
    for (const { schluessel, pfad, abschnitt } of flaechen()) {
      let vorher = -1;
      let vorherName = "(Abschnittsanfang)";
      for (const { name, muster } of riegelFuer(schluessel)) {
        const t = muster.exec(abschnitt);
        if (!t) { verstoesse.push(`${pfad}: Riegel „${name}" fehlt ganz`); break; }
        if (t.index < vorher) { verstoesse.push(`${pfad}: „${name}" steht VOR „${vorherName}"`); break; }
        vorher = t.index;
        vorherName = name;
      }
    }
    expect(verstoesse).toEqual([]);
  });

  it("kein Datenbankzugriff VOR der Sperre", () => {
    // Die Sperre ist genau deshalb ohne Datenbankzugriff gebaut
    // (`gateSchranke.ts`, `gateGesperrt`, „LIEST NUR"): sie SCHUETZT den Zugriff. Faellt
    // ein `getDb()` davor, ist der Deckel wirkungslos — und still.
    //
    // Fehlt `gateGesperrt(` im Abschnitt ganz, meldet das Test 1 als „Riegel
    // fehlt ganz" — hier still weiterzugehen laesst also nichts durch.
    const verstoesse: string[] = [];
    for (const { pfad, abschnitt } of flaechen()) {
      const sperre = /\bgateGesperrt\s*\(/.exec(abschnitt);
      if (!sperre) continue;
      const db = /\bgetDb\s*\(/.exec(abschnitt);
      if (db && db.index < sperre.index) {
        verstoesse.push(`${pfad}: getDb() steht vor gateGesperrt()`);
      }
    }
    expect(verstoesse).toEqual([]);
  });

  it("kein Buchen VOR der Einloesung — die Bedingtheit haelt dieses Netz NICHT", () => {
    // §3.9 / `gateSchranke.ts`, `gateFehlversuchBuchen`: gebucht wird ein FEHLVERSUCH, nie ein
    // Erfolg. Liegt `gateFehlversuchBuchen()` vor `redeemToken()`, verbraucht
    // eine Bereitschaft hinter einem gemeinsamen Uplink ihre fuenf Versuche mit
    // ERFOLGREICHEN Scans — der Fehler, den der Alt-Bestand heute hat
    // (`lagerbuch/src/app/(gate)/actions.ts:19`, `t/[code]/route.ts:25`).
    //
    // ⚠️ DER NAME SAGT GENAU DAS, WAS DER RUMPF HAELT, und nicht mehr: geprueft
    // wird POSITION. Ein UNBEDINGTES `gateFehlversuchBuchen()` NACH
    // `redeemToken()` — eines, das auch im Erfolgsfall bucht — bleibt hier
    // gruen. Diesen Fall halten die Unit-Tests von T73/T74/T82; siehe die
    // Auflage im Kopf dieses Blocks. Eine schaerfere Regex waere hier keine
    // Behebung, sondern eine Verdeckung.
    const verstoesse: string[] = [];
    for (const { pfad, abschnitt } of flaechen()) {
      const einloesung = /\bredeemToken\s*\(/.exec(abschnitt);
      const buchung = /\bgateFehlversuchBuchen\s*\(/.exec(abschnitt);
      if (einloesung && buchung && buchung.index < einloesung.index) {
        verstoesse.push(`${pfad}: gateFehlversuchBuchen() steht vor redeemToken()`);
      }
    }
    expect(verstoesse).toEqual([]);
  });
});

describe("Teil 4, T87 — die Riegelform je Flaechenart, ueber den Baum statt ueber eine Liste", () => {
  /**
   * ABNAHME, kein zweiter Unit-Test. Was hier steht, faengt eine Mutation, die
   * ZWISCHEN den Dateien liegt: eine Datei, die NACH dem letzten Task-Test
   * entsteht. Ein Scan ueber eine feste Namensliste sieht sie nie — deshalb
   * laeuft der erste Test ueber den BAUM (`quellDateien()`), nicht ueber eine
   * Aufzaehlung.
   *
   * ⚠️ ABWEICHUNG VOM ABGEDRUCKTEN TESTKOERPER, und sie ist der Grund, warum es
   * diesen Block ueberhaupt gibt (Regel 4). Der Plan druckt eine feste
   * Dreierliste (`t/[code]/route.ts`, `manifest.webmanifest/route.ts`,
   * `icon-192.png/route.ts`) mit `toMatch(/lagerbuchHostOderNull/)`. Diese Form
   * traegt zweimal nicht:
   *
   *   1. SIE IST ROT. `manifest.webmanifest/route.ts` und `icon-192.png/route.ts`
   *      nennen `lagerbuchHostOderNull` gar nicht — sie rufen `hostAbweisung`
   *      aus `_lib/hostRiegel.ts` (Befund 43 hat den Riegel dorthin gezogen,
   *      weil fuenf Kopien einer geteilten Zusage fuenf Orte fuer dieselbe
   *      Aenderung sind). Der Scan traefe im Rohtext die Zeile, in der die
   *      beiden die NICHT-werfende Form BEGRUENDEN, und sonst nichts.
   *   2. SIE WAERE EINE REINE KOPIE. `pwa.route.test.ts` haelt fuer alle fuenf
   *      PWA-Handler „keine nennt die werfende Form" UND die `??`-Erstanweisung;
   *      `t/[code]/route.test.ts` haelt dieselbe Aussage fuer den Token-Handler.
   *      Beide zusammen decken die abgedruckte Dreierliste vollstaendig ab.
   *
   * WAS DIESER TEST ALLEIN HAELT, und keiner der beiden Nachbarn: den ACHTEN
   * Route Handler — den, den es heute noch nicht gibt. `abmelden/route.ts`
   * (Teil 2, T26) steht in keiner der beiden Listen und ist heute nur deshalb
   * richtig gebaut, weil sein Autor es wusste.
   */
  const ROUTE_HANDLER = () => quellDateien().filter((p) => /\/route\.ts$/.test(p));

  it("JEDER Route Handler des Moduls nimmt die NICHT-werfende Form", () => {
    /**
     * §2.6 und `_lib/host.ts:52-67`: Route Handler bekommen
     * `lagerbuchHostOderNull` (direkt oder ueber `hostAbweisung`), Layouts,
     * Seiten und Server Actions die werfende Form. Ein `notFound()` ist keine
     * brauchbare Antwort auf einen GESCANNTEN QR-Code und auch keine auf eine
     * Manifest-Anfrage: es waere eine HTML-Fehlerseite mit
     * `Content-Type: text/html`, und der Browser meldete „manifest fetch
     * failed" statt eines sauberen 404 (Falle 55, Falle 56).
     */
    const handler = ROUTE_HANDLER();
    // Ohne diese Zeile pruefte eine leere Liste null Zusicherungen und waere
    // gruen — heute sind es sieben (t, abmelden, manifest, vier Symbole).
    expect(handler.length, "leere Handlerliste — der Scan waere leer-gruen").toBeGreaterThanOrEqual(7);

    const verstoesse: string[] = [];
    for (const pfad of handler) {
      const q = ohneKommentareUndZeichenketten(readFileSync(pfad, "utf8"));
      const kurz = relative(process.cwd(), pfad);
      // POSITIV, deshalb ohne Zeichenketten: ein Textliteral
      // `"lagerbuchHostOderNull("` erfuellte die Zusage sonst, ohne dass der
      // Riegel je liefe.
      if (!/\blagerbuchHostOderNull\s*\(|\bhostAbweisung\s*\(/.test(q)) {
        verstoesse.push(`${kurz}: weder lagerbuchHostOderNull( noch hostAbweisung(`);
      }
      if (/\brequireLagerbuchHost\b/.test(q)) {
        verstoesse.push(`${kurz}: nennt die werfende Form (§2.6, Falle 55)`);
      }
    }
    expect(verstoesse).toEqual([]);
  });

  it("`hostAbweisung` selbst loest auf die nicht-werfende Form auf", () => {
    // DIE KETTE SCHLIESSEN. Seit der Riegel geteilt ist, ist DIES die eine
    // Datei, in der die Form fuer fuenf Handler auf einmal umkippen koennte —
    // und der Test darueber liesse `hostAbweisung(` weiter durchgehen, ohne
    // etwas zu merken.
    const riegel = ohneKommentareUndZeichenketten(
      readFileSync(join(MODUL, "_lib/hostRiegel.ts"), "utf8"),
    );
    expect(riegel, "hostAbweisung ruft die nicht-werfende Form").toMatch(/\blagerbuchHostOderNull\s*\(/);
    expect(riegel, "hostAbweisung wuerfe sonst fuer fuenf Handler auf einmal")
      .not.toMatch(/\brequireLagerbuchHost\b|\bnotFound\b/);
  });

  it("`helfer/layout.tsx` traegt den Sitzungsriegel, NICHT den Host-Riegel und KEINEN Rahmen", () => {
    /**
     * ⚠️ HIER STEHT `not.toMatch(/requireLagerbuchHost/)`, WO DER PLAN
     * `toMatch` DRUCKT — und das ist keine Lockerung, sondern die Zusage aus
     * Global Constraint 24 im Wortlaut: „`requireHelferSitzung` und
     * `requireHelferSchreibend` rufen `requireLagerbuchHost` INTERN, als erste
     * Anweisung. Wer sie benutzt, ruft den Host-Riegel NICHT noch einmal."
     *
     * T75 erzwingt genau das fuer `_actions/sitzung.ts` mit einem eigenen
     * `not.toMatch`. Der abgedruckte Testkoerper haette dieselbe Regel fuer zwei
     * Aufrufer desselben Riegels in zwei entgegengesetzte Dauerzusagen zerlegt
     * (Befund 46), und die Zusage „host-gebunden durch KONSTRUKTION" traegt
     * dann nicht mehr: ein zweiter Aufruf hier ist die Behauptung, der Riegel
     * sei host-blind. T84 hat den doppelten Aufruf entfernt; dieser Test sichert
     * den heutigen Zustand zu, nicht den alten.
     *
     * ⚠️ DIESE DATEI HAT KEINEN EIGENEN TESTKOERPER. Was hier nicht steht, steht
     * nirgends.
     *
     * ⚠️ KEIN RAHMEN: `HelferRahmen` braucht `sitzungsetikett` und `laeuftAb`
     * als Pflicht-Props, und ein Layout kann einer Seite keine Props reichen
     * (§7.8.2, N-11). Stuende er hier, truege jede Seite ihn zweimal.
     */
    const pfad = join(MODUL, "helfer/layout.tsx");
    expect(existsSync(pfad), "helfer/layout.tsx fehlt — sie traegt den Sitzungsriegel").toBe(true);
    const q = ohneKommentareUndZeichenketten(readFileSync(pfad, "utf8"));
    expect(q, "ohne sie waere der ganze /helfer-Ast ungeriegelt").toMatch(/\brequireHelferSitzung\s*\(/);
    expect(q, "Global Constraint 24 — der Riegel ruft den Host-Riegel intern")
      .not.toMatch(/\brequireLagerbuchHost\b/);
    expect(q, "der Rahmen gehoert in die Seiten, die seine Pflicht-Props kennen")
      .not.toMatch(/\bHelferRahmen\b/);
  });
});

describe("die Schriftstapel des Helfer-Wegs kommen wirklich von auszerhalb", () => {
  /**
   * ⚠️ DIESER SCAN SCHLIESST EINE LUECKE, DIE ZWEI KOMMENTARE ALS GESCHLOSSEN
   * BESCHRIEBEN HABEN. Der Kopf von `helfer.module.css` und der
   * `VOM_LAYOUT`-Kommentar weiter oben behaupteten beide, die Schriftnamen
   * kaemen „vom Wurzel-Layout und liegen auf :root". Gemessen am 12.08.2026:
   * sie kamen von NIRGENDS. Die Original-App laedt sie ueber next/font; bei der
   * Portierung sind die Aufrufe nicht mitgekommen.
   *
   * WAS DAS KOSTET, und es ist mehr als eine falsche Schriftart: `--lb-display`
   * ist dann ein ungueltiger Wert, und eine `font:`-KURZSCHREIBWEISE, die ihn
   * benutzt, faellt VOLLSTAENDIG aus — samt Groesse und Gewicht. Der
   * Artikeltitel in `Entnahme.tsx` rendert dadurch 14px/400 statt 24px/700.
   * Falle 2: gueltiges CSS, stiller Ausfall.
   *
   * `VOM_LAYOUT` (oben) nimmt genau diese Namen von der
   * `unaufloesbar`-Mengenpruefung aus. Diese Ausnahme ist nur zulaessig,
   * solange dieser Scan sie deckt.
   *
   * ⚠️ DIE ZUSAGE HAT SICH AM 12.08.2026 VERSCHOBEN, und der alte Wortlaut
   * („`layout.tsx` stellt `--font-body`, `--font-display` und `--font-mono`
   * bereit") ist seither FALSCH. Diese drei Namen sind die ROLLEN DER SUITE und
   * werden in `app/globals.css` deklariert; `layout.tsx` registriert die
   * SCHRIFTNAMEN. Beides zugleich ginge nicht — `--font-body` waere im
   * Helfer-Weg Barlow und in der Suite Geist, und welche Deklaration gewinnt,
   * entschiede die Stylesheet-Reihenfolge (Falle 5, still).
   *
   * Der Scan prueft deshalb die Zusage, die JETZT gilt und den Ursprungsfehler
   * weiterhin faengt: jede `--font-*`, die `helfer.module.css` BENUTZT, bekommt
   * auch irgendwo einen Wert. Die geprueften Namen werden AUS DER CSS-DATEI
   * gelesen statt fest verdrahtet — dann wandert der Scan mit, wenn die Datei
   * die Schrift wechselt, und behauptet nichts.
   */
  const HELFER_CSS = readFileSync(join(MODUL, "_ui/helfer.module.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  // Aus den `var(--font-…)`-NUTZUNGEN, nicht aus allen Namen der Datei: die
  // `--lb-*` deklariert sie selbst und haben hier nichts zu suchen.
  const GENUTZTE_SCHRIFTEN = [
    ...new Set([...HELFER_CSS.matchAll(/var\(\s*(--font-[\w-]+)/g)].map((t) => t[1]!)),
  ];

  it("jede von `helfer.module.css` benutzte --font-* bekommt auch irgendwo einen Wert", () => {
    // Vakuum-Riegel: benutzte die Datei gar keine `--font-*` mehr, liefe die
    // Schleife leer durch und meldete Erfolg — genau die stille ersatzlose
    // Streichung, gegen die dieser Block antritt. Drei ist der heutige Stand
    // (`--lb-display`, `--lb-body`, `--lb-mono`).
    expect(
      GENUTZTE_SCHRIFTEN.length,
      "helfer.module.css benutzt keine --font-* mehr — der Scan liefe ins Leere",
    ).toBeGreaterThanOrEqual(2);

    // `VOM_LAYOUT` ist die Vereinigung aus den `next/font`-Registrierungen in
    // `layout.tsx` und den Rollen-Deklarationen in `globals.css` — genau die
    // Menge der Namen, die auszerhalb dieses Moduls einen Wert bekommen.
    for (const name of GENUTZTE_SCHRIFTEN) {
      expect(
        VOM_LAYOUT.has(name),
        `${name} wird in helfer.module.css benutzt, aber weder in layout.tsx registriert ` +
          `noch in globals.css deklariert — die Datei rendet im Fallback, still`,
      ).toBe(true);
    }
  });

  it("und keine davon ist eine ROLLE der Suite — sonst bekaeme der Helfer-Weg Geist", () => {
    /**
     * ⚠️ DIESE ZUSICHERUNG HAELT DIE HAELFTE, DIE DER TEST DARUEBER NICHT HALTEN
     * KANN, und ohne sie waere die Zusammenfuehrung von main eine Aufweichung.
     *
     * Vorher hing die Kette anders zusammen: `helfer.module.css` las
     * `--font-body`, und der Scan band `Barlow` an genau diesen Namen — damit
     * war „der Helfer-Weg rendet in Barlow" durchgehend festgenagelt. Seit die
     * drei Rollennamen der SUITE gehoeren, laeuft die Kette ueber
     * `--font-barlow`, und der Test darueber wuerde ein zurueckgedrehtes
     * `--lb-body: var(--font-body)` NICHT bemerken: `--font-body` bekommt in
     * `globals.css` ja einen Wert, er ist bloss der falsche (Geist).
     *
     * Das waere der stille Rueckfall in genau den Zustand, den main repariert
     * hat — richtig aussehender, gueltiger CSS-Text, kein roter Test.
     *
     * Die Rollenmenge wird AUS `globals.css` GELESEN, nicht verdrahtet: wer
     * dort eine vierte Rolle aufmacht, ist automatisch mitgeschuetzt.
     * `--font-barlow-condensed` faellt nicht darunter — er ist ein SCHRIFTname
     * und wird von beiden Seiten gelesen, absichtlich: es ist dieselbe Schrift.
     */
    const ROLLEN = [...GLOBALS.matchAll(/(--font-[\w-]+)\s*:/g)].map((t) => t[1]!);
    expect(ROLLEN.length, "keine Rollen in globals.css gefunden — der Scan liefe ins Leere")
      .toBeGreaterThanOrEqual(3);

    const rollenImHelferWeg = GENUTZTE_SCHRIFTEN.filter((n) => ROLLEN.includes(n));
    expect(
      rollenImHelferWeg,
      "helfer.module.css liest eine SUITE-ROLLE statt der Schrift — `--font-body` ist dort " +
        "Geist, nicht Barlow, und der Helfer-Weg verlaere sein Originaltrio still",
    ).toEqual([]);
  });

  it("Familie ↔ Variable: die drei Schriften tragen ihre eigenen Namen", () => {
    /**
     * Nicht nur, DASS der Name irgendwo im Quelltext steht, sondern zu WELCHEM
     * next/font/google-Aufruf die Zeile gehoert: ein Scan auf blosse
     * Anwesenheit bliebe gruen, wenn jemand die `variable:`-Werte von Barlow
     * und Barlow_Condensed vertauscht — gueltiges CSS, stiller Bruch (Falle 2).
     * Jede Familie wird deshalb an IHREN eigenen Aufruf gebunden.
     *
     * ⚠️ DIESE DREI ZEILEN SIND DIE EINZIGE STELLE, DIE `IBM_Plex_Mono` AN
     * SEINE VARIABLE BINDET. `src/app/layout.test.tsx` haelt dieselbe Bindung
     * fuer Barlow und Barlow_Condensed ueber `fontMocks` fest, aber Plex hat
     * dort nur einen einfachen Mock. Wer hier kuerzt, verliert die Zusage
     * ersatzlos.
     */
    const quelle = ohneKommentare(
      readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8"),
    );
    const bindungen: Array<[string, string]> = [
      ["Archivo", "--font-archivo"],
      ["Barlow", "--font-barlow"],
      ["Barlow_Condensed", "--font-barlow-condensed"],
      ["IBM_Plex_Mono", "--font-plex-mono"],
    ];
    for (const [familie, name] of bindungen) {
      const aufruf = quelle.match(new RegExp(`\\b${familie}\\s*\\(\\s*\\{([^}]*)\\}\\s*\\)`));
      expect(aufruf, `${familie}(...) wird im Wurzel-Layout nicht aufgerufen`).not.toBeNull();
      expect(aufruf![1], `${familie}(...) setzt nicht variable: "${name}" — Familie und Variable sind entkoppelt`)
        .toMatch(new RegExp(`variable:\\s*["'\`]${name}["'\`]`));
    }
    // Die Deklaration allein genuegt nicht: ohne die `className` am <html> ist
    // die Variable nirgends im Dokument sichtbar. Die schaerfere Form dieser
    // Zusage (der tatsaechliche `className`-WERT, nicht nur die Anwesenheit des
    // Attributs) steht in `src/app/layout.test.tsx`; die beiden ergaenzen sich.
    expect(quelle, "die Schrift-Variablen haengen nicht am <html>-Element")
      .toMatch(/<html[^>]*className=/);
  });
});

// ————————————————————————————————————————————————————————————————————————
// IDA-446 — der Zählschritt auf dem Tablet. jsdom wertet keine Media Query aus;
// diese Scans besitzen die REGEL, `e2e/lagerbuch-check-tablet.spec.ts` das Ergebnis.
// ————————————————————————————————————————————————————————————————————————

/** Der Körper des ersten `@media`-Blocks, dessen Präludium `muster` trifft — Klammern gezählt. */
function mediaKoerper(css: string, muster: RegExp): string {
  const treffer = muster.exec(css);
  if (!treffer) return "";
  const auf = css.indexOf("{", treffer.index);
  let tiefe = 0;
  for (let i = auf; i < css.length; i++) {
    if (css[i] === "{") tiefe++;
    else if (css[i] === "}" && --tiefe === 0) return css.slice(auf + 1, i);
  }
  return "";
}

describe("IDA-446 — Fachleiste, einzeilige Zählzeile und Zählstand quer", () => {
  const css = () => ohneKommentare(readFileSync(HELFER_CSS, "utf8"));
  const zweig = () => mediaKoerper(css(), /@media[^{]*min-width:\s*768px/);
  const quer = () => mediaKoerper(zweig(), /@media\s*\(orientation:\s*landscape\)/);

  it("quer/hochkant ist eine Abfrage IM 768er-Zweig, kein zweiter Breiten-Breakpoint", () => {
    // Stuende sie draussen, gaelte die Quer-Fassung auch am Telefon im Querformat (844x390).
    expect(quer(), "kein `(orientation: landscape)` im 768er-Zweig").not.toBe("");
    const ausserhalb = css().replace(zweig(), "");
    expect(ausserhalb).not.toMatch(/orientation/);
  });

  it("unter 768px ist die Fachleiste weg und der Zählstand steht hinter den Fächern", () => {
    const basis = css().slice(0, css().search(/@media[^{]*min-width/));
    expect(basis).toMatch(/\.fachleisteNav\s*\{[^}]*display:\s*none/);
    // `display: contents`: der Stand gehoert dann der Buehne und klebt in ihr am unteren Rand.
    expect(basis).toMatch(/\.fachleiste\s*\{[^}]*display:\s*contents/);
    expect(basis).toMatch(/\.fachleiste\s*>\s*\.zaehlStand\s*\{[^}]*order:\s*1/);
  });

  it("ab 768px: Fächer untereinander, Fachleiste klebt, die Bühne ist FLEX und kein Grid", () => {
    // ⚠️ Ein Grid-Element klebt nur in seinem Rasterbereich: der Zaehlstand haette hochkant
    // nicht mehr unten mitlaufen koennen (Begruendung am Media-Block).
    expect(css()).not.toMatch(/\.zaehlBuehne\s*\{[^}]*display:\s*grid/);
    expect(zweig()).toMatch(/\.zaehlBuehne\s*\{[^}]*flex-direction:\s*row/);
    expect(zweig()).toMatch(/\.zaehlSpalte\s+\.fachraster\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(zweig()).toMatch(/\.fachleisteNav\s*\{[^}]*display:\s*block[^}]*position:\s*sticky/);
    expect(zweig(), "hochkant: der Stand bricht in eine eigene, volle Zeile").toMatch(
      /\.fachleiste\s*>\s*\.zaehlStand\s*\{[^}]*flex:\s*1 0 100%/,
    );
  });

  it("ab 768px ist die Zählzeile einzeilig: das Bedienband gibt seine 100 %-Basis ab", () => {
    expect(css().slice(0, css().search(/@media[^{]*min-width/))).toMatch(/\.zaehlBand\s*\{[^}]*flex:\s*1 0 100%/);
    expect(zweig()).toMatch(/\.zeile\.zaehlZeile\s*>\s*\.zaehlBand[^{]*\{[^}]*flex:\s*0 1 auto/);
    // Der Grund der Stichprobe faellt UNTER die Zeile, nicht zwischen Name und Stepper.
    expect(zweig()).toMatch(/\.zeile\.zaehlZeile:has\(>\s*\.zaehlBand\)\s*>\s*\.grundZeile\s*\{[^}]*order:\s*1/);
  });

  it("quer: der Zählstand steht OBEN in der klebenden Fachleiste, nicht als Leiste unten", () => {
    expect(quer()).toMatch(/\.fachleiste\s*\{[^}]*display:\s*flex[^}]*position:\s*sticky[^}]*max-height:\s*100cqh/);
    expect(quer()).toMatch(/\.fachleiste\s*>\s*\.zaehlStand\s*\{[^}]*order:\s*-1[^}]*position:\s*static/);
    // `cqh` braucht den Scrollkasten als Container — nur dort, wo die Buehne steht.
    expect(quer()).toMatch(/\.inhalt:has\(\.zaehlBuehne\)\s*\{[^}]*container-type:\s*size/);
  });

  it("der Kopf hat zwei schmale Zeilen: Kennung und Restzeit teilen sich eine", () => {
    expect(css()).toMatch(/\.kopf\s*\{[^}]*padding:\s*4px 14px/);
    expect(css()).toMatch(/\.kopfZeile\s*>\s*\.etikett\s*\{[^}]*text-overflow:\s*ellipsis/);
    // Die Warnung ist ein Satz und darf umbrechen; die ruhige Restzeit nie.
    expect(css()).toMatch(/\.kopfZeile:has\(\.restzeitWarnt\)\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css()).toMatch(/\.kopfZeile\s*>\s*\.restzeit\s*\{[^}]*white-space:\s*nowrap/);
  });
});
