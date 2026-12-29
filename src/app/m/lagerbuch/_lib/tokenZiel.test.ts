import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { nanoid, urlAlphabet } from "nanoid";
import { tokenZielPfad, fahrzeugBindungAus } from "./tokenZiel";
import { sanitizeReturnTo } from "./returnTo";

/**
 * DEN PFAD SO LESEN, WIE DER BROWSER IHN LIEST — DRK-394. Ueber `URL`, nicht per
 * `slice` ab dem ersten `?`: nur so faellt ein `#` in der Id als FRAGMENT auf,
 * das beim Server nie ankommt. Die Basis ist beliebig, der Pfad ist lokal.
 */
const wieDerBrowser = (pfad: string) => new URL(pfad, "https://lagerbuch.example.org");

/** Ids, die ein importierter Bestand tragen KOENNTE — `lagerorte.id` und `artikel.id` nehmen jeden Text. */
const TRENNZEICHEN_IDS = ["rtw#1", "a&x=1", "a?b", "100%", "rtw 1", "a+b", "a%2Fb", "a/b", "a:b", "rtw#1&fz=ktw-9"];

describe("tokenZielPfad — wohin ein eingeloester Code fuehrt", () => {
  it("fuehrt einen Artikel-Code aufs Artikel-Detail", () => {
    expect(tokenZielPfad("artikel", "art-1")).toBe("/a/art-1");
  });

  it("fuehrt einen Fahrzeug-Code in den Check, mit Vorauswahl", () => {
    expect(tokenZielPfad("fahrzeug", "rtw-1")).toBe("/helfer/fahrzeug?fz=rtw-1");
  });

  it("faellt ohne Ziel auf die allgemeine Artikel-Liste", () => {
    expect(tokenZielPfad(null, null)).toBe("/helfer");
    expect(tokenZielPfad(undefined, undefined)).toBe("/helfer");
  });

  it("faellt bei UNVOLLSTAENDIGEM Ziel zurueck, statt einen kaputten Pfad zu bauen", () => {
    // Beide Halbformen kommen aus derselben Tabelle: `zielTyp` und `zielId` sind
    // je fuer sich nullbar, und `createToken` erzwingt die Vollstaendigkeit nur
    // im Formular. Ein `/a/undefined` waere ein 404 statt einer Landung.
    expect(tokenZielPfad("artikel", null)).toBe("/helfer");
    expect(tokenZielPfad(null, "art-1")).toBe("/helfer");
    expect(tokenZielPfad("fahrzeug", "")).toBe("/helfer");
  });

  it("weist einen unbekannten Zieltyp auf die Liste", () => {
    expect(tokenZielPfad("lagerort", "x")).toBe("/helfer");
  });

  it("liefert IMMER etwas, das sanitizeReturnTo durchlaesst", () => {
    // Die Zusage, die die beiden Dateien aneinander bindet: der Rueckgabewert
    // ist ein lokaler Pfad und damit kompatibel mit dem Open-Redirect-Schutz.
    // Ohne sie koennte der Handler ein Ziel bauen, das seine eigene Pruefung
    // spaeter verwirft — und die Helferin landete am Gate statt am Kaertchenziel.
    for (const [typ, id] of [["artikel", "a"], ["fahrzeug", "f"], [null, null]] as const) {
      expect(sanitizeReturnTo(tokenZielPfad(typ, id))).toBe(tokenZielPfad(typ, id));
    }
    // DRK-394: auch fuer eine Id mit `:` — roh eingesetzt verwarf der Schutz sie.
    for (const id of TRENNZEICHEN_IDS) {
      expect(sanitizeReturnTo(tokenZielPfad("artikel", id)), id).toBe(tokenZielPfad("artikel", id));
      expect(sanitizeReturnTo(tokenZielPfad("fahrzeug", id)), id).toBe(tokenZielPfad("fahrzeug", id));
    }
  });
});

