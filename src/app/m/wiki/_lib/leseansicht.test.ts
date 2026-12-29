import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { antwortKoepfeFuer, decideRoute } from "@/core/routing";
import { LESE_SCHRANKE, ladeLeseansicht, neueLeseSchranken, pruefeFreigabe, zaehleSeitenaufruf } from "./leseansicht";
import { ADMIN, IUK, GRUPPE } from "./testAkteure";
import { testDb } from "./testDb";
import {
  bereichAnlegen, bereichVerwalten, freigabeAusschalten, freigabeEinschalten, freigabeNeuErzeugen, seiteAnlegen, seiteLoeschen,
} from "./vorgaenge";

const T0 = Date.UTC(2026, 11, 28, 10);
const TAG = 86_400_000;
const IP = "203.0.113.9";

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk und Kommunikation", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  const drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  const kanaele = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "Rufgruppe TMO 1 für die Führung." });
  const akkus = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Akkus", inhalt: "Laden nach jedem Dienst.", elternId: kanaele.id });
  const fremd = seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "Aufstieg", inhalt: "TMO 1 nur für UAV." });
  const token = freigabeEinschalten(db, ADMIN, funk.id, 30, T0).freigabe.token!;
  return { db, funk, drohnen, kanaele, akkus, fremd, token };
}

describe("Freigabelink öffnen", () => {
  it("gültig: der Bereich mit einem Akteur nur für ihn", () => {
    const { db, funk, token } = aufbau();
    const f = pruefeFreigabe(db, token, IP, T0, neueLeseSchranken());
    expect(f?.akteur).toEqual({ art: "freigabe", bereichId: funk.id });
    expect(f?.bereich.name).toBe("Funk und Kommunikation");
  });

  it("falsch, abgeschaltet, abgelaufen, ersetzt: immer null", () => {
    const { db, funk, token } = aufbau();
    const s = neueLeseSchranken();
    expect(pruefeFreigabe(db, "x".repeat(24), IP, T0, s)).toBeNull();
    expect(pruefeFreigabe(db, "../etwas", IP, T0, s)).toBeNull();
    expect(pruefeFreigabe(db, token, IP, T0 + 31 * TAG, s)).toBeNull();
    freigabeAusschalten(db, ADMIN, funk.id, T0);
    expect(pruefeFreigabe(db, token, IP, T0, s)).toBeNull();
    const neu = freigabeNeuErzeugen(db, ADMIN, funk.id, null, T0).freigabe.token!;
    expect(pruefeFreigabe(db, token, IP, T0, s)).toBeNull();
    expect(pruefeFreigabe(db, neu, IP, T0, s)).not.toBeNull();
  });

  it("Notbremse: nach zu vielen Fehlversuchen auch ein gültiger Link null — nur für diese Adresse, und nicht für immer", () => {
    const { db, token } = aufbau();
    let jetzt = T0;
    const s = neueLeseSchranken(() => jetzt);
    for (let i = 0; i < LESE_SCHRANKE.fehlMax; i++) expect(pruefeFreigabe(db, `falsch${String(i).padStart(18, "0")}`, IP, T0, s)).toBeNull();
    expect(pruefeFreigabe(db, token, IP, T0, s)).toBeNull();
    expect(pruefeFreigabe(db, token, "198.51.100.4", T0, s)).not.toBeNull();
    jetzt += LESE_SCHRANKE.fehlFensterMs + 1;
    expect(pruefeFreigabe(db, token, IP, T0, s)).not.toBeNull();
  });

  it("zählt Seitenaufrufe; Neuladen derselben Seite binnen einer Minute zählt nicht", () => {
    const { db, funk, token } = aufbau();
    let jetzt = T0;
    const s = neueLeseSchranken(() => jetzt);
    const f = pruefeFreigabe(db, token, IP, T0, s)!;
    zaehleSeitenaufruf(db, f, IP, "", T0, s);
    zaehleSeitenaufruf(db, f, IP, "", T0, s);
    zaehleSeitenaufruf(db, f, IP, "kanaele", T0, s);
    zaehleSeitenaufruf(db, f, "198.51.100.4", "", T0, s);
    expect(bereichVerwalten(db, ADMIN, funk.id, T0).freigabe.aufrufe30Tage).toBe(3);
    jetzt += LESE_SCHRANKE.aufrufFensterMs + 1;
    zaehleSeitenaufruf(db, f, IP, "", jetzt, s);
    expect(bereichVerwalten(db, ADMIN, funk.id, jetzt).freigabe.aufrufe30Tage).toBe(4);
  });
});

