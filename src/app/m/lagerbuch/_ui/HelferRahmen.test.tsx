// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";
import {
  mount, hydrate, unmount, query, queryAll, exists, submitForm, click,
} from "@/app/m/qr/_lib/test-dom";

/**
 * `_actions/sitzung.ts` ist ein `"use server"`-Modul: es zieht `next/headers`,
 * `getDb()` und den Gate-Riegel nach. Ein Import davon oeffnete im Test eine
 * echte Datenbank. Der Rahmen braucht die Aktion nur als REFERENZ fuer
 * `<form action={…}>` — was sie tut, gehoert T74.
 */
const beendenMock = vi.hoisted(() => vi.fn());
vi.mock("../_actions/sitzung", () => ({ beenden: beendenMock }));

import { HelferRahmen } from "./HelferRahmen";
import { useOffenerVorgang } from "./offenerVorgang";
import { VOLLE_REICHWEITE, type Bereich } from "../_lib/helferBereich";

const QUELLE = "src/app/m/lagerbuch/_ui/HelferRahmen.tsx";
const STYLESHEET = "src/app/m/lagerbuch/_ui/helfer.module.css";
/** 17:00 UTC → 19:00 in Europe/Berlin (Sommerzeit). */
const LAEUFT_AB = new Date("2026-08-04T17:00:00.000Z");

/**
 * Kopie von `ohneKommentare()` aus `_lib/bauform.test.ts:84-104` (Regel 1 der
 * Regeldatei fuer Teil 4, Nachtrag N-5) — zeichengleich aus der QUELLE
 * uebernommen, nicht aus einer der Geschwisterkopien.
 *
 * ⚠️ OHNE SIE SIND DREI DER SCANS UNTEN AUF IHRER EIGENEN BEGRUENDUNG ROT.
 * `HelferRahmen.tsx` traegt in seinem Kopfkommentar woertlich „KEIN
 * "use client"", „`pathname.startsWith("/helfer/check")`" und „`usePathname()`"
 * — genau die Zeichenfolgen, die die Scans verbieten. Das sind die Saetze, die
 * der Plan konserviert haben will; die naheliegende „Reparatur" waere, sie zu
 * loeschen. `bauform.test.ts` exportiert die Funktion nicht, und dies ist ein
 * anderer Testkoerper — deshalb die lokale Kopie, genau wie `_lib/pwaIcons.test.ts`
 * (T65), `_lib/schreibpfade/tokenEinloesung.test.ts` (T66), `_ui/Restzeit.test.tsx`
 * (T67) und `_ui/rahmen.test.tsx` (T73) es halten.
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

/** Jeder Klassenname, den die Quelldatei als `s.name` aus dem Stylesheet zieht. */
function genutzteKlassen(pfad: string): string[] {
  const treffer = ohneKommentare(readFileSync(pfad, "utf8")).matchAll(/\bs\.([A-Za-z][A-Za-z0-9_]*)/g);
  return [...new Set([...treffer].map((m) => m[1]!))];
}

