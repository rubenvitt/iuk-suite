// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { mount, unmount, query, exists, clickElement } from "@/app/m/qr/_lib/test-dom";
import Fehlergrenze from "./error";
import { FEHLER_TITEL, FEHLER_ERNEUT, FEHLER_ZURUECK } from "./_lib/zustandTexte";

afterEach(() => unmount());

/**
 * Kopie von `ohneKommentare()` aus `_lib/bauform.test.ts`, byte-identisch mit
 * dem Vorbild in `_lib/pwaIcons.test.ts:19-39`. Noetig, weil `error.tsx` in
 * ihrem eigenen Kopfkommentar woertlich erklaert, warum sie KEIN
 * `@ant-design/icons` importiert — ein Rohtext-Scan waere sonst auf seiner
 * eigenen Begruendung rot. `bauform.test.ts` exportiert die Funktion nicht,
 * und diese Datei ist ein anderer Testkoerper, deshalb die lokale Kopie statt
 * eines Re-Exports.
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

describe("error.tsx — die Modul-Fehlergrenze (§11.2, §12.2)", () => {
  it("rendert den Text ohne Technik", async () => {
    await mount(<Fehlergrenze error={new Error("boom")} reset={() => {}} />);
    expect(document.body.textContent).toContain(FEHLER_TITEL);
    // Der geworfene Text erscheint NIRGENDS: in Produktion waere er ohnehin der
    // englische Satz des Deserialisierers ueber eine „server-side exception"
    // (Falle 66) — die 22 sorgfaeltig formulierten deutschen Meldungen sind
    // fachlich richtig und betrieblich wirkungslos (§11.2 d).
    expect(document.body.textContent).not.toContain("boom");
  });

  it("bietet Erneut versuchen und ruft reset", async () => {
    const reset = vi.fn();
    await mount(<Fehlergrenze error={new Error("boom")} reset={reset} />);
    await clickElement(query("[data-testid='lb-fehler-erneut']"));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(query("[data-testid='lb-fehler-erneut']").textContent).toBe(FEHLER_ERNEUT);
  });

  /**
   * §11.7: JEDER gestaltete Zustand traegt einen benannten Weg zurueck. `/` und
   * NICHT der Suite-Host: unter dem Host-Rewrite fuehrt der relative Pfad an den
   * Anfang GENAU DES Moduls, auf dem man gerade steht — und der ist das Gate
   * (Entscheidung 15, §3.6.6). Ein absoluter Link koennte das nicht zugleich.
   */
  it("fuehrt relativ zurueck an den Modulanfang", async () => {
    await mount(<Fehlergrenze error={new Error("boom")} reset={() => {}} />);
    const weg = query("[data-testid='lb-fehler-zurueck']");
    expect(weg.getAttribute("href")).toBe("/");
    expect(weg.textContent).toBe(FEHLER_ZURUECK);
  });

  it("zeigt keinen Stack und keine digest-Kennung", async () => {
    const e = Object.assign(new Error("boom"), { digest: "1234567890" });
    await mount(<Fehlergrenze error={e} reset={() => {}} />);
    expect(document.body.textContent).not.toContain("1234567890");
    expect(exists("pre")).toBe(false);
  });

  /**
   * FALLE 7 — und sie ist hier besonders naheliegend: ein Warndreieck in einer
   * Fehlergrenze ist genau die Stelle, an der man reflexhaft ein Icon
   * importiert. Der Fehler entstuende BEIM IMPORT, nicht beim Rendern, und
   * "use client" behebt ihn nicht, es macht ihn still (HTTP 200 mit leerer Map
   * und still falschem Icon). `next/dynamic` mit `ssr:false` ist keine Abhilfe.
   */
  it("importiert kein Icon-Paket", () => {
    // ohneKommentare(): die Datei erklaert in ihrem eigenen Kopfkommentar
    // woertlich, warum sie das NICHT tut — ein Rohtext-Scan traefe genau
    // diesen Satz.
    const quelle = ohneKommentare(readFileSync(join(__dirname, "error.tsx"), "utf8"));
    expect(quelle).not.toContain("@ant-design/icons");
    expect(quelle).not.toContain("lucide-react");
  });

  /**
   * DIE ANMUTUNGSENTSCHEIDUNG (J7): kein antd. Die Grenze faengt BEIDE Aeste des
   * Moduls — den bewusst antd-freien Helfer-Weg (Entscheidung 28, §7.1) und die
   * antd-Verwaltung (§6). antd hier zoege die Verwaltungsanmutung in den
   * Helfer-Zweig; verwaltung.module.css zoege zusaetzlich --lb-* dorthin.
   * Vorbild ist src/app/not-found.tsx: eigenes Markup, eigene Modul-CSS-Datei,
   * eigene --xx-*-Variablen (dort --nf-*).
   */
  it("benutzt kein antd", () => {
    const quelle = ohneKommentare(readFileSync(join(__dirname, "error.tsx"), "utf8"));
    expect(quelle).not.toMatch(/from\s+["']antd["']/);
  });

  /** Next verlangt "use client" fuer jede Fehlergrenze, und `reset` ist eine
   *  Prop, die nur ein Client-Modul annehmen kann. */
  it("traegt use client in Zeile 1", () => {
    const erste = readFileSync(join(__dirname, "error.tsx"), "utf8").split("\n")[0].trim();
    expect(erste).toMatch(/^["']use client["'];?$/);
  });

  /**
   * ENTSCHEIDUNG 36 (b) IST VERWORFEN: es gibt KEINE m/lagerbuch/not-found.tsx.
   * Die verbleibenden notFound()-Wuerfe sind Riegel, und fuer die ist die
   * Suite-404 die richtige und bereits gehaertete Form — ihr zweiter Absatz ist
   * woertlich fuer den Fall „darfst du nicht sehen" geschrieben.
   */
  it("legt weder not-found.tsx noch global-error.tsx an", () => {
    const eintraege = readdirSync(__dirname);
    expect(eintraege).not.toContain("not-found.tsx");
    expect(eintraege).not.toContain("global-error.tsx");
    // Auch an der WURZEL gibt es keine Ladegrenze: `/verwaltung` selbst ist
    // kein Detailaufruf, und eine Grenze ueber dem ganzen Modul legte sich auch
    // ueber die Helferflaechen (der Fall unten zaehlt die erlaubten Orte ab).
    expect(eintraege).not.toContain("loading.tsx");
  });

  /**
   * ⛔ DIE ENTSCHEIDUNG GEGEN `loading.tsx` IST AM 19.09.2026 GEFALLEN (DRK-201,
   * Betreiberentscheidung) — UND DIESER FALL IST NICHT GESTRICHEN, SONDERN
   * UMGEDREHT. Hier stand „loading.tsx irgendwo unter m/lagerbuch/ -> []", mit
   * der Begruendung: „alle Einstiegsseiten sind `force-dynamic`; jede Navigation
   * wartet in BEIDEN WELTEN auf denselben Server-Rundlauf. Eine Ladegrenze
   * kuerzte nichts ab, sondern erzeugte eine zweite Anmutung."
   *
   * ⚠️ DER ERSTE HALBSATZ GILT NUR IN EINER DER BEIDEN WELTEN. Vorabladen
   * findet ausschliesslich in PRODUKTION statt; dort wird eine dynamische Route
   * mit `loading.tsx` partiell vorabgeladen und die Adresse wechselt SOFORT.
   * Ohne sie bekommt der Anwender bis zur fertigen Seite gar nichts — keine
   * Adresse, keinen Ladezustand, keine Rueckmeldung.
   *
   * ⛔ EINE LISTE UND KEIN FREIBRIEF, und das ist der ganze Grund, warum der
   * Fall bleibt: „nicht mehr verboten" waere die Einladung, die naechste
   * Ladegrenze irgendwohin zu legen. Erlaubt sind GENAU die sechs dynamischen
   * Detailrouten. Eine `loading.tsx` ueber einer LISTE waere etwas anderes —
   * dort steht kein Einzelobjekt, auf das jemand geklickt hat, und die zweite
   * Anmutung haette dann tatsaechlich keinen Gegenwert.
   *
   * ⚠️ `toEqual` AUF DER SORTIERTEN LISTE, nicht `toContain` je Eintrag: nur so
   * faellt auch eine ZUSAETZLICHE Datei auf. Mit sieben Einzelpruefungen waere
   * eine achte still erlaubt — genau die Deckungsluecke, die die alte Fassung
   * dieses Falls an sich selbst hatte (ein Verzeichnis statt des Baums).
   *
   * ⚠️ DIE LISTE STAND ZUERST AUF SECHS, UND SIE WAR UNVOLLSTAENDIG
   * (Codex-Review zu PR #210, P2): `inventur/verlauf/[id]` liegt eine Ebene
   * tiefer als die anderen und fiel beim Aufzaehlen von Hand heraus. Der Scan
   * liest den Baum — die LISTE war der Fehler, nicht der Scan.
   *
   * ⚠️ `bz/[id]/kontrolle` braucht KEINE eigene: eine `loading.tsx` deckt
   * ihr Segment UND alles darunter, und `bz/[id]/loading.tsx` steht darueber.
   */
  it("erlaubt eine Ladegrenze GENAU auf den acht Detailrouten", () => {
    const gefunden: string[] = [];
    (function suche(dir: string): void {
      for (const eintrag of readdirSync(dir)) {
        const pfad = join(dir, eintrag);
        if (statSync(pfad).isDirectory()) suche(pfad);
        else if (eintrag === "loading.tsx") gefunden.push(relative(__dirname, pfad));
      }
    })(__dirname);

    expect(
      gefunden.sort(),
      "Eine Ladegrenze gehoert auf eine dynamische DETAILroute, nicht auf eine Liste "
        + "(DRK-201). Kommt eine neue Detailroute dazu, gehoert sie in diese Liste.",
    ).toEqual([
      "verwaltung/(arbeit)/bz/[id]/loading.tsx",
      "verwaltung/(arbeit)/checks/[id]/loading.tsx",
      // IDA-441: ein Fachplan.
      "verwaltung/(arbeit)/fachplaene/[id]/loading.tsx",
      "verwaltung/(arbeit)/fahrzeuge/[id]/loading.tsx",
      "verwaltung/(arbeit)/geraete/[id]/loading.tsx",
      "verwaltung/(arbeit)/inventur/verlauf/[id]/loading.tsx",
      "verwaltung/(arbeit)/sauerstoff/[id]/loading.tsx",
      "verwaltung/(arbeit)/vorlagen/[id]/loading.tsx",
    ]);
  });

  /**
   * ⛔ OHNE DAS LAYOUT DANEBEN IST DER 404 EIN 200 (Falle 23, `CLAUDE.md`;
   * DRK-480). Unter der Grenze ist der Status schon gesendet, wenn die Seite
   * `notFound()` ruft — gemessen gegen `build`/`start`: unbekanntes Geraet und
   * unbekanntes Fahrzeug je 200. Das `layout.tsx` desselben Segments rendert
   * oberhalb der Grenze und prueft dort. Ein Quelltext-Scan, weil nur
   * `build`/`start` oder ein e2e-Lauf den Status sieht (e2e:
   * `lagerbuch-verwaltung.spec.ts`, „Detailrouten …").
   *
   * ⚠️ DER ANDERE PREIS IST BEWUSST HINGENOMMEN (DRK-480, 27.09.2026): ohne
   * JavaScript bleiben diese sieben Seiten beim Ladezustand stehen
   * (`core/shell/SeiteLaedt.tsx`). Die Verwaltung ist eine Arbeitsflaeche fuer
   * angemeldete Admins, und jede Handlung auf ihr — Formular, Umschalter,
   * Dialog — ist ohnehin eine Client-Insel. Dieselbe Abwaegung wie beim
   * feedback-Cockpit (DRK-424). Die Helferflaechen tragen keine Grenze; der
   * Fall darueber haelt das fest.
   */
  it("prueft neben jeder Ladegrenze im Layout, ob es das Objekt gibt", () => {
    // Den Baum lesen, nicht die Liste darueber abschreiben — dieselbe Lehre
    // wie beim Verlauf, der beim Aufzaehlen von Hand herausfiel.
    const segmente: string[] = [];
    (function suche(dir: string): void {
      for (const eintrag of readdirSync(dir)) {
        const pfad = join(dir, eintrag);
        if (statSync(pfad).isDirectory()) suche(pfad);
        else if (eintrag === "loading.tsx") segmente.push(dir);
      }
    })(__dirname);

    expect(segmente).toHaveLength(8);
    for (const segment of segmente) {
      const pfad = join(segment, "layout.tsx");
      const quelle = ohneKommentare(readFileSync(pfad, "utf8"));
      expect(quelle, pfad).toMatch(/detailVorhanden\(getDb\(\), "[a-z]+", id\)/);
      expect(quelle, pfad).toMatch(/notFound\(\)/);
    }
  });
});