describe("Was die Leseansicht zeigt", () => {
  it("Start: alle Seiten in Baumordnung, die erste offen; ohne Namen von Bearbeitenden", () => {
    const { db, token, kanaele } = aufbau();
    const f = pruefeFreigabe(db, token, IP, T0, neueLeseSchranken())!;
    const d = ladeLeseansicht(db, f, null, "")!;
    expect(d.bereich).toBe("Funk und Kommunikation");
    expect(d.liste).toEqual([{ slug: "kanaele", titel: "Kanäle", tiefe: 0 }, { slug: "akkus", titel: "Akkus", tiefe: 1 }]);
    expect(d.seite).toEqual({ slug: "kanaele", titel: "Kanäle", inhalt: kanaele.inhalt, geaendertAm: kanaele.geaendertAm });
    expect(JSON.stringify(d)).not.toMatch(/Funkerin|sub-iuk/);
  });

  it("eine Seite nach Slug; die eines anderen Bereichs oder im Papierkorb gibt es hier nicht", () => {
    const { db, token, akkus } = aufbau();
    const f = pruefeFreigabe(db, token, IP, T0, neueLeseSchranken())!;
    expect(ladeLeseansicht(db, f, "akkus", "")?.seite?.titel).toBe("Akkus");
    expect(ladeLeseansicht(db, f, "aufstieg", "")).toBeNull();
    seiteLoeschen(db, IUK, akkus.id);
    expect(ladeLeseansicht(db, f, "akkus", "")).toBeNull();
  });

  it("Suche bleibt im Bereich; die erste Fundstelle ist offen", () => {
    const { db, token } = aufbau();
    const f = pruefeFreigabe(db, token, IP, T0, neueLeseSchranken())!;
    const d = ladeLeseansicht(db, f, null, " TMO ")!;
    expect(d.suche).toBe("TMO");
    expect(d.liste.map((e) => e.slug)).toEqual(["kanaele"]);
    expect(d.seite?.slug).toBe("kanaele");
    const nichts = ladeLeseansicht(db, f, null, "Aufstieg")!;
    expect(nichts.liste).toEqual([]);
    expect(nichts.seite).toBeNull();
  });

  it("ein leerer Bereich: keine Liste, keine Seite", () => {
    const { db } = aufbau();
    const token = freigabeEinschalten(db, ADMIN, bereichAnlegen(db, ADMIN, { name: "Leer" }).id, null, T0).freigabe.token!;
    const d = ladeLeseansicht(db, pruefeFreigabe(db, token, IP, T0, neueLeseSchranken())!, null, "")!;
    expect(d).toMatchObject({ liste: [], seite: null });
  });
});

describe("Weg zur Leseansicht und zur API", () => {
  it("ohne Sitzung auf dem Wiki-Host: Leseansicht und API gehen ins Modul, kein Anmelde-Umweg", () => {
    expect(decideRoute({ host: "wiki.iuk-ue.de", pathname: "/o/abc", groups: null })).toEqual({ action: "rewrite", target: "/m/wiki/o/abc", moduleKey: "wiki" });
    expect(decideRoute({ host: "wiki.iuk-ue.de", pathname: "/api/v1/bereiche", groups: null }))
      .toEqual({ action: "rewrite", target: "/m/wiki/api/v1/bereiche", moduleKey: "wiki" });
  });

  it("die Leseansicht trägt no-store, noindex und no-referrer; die API nicht als vertrauliche Ansicht", () => {
    expect(antwortKoepfeFuer("/m/wiki/o/abc/kanaele")).toMatchObject({ "cache-control": "no-store", "x-robots-tag": expect.stringContaining("noindex"), "referrer-policy": "no-referrer" });
    expect(antwortKoepfeFuer("/m/wiki/api/v1/bereiche")).toBeNull();
  });

  it("Falle 23: über `o/[token]/layout.tsx` liegt keine loading.tsx (sonst wäre das 404 ein HTTP 200)", () => {
    const oben = ["src/app/m", "src/app/m/wiki", "src/app/m/wiki/(oeffentlich)", "src/app/m/wiki/(oeffentlich)/o", "src/app/m/wiki/(oeffentlich)/o/[token]"];
    for (const ordner of oben) expect(readdirSync(ordner), join(ordner, "loading.tsx")).not.toContain("loading.tsx");
    expect(readdirSync("src/app")).not.toContain("loading.tsx");
  });
});