/** Jeder Klassenname, den `helfer.module.css` tatsaechlich DEKLARIERT. */
function deklarierteKlassen(): Set<string> {
  let css = ohneKommentare(readFileSync(STYLESHEET, "utf8"));
  // Erst die Regelkoerper leeren, damit `1.5px` oder `.07em` nicht als Selektor
  // gelesen werden. Wiederholt, weil `@media { … { … } }` genestet ist.
  for (let i = 0; i < 5; i++) css = css.replace(/\{[^{}]*\}/g, " ");
  const namen = new Set<string>();
  for (const m of css.matchAll(/(?:^|[\s,>+~(])\.([A-Za-z][A-Za-z0-9_-]*)/gm)) namen.add(m[1]!);
  return namen;
}

/** Das serverseitig gerenderte HTML — VOR jedem `useEffect`. */
function serverBaum(html: string): HTMLElement {
  const traeger = document.createElement("div");
  traeger.innerHTML = html;
  return traeger;
}

afterEach(async () => {
  await unmount();
  beendenMock.mockClear();
  // Dieselbe Reihenfolge wie `_ui/Restzeit.test.tsx:44-47` (erst abraeumen, dann
  // die Uhr zurueckgeben): die beiden Grenztests der Schwelle frieren die Zeit
  // ein, und ohne diese Zeile liefe jeder FOLGENDE Test der Datei auf einer
  // stehengebliebenen Uhr weiter.
  vi.useRealTimers();
});

describe("HelferRahmen — die Aktivmarkierung kommt als PROP (Falle 63)", () => {
  it("`aktiv=\"entnahme\"` setzt `aria-current=\"page\"` GENAU EINMAL, am Entnahme-Tab", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="Zugangscode · RTW 1" laeuftAb={LAEUFT_AB}>
        <p>Inhalt</p>
      </HelferRahmen>,
    );
    const aktive = queryAll("[data-testid='lb-tableiste'] a[aria-current='page']");
    expect(aktive.length).toBe(1);
    expect(aktive[0]!.textContent).toContain("Entnahme");
  });

  it("`aktiv=\"check\"` setzt sie am Check-Tab", async () => {
    // ⚠️ DIESER TEST IST KEINE KOPIE DES VORIGEN (Regel 4). Er allein haelt den
    // Fall, den Falle 63 im Betrieb traf: eine fest auf „Entnahme" verdrahtete
    // Markierung — oder eine aus `pathname.startsWith(…)` abgeleitete, die auf
    // dem zweiten Weg (`/m/lagerbuch/helfer/check`) dauerhaft „Entnahme"
    // markierte — laesst den vorigen Test GRUEN und faellt nur hier.
    // Per Mutation belegt (Bericht, Mutation A).
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p>Inhalt</p>
      </HelferRahmen>,
    );
    const aktive = queryAll("[data-testid='lb-tableiste'] a[aria-current='page']");
    expect(aktive.length).toBe(1);
    expect(aktive[0]!.textContent).toContain("Check");
  });

  it("die drei `href` sind AEUSSERE Pfade", async () => {
    // Innere (/m/lagerbuch/helfer/check) waeren die naheliegende und falsche
    // Vereinheitlichung mit Falle 49 — sie wuerden auf dem aeusseren Host
    // DOPPELT praefixiert.
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    const links = queryAll<HTMLAnchorElement>("[data-testid='lb-tableiste'] a");
    // DRK-314: der dritte Reiter ist die Entnahmebox, und er steht in der MITTE
    // — die beiden Buchungsrichtungen (aus dem Regal nehmen, in die Kiste
    // legen) nebeneinander, der Check als eigener Vorgang daneben.
    // IDA-298: „Mangel" steht immer zuletzt.
    expect(links.map((a) => a.getAttribute("href")))
      .toEqual(["/helfer", "/helfer/box", "/helfer/check", "/helfer/mangel"]);
  });

  it("auf dem Host der Fahrzeugverwaltung führen Reiter und Ausstieg zurück ins Lagerbuch (IDA-534)", async () => {
    await mount(
      <HelferRahmen aktiv="mangel" basis="https://lager.example.org" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={null}><p /></HelferRahmen>,
    );
    const ziele = queryAll<HTMLAnchorElement>("a").map((a) => a.getAttribute("href"));
    expect(ziele).toContain("https://lager.example.org/verwaltung");
    expect(ziele.filter((z) => !z?.startsWith("https://lager.example.org/"))).toEqual([]);
  });

  it("die CSS-Klasse folgt aus `aria-current`, nicht umgekehrt (§7.8.2 Punkt 4)", async () => {
    // Damit prueft der E2E dieselbe Sache, die die Bildschirmleserin hoert.
    //
    // ⚠️ Der Plan prueft das mit `expect(q).not.toMatch(/className=\{[^}]*aktiv ===/)`
    // — einem Scan auf eine SCHREIBWEISE. Ein `const k = aktiv === "check" ? …`
    // eine Zeile hoeher liefe daran vorbei, und ein Verhaltenstest ist hier
    // moeglich: BEIDE Tabs tragen DIESELBE Klassenliste, der Unterschied liegt
    // allein im ARIA-Attribut. Per Mutation belegt (Bericht, Mutation C).
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    const links = queryAll<HTMLAnchorElement>("[data-testid='lb-tableiste'] a");
    expect(links.length).toBe(4);   // DRK-314: Entnahme, Box, Check; IDA-298: Mangel
    // Erst dass ueberhaupt eine Tab-Klasse dranhaengt — sonst waere die
    // Gleichheit LEERER Klassenlisten die ganze Zusage.
    for (const a of links) expect(a.className).toMatch(/tab/);
    // ALLE DREI tragen dieselbe Klassenliste; der Unterschied liegt allein im
    // ARIA-Attribut. Paarweise geprueft, damit ein dritter Reiter mit einer
    // eigenen Klasse nicht durchrutscht.
    for (const a of links) expect(a.className).toBe(links[0]!.className);
    // Und die Regel, aus der die Darstellung folgt, steht im Stylesheet.
    expect(readFileSync(STYLESHEET, "utf8")).toMatch(/\.tab\[aria-current="page"\]/);
  });

  it("die Tab-Leiste IST ein `<nav>` und traegt die zwei Merkmale aus E11 (Teil 6, T171)", async () => {
    // ⚠️ §2 Punkt 3 verbietet dem Wortlaut nach jedes `nav` fuer `/helfer/*`.
    // Der Folgesatz begrenzt das erkennbar auf die SUITE-Navigation („Das
    // Modul-Wurzel-Layout traegt ausschliesslich `metadata.manifest` und
    // `{children}`"), und E11 verlangt `data-testid="lb-tableiste"` ausdruecklich
    // AM `<nav>`. Wer den Constraint woertlich nimmt und ein `<div>` baut,
    // bricht E11 und T171 (Preflight-Scan, Befund 23).
    //
    // Geprueft wird am gerenderten Baum, nicht am Quelltext: der Plan scannt
    // `q.toContain('data-testid="lb-tableiste"')`, was auch dann gruen bliebe,
    // wenn die Zeichenfolge in einem toten Zweig oder an einem `<div>` staende.
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    const leiste = query("[data-testid='lb-tableiste']");
    expect(leiste.tagName).toBe("NAV");
    expect(leiste.getAttribute("aria-label")).toBe("Helfer-Bereiche");
    expect(queryAll("nav").length).toBe(1);
  });
});