describe("tokenZielPfad — eine Id mit URL-Trennzeichen kommt VOLLSTAENDIG an (DRK-394)", () => {
  it("die Lesart faengt den Riss ueberhaupt — Gegenprobe am alten, rohen Pfad", () => {
    // Ohne diese Zeile waere der Test darunter womoeglich blind: roh eingesetzt
    // sieht der Server von `rtw#1` nur `rtw`, und genau das muss die Lesart zeigen.
    const roh = wieDerBrowser("/helfer/check?fz=rtw#1");
    expect(roh.searchParams.get("fz")).toBe("rtw");
    expect(roh.hash).toBe("#1");
  });

  it("der Artikel-Zweig traegt die ganze Id in EINEM Pfadsegment", () => {
    for (const id of TRENNZEICHEN_IDS) {
      const url = wieDerBrowser(tokenZielPfad("artikel", id));
      const segmente = url.pathname.split("/");
      expect(segmente, id).toHaveLength(3);
      expect(segmente[1], id).toBe("a");
      expect(decodeURIComponent(segmente[2]), id).toBe(id);
      expect(url.search, id).toBe("");
      expect(url.hash, id).toBe("");
    }
  });

  it("der Fahrzeug-Zweig traegt die ganze Id als GENAU EIN `fz`", () => {
    for (const id of TRENNZEICHEN_IDS) {
      const url = wieDerBrowser(tokenZielPfad("fahrzeug", id));
      expect(url.pathname, id).toBe("/helfer/fahrzeug");
      expect(url.searchParams.getAll("fz"), id).toEqual([id]);
      expect([...url.searchParams.keys()], id).toEqual(["fz"]);
      expect(url.hash, id).toBe("");
    }
  });

  /**
   * DIE ZUSAGE, DIE DIE AUFGEHOBENE ZEICHENGLEICHHEIT ERSETZT. Die Alt-Anwendung
   * vergibt jede Artikel- und Fahrzeug-Id ueber `nanoid()`, der Handlager heisst
   * `handlager` — fuer all diese Ids ist der Landepfad Zeichen fuer Zeichen der,
   * den die Alt-Fassung roh gebaut hat. Bestehende Etiketten und Kaertchen
   * landen also genau wie vorher.
   */
  it("fuer jede Id der Alt-Anwendung ist der Pfad ZEICHENGLEICH mit dem rohen", () => {
    const ids = [urlAlphabet, "handlager", ...Array.from({ length: 50 }, () => nanoid())];
    for (const id of ids) {
      expect(tokenZielPfad("artikel", id)).toBe(`/a/${id}`);
      expect(tokenZielPfad("fahrzeug", id)).toBe(`/helfer/fahrzeug?fz=${id}`);
    }
    expect(ids).toHaveLength(52);
  });
});

describe("fahrzeugBindungAus — woran ein gescanntes Kaertchen haengt (DRK-302)", () => {
  it("gibt die Fahrzeug-Id eines Fahrzeug-Kaertchens zurueck", () => {
    expect(fahrzeugBindungAus("fahrzeug", "rtw-1")).toBe("rtw-1");
  });

  it("bindet ein Artikel-Kaertchen und ein zielloses an KEIN Fahrzeug", () => {
    // Beide sind gueltige Kaertchen — sie fuehren nur nicht in ein Fahrzeug.
    // Waeren sie gebunden, saehe die Helferin nach dem Regaletikett-Scan
    // ploetzlich gar kein Fahrzeug mehr zur Auswahl.
    expect(fahrzeugBindungAus("artikel", "art-1")).toBeNull();
    expect(fahrzeugBindungAus(null, null)).toBeNull();
    expect(fahrzeugBindungAus(undefined, undefined)).toBeNull();
    expect(fahrzeugBindungAus("lagerort", "x")).toBeNull();
  });

  it("verlangt BEIDE Halbformen — eine halbe Zeile bindet nicht", () => {
    // `zielTyp` und `zielId` sind je fuer sich nullbar (`_db/schema.ts`), und
    // ein Alt-Import kann eine halbe Zeile tragen. Ohne diese Pruefung waere die
    // Bindung die leere Zeichenkette: die Check-Seite faende dafuer kein
    // Fahrzeug und zeigte einem gueltigen Kaertchen gar nichts mehr.
    expect(fahrzeugBindungAus("fahrzeug", null)).toBeNull();
    expect(fahrzeugBindungAus("fahrzeug", "")).toBeNull();
    expect(fahrzeugBindungAus(null, "rtw-1")).toBeNull();
  });

  it("beantwortet DIESELBE Frage wie der Landepfad — fuer jede Halbform", () => {
    /*
     * DIE ZUSAGE, DIE DIE BEIDEN ANEINANDER BINDET (DRK-302). Landung nach dem
     * Scan und Begrenzung des Einstiegs muessen dasselbe Fahrzeug meinen.
     * Liefen sie auseinander, landete die Helferin per `?fz=` auf Fahrzeug A und
     * die Seite zeigte ihr B — ein Check, der im Journal am falschen Fahrzeug
     * haengt, und niemand sieht es der URL an.
     */
    const faelle = [
      ["fahrzeug", "rtw-1"], ["fahrzeug", null], ["fahrzeug", ""],
      ["artikel", "art-1"], [null, null], ["lagerort", "x"],
    ] as const;
    let geprueft = 0;
    for (const [typ, id] of faelle) {
      const bindung = fahrzeugBindungAus(typ, id);
      const pfad = tokenZielPfad(typ, id);
      expect(pfad.startsWith("/helfer/fahrzeug?fz="), `${typ}/${id}`).toBe(bindung !== null);
      if (bindung !== null) expect(pfad).toBe(`/helfer/fahrzeug?fz=${bindung}`);
      geprueft += 1;
    }
    // Regel 2: eine Schleife ohne Durchlauf fuehrt null Zusicherungen aus.
    expect(geprueft).toBe(faelle.length);
  });
});