describe("HelferRahmen — der Kopf", () => {
  it("zeigt das Sitzungsetikett auf der dafuer vorgesehenen Flaeche", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="Zugangscode · RTW 1" laeuftAb={LAEUFT_AB}>
        <p />
      </HelferRahmen>,
    );
    // `[class*='etikett']` und nicht nur `header`: ein CSS-Modul loest unter
    // Vitest zu `_etikett_<hash>` auf. Ohne die Klasse gaebe es die Zeile zwar,
    // aber ohne ihre Schriftgroesse und Farbe — und `header` allein saehe das
    // nicht.
    expect(query("header [class*='etikett']").textContent).toBe("Zugangscode · RTW 1");
  });

  it("IDA-446: zwei Zeilen — Marke oben, Sitzungskennung und Restzeit in EINER Zeile darunter", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="Zugangscode · RTW 1" laeuftAb={LAEUFT_AB}>
        <p />
      </HelferRahmen>,
    );
    const text = query("header > div");
    // Zwei Kinder, zwei Zeilen. Vorher waren es drei: Marke, Kennung, Restzeit je für sich.
    expect([...text.children].map((k) => k.className.match(/_(marke|kopfZeile)_/)?.[1])).toEqual(["marke", "kopfZeile"]);
    const zeile = text.children[1];
    expect(zeile.querySelector("[class*='etikett']")!.textContent).toBe("Zugangscode · RTW 1");
    expect(zeile.querySelector("[data-rolle='restzeit']")).not.toBeNull();
  });

  it("rendert die Restzeit-Insel mit der SERVER-Uhrzeit", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    // `uhrzeit()` aus `_lib/zeit.ts` rechnet in Europe/Berlin: 17:00 UTC → 19:00.
    // Eine im Rahmen selbst gebaute Zeit (`toISOString().slice(11,16)`) ergaebe
    // „17:00" — der Browser einer Helferin steht nicht zwingend auf Berlin.
    // Per Mutation belegt (Bericht, Mutation G).
    expect(query("[data-rolle='restzeit']").textContent).toContain("19:00");
  });

  it("rendert den Abmelden-Knopf als FORMULAR, nicht als Link — und er ruft die Aktion", async () => {
    // Ein Link waere vorlade- und prefetch-faehig. Ein Prefetch, der die
    // Sitzung beendet, ist genau die Sorte Fehler, die niemand reproduziert.
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    expect(exists("header form button[type='submit']")).toBe(true);
    // IDA-377: „Abmelden" statt „Beenden" — neben einem laufenden Check las es sich wie „Check beenden".
    expect(query("header form button").textContent).toContain("Abmelden");
    // Kein anderer Weg aus dem Kopf heraus: waere der Knopf zusaetzlich oder
    // stattdessen ein `<a href=…>`, blieben die zwei Zeilen darueber gruen.
    expect(exists("header a")).toBe(false);
    // Und das Formular haengt an der Aktion — ein `<form>` ohne `action` sieht
    // in beiden Zeilen darueber identisch aus und tut nichts.
    await submitForm("header form");
    expect(beendenMock).toHaveBeenCalledTimes(1);
  });

  it("IDA-377: bei offenem Check fragt „Abmelden“ nach, statt sofort abzumelden", async () => {
    function OffenerCheck() {
      useOffenerVorgang(true);
      return <p />;
    }
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <OffenerCheck />
      </HelferRahmen>,
    );
    await submitForm("header form");
    expect(beendenMock).not.toHaveBeenCalled();
    expect(exists("[data-rolle='abmelden-rueckfrage'] [role='alertdialog']")).toBe(true);

    // „Weiter prüfen" schließt die Frage, ohne abzumelden.
    await click("[data-rolle='abmelden-abbrechen']");
    expect(exists("[data-rolle='abmelden-rueckfrage']")).toBe(false);
    expect(beendenMock).not.toHaveBeenCalled();

    // Bestätigt geht das Formular ab.
    await submitForm("header form");
    await click("[data-rolle='abmelden-bestaetigen']");
    expect(beendenMock).toHaveBeenCalledTimes(1);

    // Die Bestätigung galt nur diesem Absenden: das nächste fragt wieder.
    expect(exists("[data-rolle='abmelden-rueckfrage']")).toBe(false);
    await submitForm("header form");
    expect(beendenMock).toHaveBeenCalledTimes(1);
    expect(exists("[data-rolle='abmelden-rueckfrage']")).toBe(true);
  });

  /**
   * DRK-305 — DER KONTO-KOPF. `laeuftAb: null` ist der einzige Unterscheider;
   * die Begruendung steht am Kopf der Quelldatei.
   */
  it("laeuftAb=null: KEINE Restzeit — eine Kontositzung laeuft nicht ab", async () => {
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="Angemeldet: A. Verwaltung" laeuftAb={null}>
        <p />
      </HelferRahmen>,
    );
    expect(exists("[data-rolle='restzeit']")).toBe(false);
    // Die Gegenprobe steht oben: mit einem Datum IST die Insel da. Ohne sie
    // waere diese Zeile auch dann gruen, wenn die Insel nie gerendert wuerde.
    expect(query("header [class*='etikett']").textContent).toBe("Angemeldet: A. Verwaltung");
  });

  it("laeuftAb=null: ein LINK in die Verwaltung statt des Beenden-Formulars", async () => {
    /*
     * ⚠️ `beenden` loescht das Kaertchen-Cookie, und hier gibt es keins. Der
     * Knopf saehe aus wie ein Knopf, liefe ins Leere und setzte die angemeldete
     * Person wortlos aufs Gate — wo sie einen Code eingeben soll, den sie nicht
     * hat. Genau deshalb wird hier auch geprueft, dass die Aktion NICHT haengt:
     * ein `<form action={beenden}>` mit anderer Beschriftung waere in einer
     * reinen Textpruefung unsichtbar.
     */
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={null}><p /></HelferRahmen>,
    );
    expect(exists("header form")).toBe(false);
    expect(beendenMock).not.toHaveBeenCalled();
    const weg = query("header a");
    expect(weg.getAttribute("href")).toBe("/verwaltung");
    expect(weg.textContent).toContain("Zur Verwaltung");
  });

  it("die Tab-Leiste bleibt in BEIDEN Herkuenften dieselbe", async () => {
    // Entnahme und Fahrzeug-Check sind fuer das Konto genauso erreichbar wie
    // fuer das Kaertchen — „mehr Freiheiten, nicht weniger" (DRK-305).
    await mount(
      <HelferRahmen aktiv="check" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={null}><p /></HelferRahmen>,
    );
    expect(queryAll("nav[data-testid='lb-tableiste'] a").map((a) => a.getAttribute("href")))
      .toEqual(["/helfer", "/helfer/box", "/helfer/check", "/helfer/mangel"]);
  });

  it("rendert die Kinder im `<main>`", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p data-rolle="kind">Inhalt</p>
      </HelferRahmen>,
    );
    expect(query("main [data-rolle='kind']").textContent).toBe("Inhalt");
  });
});

describe("HelferRahmen — die Warnschwelle rechnet der SERVER (§3.4.3 Punkt 1)", () => {
  /**
   * ⚠️ BEIDE TESTS PRUEFEN DAS SERVER-HTML, nicht den gemounteten Baum — und
   * genau darin liegt ihre Zusage. `Restzeit` rechnet in seinem `useEffect`
   * SOFORT nach (`pruefen()` vor dem Intervall); im gemounteten Baum haette ein
   * fest verdrahtetes `warntInitial={false}` deshalb dieselbe Anzeige ergeben
   * wie die richtige Rechnung, und der Test waere gruen geblieben.
   * `renderToString` fuehrt keinen Effekt aus — dort ist `warntInitial` die
   * EINZIGE Quelle. Der Startwert existiert genau dafuer: waere er falsch,
   * meldete Next einen Hydrations-Unterschied.
   *
   * Die beiden sind keine Kopien voneinander (Regel 4): der erste haelt allein
   * ein verdrahtetes `true`, der zweite allein ein verdrahtetes `false` — und
   * nur der zweite ist im DOM ueberhaupt nicht sichtbar.
   * Per Mutation belegt (Bericht, Mutationen F1 und F2).
   */
  it("weit vor Ablauf: das Server-HTML traegt KEINE Warnung", async () => {
    let html = "";
    await hydrate(
      <HelferRahmen
        aktiv="entnahme" reichweite={VOLLE_REICHWEITE}
        sitzungsetikett="X"
        laeuftAb={new Date(Date.now() + 6 * 3600_000)}
      >
        <p />
      </HelferRahmen>,
      (wirt) => { html = wirt.innerHTML; },
    );
    expect(serverBaum(html).querySelector("[data-rolle='restzeit']")).not.toBeNull();
    expect(serverBaum(html).querySelector("[data-rolle='restzeit-warnung']")).toBeNull();
  });

  it("innerhalb der 30 Minuten: das Server-HTML traegt die Warnung schon", async () => {
    let html = "";
    await hydrate(
      <HelferRahmen
        aktiv="entnahme" reichweite={VOLLE_REICHWEITE}
        sitzungsetikett="X"
        laeuftAb={new Date(Date.now() + 10 * 60_000)}
      >
        <p />
      </HelferRahmen>,
      (wirt) => { html = wirt.innerHTML; },
    );
    expect(serverBaum(html).querySelector("[data-rolle='restzeit-warnung']")).not.toBeNull();
  });

  /**
   * ⚠️ DIE ZWEI FOLGENDEN TESTS NAGELN DIE SCHWELLE SELBST FEST — die beiden
   * darueber tun das NICHT. Sie sagen nur: bei 6 h nicht, bei 10 min doch, und
   * halten damit allein das VORZEICHEN der Rechnung. Daraus folgt zwingend, dass
   * JEDER Schwellenwert im Intervall (11 min, 6 h) gruen bliebe — `60 * 60_000`
   * genauso wie `15 * 60_000` — und dass `<=` → `<` ebenfalls gruen bliebe.
   * Der Wert „30 Minuten" und die INKLUSIVE Semantik von „ab 30 Minuten"
   * (§3.4.3 Punkt 1) waeren damit fuer die SERVER-Kopie nirgends zugesichert.
   *
   * ⚠️ UND DAS WIEGT HIER SCHWERER ALS „Abdeckung koennte breiter sein": die
   * Zahl steht ABSICHTLICH zweimal da — der Import von `WARNSCHWELLE_MS` aus
   * `Restzeit.tsx` waere Falle 6 (siehe den Kommentar an `HelferRahmen.tsx:86-91`).
   * Die Client-Kopie ist in `_ui/Restzeit.test.tsx:130-143` exakt festgenagelt
   * (30:00 warnt, 30:01 noch nicht); fuer die Server-Kopie fehlte genau diese
   * Pruefung. Driftete eine der beiden auseinander, waere der Ausfall STILL UND
   * EINSEITIG: stuende der Server auf 60 min und der Client auf 30, rendert der
   * Server bei 45 min Restlaufzeit die Warnung, `useState(warntInitial)` startet
   * auf `true`, und `Restzeit.tsx:49` (`if (warnt) return`) verhindert jede
   * Nachkorrektur — die Warnung stuende dann ab 45 Minuten dauerhaft, in jeder
   * Sitzung. Diese zwei Tests sind das einzige, was darueber wacht.
   *
   * `vi.useFakeTimers()` + `vi.setSystemTime(…)`, weil die Schwelle auf die
   * SEKUNDE gepruepft wird: ohne eingefrorene Uhr laegen zwischen der Rechnung
   * des Tests und dem `new Date()` der Komponente (`HelferRahmen.tsx:68`) ein
   * paar Millisekunden, und der 30:00-Fall kippte zufaellig auf 29:59,999.
   * (Nachgemessen, dass Vitest 4 mit `vi.setSystemTime` auch `new Date()` faelscht
   * und nicht nur `Date.now()` — die Komponente ruft `new Date()`.)
   *
   * Die beiden sind KEINE Kopien voneinander (Regel 4); jeder haelt einen
   * anderen Fall allein:
   *   - auf der Schwelle (30:00) haelt allein `<=` und jeden Wert UNTER 30 min;
   *   - eine Sekunde darueber (30:01) haelt allein jeden Wert UEBER 30 min.
   * Per Mutation belegt (Bericht, Fix-Runde 1, Mutationen P1 und P2).
   */
  it("auf der Schwelle (genau 30:00) traegt das Server-HTML die Warnung — „ab 30 Minuten“ ist inklusiv", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-04T18:25:00.000Z"));
    let html = "";
    await hydrate(
      <HelferRahmen
        aktiv="entnahme" reichweite={VOLLE_REICHWEITE}
        sitzungsetikett="X"
        laeuftAb={new Date(Date.now() + 30 * 60_000)}
      >
        <p />
      </HelferRahmen>,
      (wirt) => { html = wirt.innerHTML; },
    );
    // Ueber `hydrate` und NICHT ueber `mount` — aus demselben Grund wie bei den
    // beiden Tests darueber: der Effekt der Insel rechnet sofort nach und ergaebe
    // im gemounteten Baum dieselbe Anzeige, ganz gleich was der Server entschied.
    expect(serverBaum(html).querySelector("[data-rolle='restzeit-warnung']")).not.toBeNull();
  });

  it("eine Sekunde darueber (30:01) traegt das Server-HTML sie noch NICHT", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-04T18:25:00.000Z"));
    let html = "";
    await hydrate(
      <HelferRahmen
        aktiv="entnahme" reichweite={VOLLE_REICHWEITE}
        sitzungsetikett="X"
        laeuftAb={new Date(Date.now() + 30 * 60_000 + 1_000)}
      >
        <p />
      </HelferRahmen>,
      (wirt) => { html = wirt.innerHTML; },
    );
    // Die Insel ist da — sonst waere die Zeile darunter auch an einem gar nicht
    // gerenderten Rahmen gruen.
    expect(serverBaum(html).querySelector("[data-rolle='restzeit']")).not.toBeNull();
    // Eine zu grosse Schwelle (60 min, 34 min …) wuerde hier schon warnen.
    expect(serverBaum(html).querySelector("[data-rolle='restzeit-warnung']")).toBeNull();
  });
});