/* ------------------------------------------------------------------------- */

const MODUL = join(process.cwd(), "src/app/m/lagerbuch");

function quelldateien(verzeichnis: string): string[] {
  return readdirSync(verzeichnis).flatMap((name) => {
    const pfad = join(verzeichnis, name);
    if (statSync(pfad).isDirectory()) return quelldateien(pfad);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [pfad] : [];
  });
}

/**
 * Eine Einsetzung als Segment hinter `/a/`, `/o/`, `/auffuellen/` oder dem
 * Pfadstamm der Artikelsuche, oder als Wert hinter `fz=` — jeweils ohne
 * `encodeURIComponent`. `URLSearchParams` und `tokenZielPfad` trifft das nicht.
 */
const ROHE_HELFER_ID = /(\/(a|o|auffuellen)\/|\$\{basis\}\/|fz=)\$\{(?!encodeURIComponent\()/;

describe("Helfer-Pfade — der Waechter gegen die naechste rohe Zeile (DRK-493)", () => {
  /**
   * DRK-394, DRK-477 und DRK-493 haben dasselbe Muster an drei Stellen
   * ausgeraeumt. Kommentarzeilen zaehlen nicht (sie zitieren die alte Form);
   * `seedLokal.ts` druckt feste Konstanten auf die Konsole und ist keine Adresse,
   * der jemand folgt.
   */
  it("kein Quelltext im Modul setzt eine Id roh in einen Helfer-Pfad", () => {
    const funde = quelldateien(MODUL).filter((d) => !d.endsWith("seedLokal.ts")).flatMap((datei) =>
      readFileSync(datei, "utf8").split("\n").flatMap((zeile, i) =>
        !/^\s*(\*|\/\/|\/\*)/.test(zeile) && ROHE_HELFER_ID.test(zeile)
          ? [`${relative(MODUL, datei)}:${i + 1}  ${zeile.trim()}`] : []));
    expect(funde).toEqual([]);
  });

  it("die Suche findet die alte Form ueberhaupt — Gegenprobe", () => {
    expect(ROHE_HELFER_ID.test("href={`${basis}/${a.id}`}")).toBe(true);
    expect(ROHE_HELFER_ID.test("encodeURIComponent(`/o/${ortId}`)")).toBe(true);
    expect(ROHE_HELFER_ID.test("encodeURIComponent(`/helfer/box?fz=${einheit.id}`)")).toBe(true);
    expect(ROHE_HELFER_ID.test("encodeURIComponent(`/o/${encodeURIComponent(ortId)}`)")).toBe(false);
    expect(ROHE_HELFER_ID.test("`/helfer/check?fz=${encodeURIComponent(fahrzeug.id)}`")).toBe(false);
  });
});