describe("HelferRahmen — der Traeger und die Zeichen", () => {
  it("`.rahmen` umschliesst Streifen, Kopf, Inhalt UND Tab-Leiste (Falle 2)", async () => {
    // `.rahmen` ist der TRAEGER ALLER `--lb-`-Variablen (`helfer.module.css:20`).
    // Saesse eines der vier Teile ausserhalb, fiele jede `var(--lb-…)` darin
    // still auf `transparent` zurueck — gueltiges CSS, unsichtbarer Ausfall.
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p data-rolle="kind">Inhalt</p>
      </HelferRahmen>,
    );
    const rahmen = query("[class*='rahmen']");
    for (const sel of ["[data-rolle='lb-streifen']", "header", "main", "nav"]) {
      expect(rahmen.contains(query(sel)), `ausserhalb von .rahmen: ${sel}`).toBe(true);
    }
    expect(query("[data-rolle='lb-streifen']").className).toMatch(/streifen/);
  });

  it("jedes Zeichen ist ein lokales Inline-SVG, versteckt UND neben Text", async () => {
    // Querschnittsregel des ganzen Helfer-Wegs: kein Icon-Paket, und ein Zeichen
    // OHNE danebenstehenden Text waere ein Bedienelement, das ein `aria-label`
    // am Knopf braeuchte (die einzige festgeschriebene Ausnahme ist der
    // Taschenlampenschalter in `_ui/BarcodeScanner.tsx`, N-7).
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}><p /></HelferRahmen>,
    );
    const zeichen = queryAll("svg");
    // Ohne diese Zeile fuehrte ein leeres Trefferarray null Zusicherungen aus.
    expect(zeichen.length).toBe(5); // Beenden + drei Tabs (DRK-314) + Mangel (IDA-298)
    for (const svg of zeichen) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
      const traeger = svg.closest("a, button");
      expect(traeger, "ein Zeichen ausserhalb von Knopf und Link").not.toBeNull();
      expect(traeger!.textContent!.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("HelferRahmen — die drei Angaben sind PFLICHT-Props (§7.8.2, §3.4.3 Punkt 1)", () => {
  it("keine der drei ist optional — ein Aufruf ohne sie ist ein Typfehler", () => {
    // ⚠️ DIESE ZUSICHERUNG TRAEGT `pnpm typecheck`, NICHT VITEST. Wuerde eine der
    // drei optional (`laeuftAb?:`), waere die zugehoerige
    // `@ts-expect-error`-Direktive unbenutzt, und `tsc` meldet „Unused
    // '@ts-expect-error' directive" — der Bau bricht.
    //
    // Jedes der drei Objekte laesst GENAU EINE Angabe weg und traegt die
    // anderen drei: liesse eines zusaetzlich `children` weg, bliebe die
    // Direktive auch dann verbraucht, wenn die gepruefte Angabe optional wuerde
    // — und der Test traege nichts. Per Mutation belegt (Bericht, Mutation E).
    // ⚠️ SEIT DRK-417 TRAEGT JEDES DER OBJEKTE AUCH `reichweite`. Ohne diese
    // Ergaenzung waere jede der drei Direktiven schon durch das FEHLENDE
    // `reichweite` verbraucht — und der Test bliebe gruen, wenn `aktiv`,
    // `sitzungsetikett` oder `laeuftAb` optional wuerde. Genau die Mutation,
    // gegen die der Absatz darueber geschrieben ist, nur eine Angabe weiter.
    // @ts-expect-error `aktiv` ist ABSICHTLICH nicht optional (Falle 63).
    const ohneAktiv: ComponentProps<typeof HelferRahmen> = {
      reichweite: VOLLE_REICHWEITE, sitzungsetikett: "X", laeuftAb: LAEUFT_AB, children: null,
    };
    // @ts-expect-error `sitzungsetikett` ist ABSICHTLICH nicht optional (§7.8.2).
    const ohneEtikett: ComponentProps<typeof HelferRahmen> = {
      aktiv: "entnahme", reichweite: VOLLE_REICHWEITE, laeuftAb: LAEUFT_AB, children: null,
    };
    // @ts-expect-error `laeuftAb` ist ABSICHTLICH nicht optional (§3.4.3 Punkt 1).
    const ohneAblauf: ComponentProps<typeof HelferRahmen> = {
      aktiv: "entnahme", reichweite: VOLLE_REICHWEITE, sitzungsetikett: "X", children: null,
    };
    // @ts-expect-error `reichweite` ist ABSICHTLICH nicht optional (DRK-417).
    const ohneReichweite: ComponentProps<typeof HelferRahmen> = {
      aktiv: "entnahme", sitzungsetikett: "X", laeuftAb: LAEUFT_AB, children: null,
    };
    expect("aktiv" in ohneAktiv).toBe(false);
    expect("sitzungsetikett" in ohneEtikett).toBe(false);
    expect("laeuftAb" in ohneAblauf).toBe(false);
    expect("reichweite" in ohneReichweite).toBe(false);
  });
});

describe("HelferRahmen — Bauform", () => {
  it("ist eine Server Component ohne antd, ohne Icon-Paket", () => {
    // Gelesen wird OHNE Kommentare (Regel 1, Befund 1): der Kopfkommentar der
    // Datei traegt „KEIN "use client"" woertlich.
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).not.toMatch(/"use client"/);
    expect(q).not.toMatch(/from\s+"antd(\/|")|from\s+"@ant-design\/icons|lucide-react/);
  });

  it("benutzt KEIN `usePathname` und KEIN `startsWith`", () => {
    // Die zentrale Regel dieses Tasks. Ein Verhaltenstest dafuer gibt es nicht:
    // `usePathname()` haette im Test gar keinen Router, und ein
    // `startsWith`-Vergleich waere typkorrekt und am Bildschirm nicht als
    // kaputt erkennbar.
    // Gelesen wird OHNE Kommentare (Regel 1, Befund 1): der Kopfkommentar traegt
    // beide Zeichenfolgen woertlich in seiner Begruendung.
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).not.toMatch(/usePathname|startsWith/);
  });

  it("baut die Uhrzeit NICHT selbst — sie kommt aus `_lib/zeit.ts`", () => {
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).toMatch(/from "\.\.\/_lib\/zeit"/);
    expect(q).not.toMatch(/toLocaleTimeString|\bIntl\b/);
  });

  it("nennt nur Klassen, die `helfer.module.css` DEKLARIERT", () => {
    // ⚠️ Vite erzeugt fuer JEDEN Schluessel eines CSS-Moduls einen Namen, auch
    // fuer einen, den es nicht gibt — `s.gibtEsNicht` liefert unter Vitest
    // `"_gibtEsNicht_ef45c4"`, nicht `undefined`. Ein Tippfehler im
    // Klassennamen ist unter Vitest also strukturell unsichtbar, waehrend er im
    // Next-Build `undefined` ergibt und React still `class="undefined"`
    // rendert. Nur der Abgleich gegen das Stylesheet selbst faengt das.
    const deklariert = deklarierteKlassen();
    expect(deklariert.size, "leeres Stylesheet — der Scan waere leer-gruen").toBeGreaterThanOrEqual(50);
    const genutzt = genutzteKlassen(QUELLE);
    expect(genutzt.length, "keine einzige Klasse geprueft").toBeGreaterThanOrEqual(10);
    expect(genutzt.filter((k) => !deklariert.has(k))).toEqual([]);
  });
});

/**
 * DIE REITERLEISTE FOLGT DER REICHWEITE — DRK-417.
 *
 * ⚠️ JEDER REITER WIRD EINZELN GEPRUEFT, und das ist der Punkt: bis DRK-406
 * verschwanden Box und Check GEMEINSAM, weil beide an derselben Bedingung
 * hingen. Eine Zusicherung, die nur „Regal-Code sieht einen Reiter" und
 * „Altbestand sieht drei" misst, bliebe fuer die beiden neuen Faelle gruen,
 * egal was die Leiste tut — und genau die sind der Anlass des Tickets.
 */
describe("HelferRahmen — die Reiter haengen je an ihrem Bereich (DRK-417)", () => {
  async function hrefsFuer(reichweite: readonly Bereich[]): Promise<string[]> {
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={reichweite} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p />
      </HelferRahmen>,
    );
    return queryAll<HTMLAnchorElement>("[data-testid='lb-tableiste'] a")
      .map((a) => a.getAttribute("href")!);
  }

  it("Regal-Code: nur die Entnahme", async () => {
    expect(await hrefsFuer(["entnahme"])).toEqual(["/helfer", "/helfer/mangel"]);
  });

  /**
   * ⚠️ BOX UND CHECK, UND DIE REIHENFOLGE BLEIBT DIE DER LEISTE. Sie
   * rutschen nicht an den Anfang, nur weil die Entnahme fehlt — die Leiste
   * teilt sich per `flex: 1` auf, und zwei Reiter, die je nach Karte an
   * anderer Stelle stehen, sind auf einem Telefon in der Hand die Sorte
   * Bedienung, bei der man sich vertippt.
   */
  it("Karte an der Einheit: Box und Check, keine Entnahme", async () => {
    expect(await hrefsFuer(["box", "check"])).toEqual(["/helfer/box", "/helfer/check", "/helfer/mangel"]);
  });

  it("Karte an der Entnahmebox: nur die Box", async () => {
    expect(await hrefsFuer(["box"])).toEqual(["/helfer/box", "/helfer/mangel"]);
  });

  it("voller Zugang: alle drei, in der Reihenfolge der Leiste", async () => {
    expect(await hrefsFuer(VOLLE_REICHWEITE))
      .toEqual(["/helfer", "/helfer/box", "/helfer/check", "/helfer/mangel"]);
  });

  /**
   * IDA-298 — „Mangel" haengt an KEINEM Bereich: melden darf jede Karte. Er steht immer zuletzt,
   * damit die anderen Reiter an ihrer Stelle bleiben, und traegt den Ort mit, wenn die Seite einen kennt.
   */
  it("Mangel steht an jeder Karte und traegt den vorbelegten Ort", async () => {
    await mount(
      <HelferRahmen aktiv="mangel" reichweite={["entnahme"]} sitzungsetikett="X" laeuftAb={LAEUFT_AB} mangelOrt="schrank 1">
        <p />
      </HelferRahmen>,
    );
    const mangel = query<HTMLAnchorElement>("[data-rolle='tab-mangel']");
    expect(mangel.getAttribute("href")).toBe("/helfer/mangel?ort=schrank%201");
    expect(mangel.getAttribute("aria-current")).toBe("page");
  });
});

/*
 * IDA-380 — Entnahme und Auffüllen sahen gleich aus („Artikel wählen") und buchen
 * entgegengesetzt. Der Titel nennt die Richtung; ohne `titel` steht keiner da
 * (Unterschritte), damit kein leeres `h1` im Baum hängt.
 */
describe("Seitentitel (IDA-380)", () => {
  it("zeigt den Titel als h1 im Inhalt, und ohne Titel keinen", async () => {
    await mount(
      <HelferRahmen aktiv="entnahme" titel="Entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p>Inhalt</p>
      </HelferRahmen>,
    );
    expect(query("main h1[data-rolle='schirm-titel']").textContent).toBe("Entnahme");
    await unmount();
    await mount(
      <HelferRahmen aktiv="entnahme" reichweite={VOLLE_REICHWEITE} sitzungsetikett="X" laeuftAb={LAEUFT_AB}>
        <p>Inhalt</p>
      </HelferRahmen>,
    );
    expect(exists("h1")).toBe(false);
  });

  it("der Auffüllrahmen trägt ihn genauso", async () => {
    const { AuffuellRahmen } = await import("./AuffuellRahmen");
    await mount(<AuffuellRahmen etikett="Angemeldet: Test" titel="Auffüllen"><p>Inhalt</p></AuffuellRahmen>);
    expect(query("main h1[data-rolle='schirm-titel']").textContent).toBe("Auffüllen");
  });

  it("Entnahme, Auffüllen und Check setzen ihren Titel", () => {
    expect(readFileSync("src/app/m/lagerbuch/helfer/page.tsx", "utf8")).toContain('titel="Entnahme"');
    expect(readFileSync("src/app/m/lagerbuch/auffuellen/page.tsx", "utf8")).toContain('titel="Auffüllen"');
    const check = readFileSync("src/app/m/lagerbuch/helfer/check/page.tsx", "utf8");
    expect(check.match(/<HelferRahmen\b[^>]*titel="Check"/g)).toHaveLength(check.match(/<HelferRahmen\b/g)!.length);
  });
});
