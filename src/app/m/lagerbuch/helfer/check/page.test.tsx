// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import type { TestDb } from "../../_db/testdb";
import { migrierteTestDb } from "../../_db/testdb";
import { checks, lagerorte, plomben, tokens } from "../../_db/schema";
import { verfallSchwellen } from "../../_lib/domain/verfall";

const QUELLE = "src/app/m/lagerbuch/helfer/check/page.tsx";

/**
 * Kopie von `ohneKommentare()` aus `_lib/bauform.test.ts` (Regel 1 / N-5 der
 * Regeldatei fuer Teil 4). `bauform.test.ts` exportiert sie nicht, und dies ist
 * ein anderer Testkoerper — deshalb die zeichengleiche lokale Kopie statt eines
 * Re-Exports, genau wie `_lib/pwaIcons.test.ts`,
 * `_lib/schreibpfade/tokenEinloesung.test.ts` und `helfer/page.test.tsx` es
 * halten.
 *
 * ⚠️ OHNE SIE IST DER SCAN „benutzt KEIN `redirect`" AUF SEINER EIGENEN
 * BEGRUENDUNG ROT (Befund 1 des Preflight-Scans): der Ansatzpunkt-Kommentar an
 * der `gewaehlt`-Zeile schreibt aus, WARUM hier kein `redirect()` steht, und
 * nennt den Aufruf dabei. Die naheliegende „Reparatur" waere, genau diese
 * Begruendung zu loeschen.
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

/*
 * ⚠️ `_lib/helferZugang.ts` WIRD NICHT GEMOCKT — dieselbe Entscheidung wie in
 * `helfer/page.test.tsx`, und aus demselben Grund (N-11): dass DIESE SEITE
 * `requireHelferSitzung(getDb())` selbst noch einmal ruft, stand bisher nur als
 * Begruendung in einem Kopfkommentar und war nirgends geprueft. Ein Mock von
 * `requireHelferSitzung` koennte den Selbstaufruf nur ALS AUFRUF zaehlen; er
 * koennte nicht zeigen, dass der Riegel dabei wirklich laeuft (Host → Cookie →
 * Datenbank) und dass der Host-Riegel NICHT ein zweites Mal gerufen wird
 * (§2.24).
 *
 * Attrappen sind `next/headers`, `next/navigation`, `_db/client`, die vier
 * Fahrzeug-Lesepfade, die zwei Oberflaechen-Inseln — und `_lib/helferSitzung`
 * (die JWT-Haelfte).
 *
 * ⚠️ WARUM DIE JWT-HAELFTE EINE ATTRAPPE IST: gemessen in T84 — `jose` ist unter
 * `environment: "jsdom"` nicht benutzbar (`SignJWT.sign()` bricht mit
 * „payload must be an instance of Uint8Array", weil jose seinen `TextEncoder`
 * auf Modulebene anlegt und jsdom eigene Realm-Globals stellt). Diese Datei MUSS
 * jsdom sein, weil sie mountet (Befund 4). Signatur und Ablauf des Cookies sind
 * Gegenstand von `_lib/helferSitzung.test.ts`.
 *
 * ⚠️ `_ui/LeerZustand.tsx` wird BEWUSST NICHT gemockt. Nur so ist
 * `href === "/helfer"` ein echter Beleg fuer die Aeusserer-Pfad-Regel (§2.1 g);
 * gegen eine Attrappe waere es eine Zusicherung gegen die Attrappe.
 */
const { GUELTIGES_COOKIE, LAEUFT_AB } = vi.hoisted(() => ({
  GUELTIGES_COOKIE: "cookie-gueltig",
  LAEUFT_AB: new Date("2026-08-04T17:00:00.000Z"),
}));
vi.mock("../../_lib/helferSitzung", () => ({
  HELFER_COOKIE: "helfer_session",
  verifyHelferSitzung: async (wert: string) =>
    wert === GUELTIGES_COOKIE ? { tokenId: "tk1", laeuftAb: LAEUFT_AB } : null,
}));

let hostKopf = new Headers({ host: "lagerbuch.localtest.me" });
let cookieWert: string | undefined;

/**
 * ZWEI ZAEHLER FUER N-11 (uebernommen aus `helfer/page.test.tsx`).
 *
 * `requireHelferSitzung` ruft `headers()` genau einmal (erste Anweisung) und
 * `cookies()` danach. Ein Seitenrumpf, der den Riegel GAR NICHT selbst ruft,
 * laesst beide auf 0; einer, der zusaetzlich `requireLagerbuchHost` ruft, hebt
 * `kopfRufe` auf 2.
 */
let kopfRufe = 0;
const cookieGet = vi.fn((name: string) =>
  name === "helfer_session" && cookieWert !== undefined ? { name, value: cookieWert } : undefined,
);

vi.mock("next/headers", () => ({
  headers: async () => { kopfRufe += 1; return hostKopf; },
  cookies: async () => ({ get: cookieGet }),
}));

const umleitungen: string[] = [];
vi.mock("next/navigation", () => ({
  redirect: (ziel: string) => { umleitungen.push(ziel); throw new Error(`NEXT_REDIRECT:${ziel}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

vi.mock("../../_db/client", () => ({ getDb: () => t.db }));

/*
 * DRK-305 — der zweite Weg in den Helfer-Ast, als Attrappe. `viewerOderNull`
 * ruft `auth()` und braucht dafuer Sitzung, Konfiguration und Request;
 * `merkeNutzer` schreibt in `users`. Die Attrappe ist standardmaessig LEER,
 * damit jeder Kaertchen-Test dieser Datei weiterhin ueber das Kaertchen laeuft.
 */
let angemeldet: { sub: string; groups: string[]; name: string | null; email: null } | null = null;
vi.mock("../../_lib/zugang", () => ({
  viewerOderNull: async () => angemeldet,
  istLagerbuchAdmin: (v: { groups: string[] } | null) => !!v?.groups.includes("lagerbuch"),
}));
vi.mock("../../_lib/konto", () => ({ merkeNutzer: () => {} }));

/*
 * ⚠️ DER LESEPFAD HEISST `_lib/lesepfade/o2.ts`, NICHT `sauerstoff.ts` (Regel 1,
 * mechanischer Defekt): der Brief nennt beide Namen, im Baum existiert nur `o2`.
 */
const fahrzeuge = vi.fn<(...a: unknown[]) => unknown[]>(() => []);
const sollFuer = vi.fn<(...a: unknown[]) => unknown[]>(() => []);
vi.mock("../../_lib/lesepfade/fahrzeuge", () => ({
  fahrzeugListe: (...a: unknown[]) => fahrzeuge(...a),
  sollFuerFahrzeug: (...a: unknown[]) => sollFuer(...a),
}));
const geraeteFuer = vi.fn<(...a: unknown[]) => unknown[]>(() => []);
vi.mock("../../_lib/lesepfade/geraete", () => ({
  geraeteFuerLagerort: (...a: unknown[]) => geraeteFuer(...a),
}));
const flaschenFuer = vi.fn<(...a: unknown[]) => unknown[]>(() => []);
vi.mock("../../_lib/lesepfade/o2", () => ({
  o2FlaschenFuerLagerort: (...a: unknown[]) => flaschenFuer(...a),
}));
const verfallFuer = vi.fn<(...a: unknown[]) => Map<string, unknown>>(() => new Map());
const fachVerfallFuer = vi.fn<(...a: unknown[]) => Map<string, string>>(() => new Map());
vi.mock("../../_lib/lesepfade/verfall", () => ({
  verfallFuerLagerort: (...a: unknown[]) => verfallFuer(...a),
  fachVerfallFuerLagerort: (...a: unknown[]) => fachVerfallFuer(...a),
}));

/*
 * Die zwei Inseln werden durch Attrappen ersetzt, die ihre Props als Attribute
 * an den GERENDERTEN Baum haengen (N-8: eine Zusage ueber das gerenderte
 * Ergebnis gehoert an den Baum, nicht an den Dateitext — in T76 blieb ein
 * `toContain`-Scan 18/18 gruen, obwohl die Zusage am Markup fehlte).
 *
 * `data-*-felder` traegt die SCHLUESSELMENGE. Sie ist die einzige Sonde fuer die
 * Kernzusage dieses Tasks: `SollZeile` ist `CheckPos` PLUS `sort`, `herkunft`
 * und `entfernt`, `GeraetZeile` traegt neun Felder mehr als `CheckGeraet` — und
 * weil Arrays kovariant sind und die Ueberschuss-Pruefung nur auf frischen
 * Objektliteralen greift, kompiliert ein Durchreichen OHNE `.map()` sauber.
 * `typecheck` faengt das NICHT.
 */
vi.mock("../../_ui/CheckFlow", () => ({
  CheckFlow: (p: {
    fahrzeug: { id: string; name: string; kennung: string | null };
    soll: Record<string, unknown>[];
    geraete: Record<string, unknown>[];
    flaschen: { letzterDruck: number | null }[];
    verfall: Record<string, string>;
    warn: unknown;
    andereEinheitErreichbar: boolean;
    letzterCheckText: string | null;
    art: string;
    stichprobe: Record<string, string> | null;
    plomben: Record<string, unknown>[];
    geraeteUebrig?: number;
    fahrzeugPruefung?: unknown;
  }) => (
    <div
      data-rolle="flow"
      data-geraete-uebrig={String(p.geraeteUebrig ?? 0)}
      data-geraete-gruende={JSON.stringify(p.geraete.map((g) => g.grund ?? null))}
      data-fahrzeug-pruefung={JSON.stringify(p.fahrzeugPruefung ?? null)}
      data-art={p.art}
      data-stichprobe={JSON.stringify(p.stichprobe)}
      data-plomben={JSON.stringify(p.plomben)}
      data-fz={p.fahrzeug.id}
      data-andere={String(p.andereEinheitErreichbar)}
      data-fz-felder={Object.keys(p.fahrzeug).sort().join(",")}
      data-soll-ids={p.soll.map((x) => String(x.id)).join(",")}
      data-soll-felder={Object.keys(p.soll[0] ?? {}).sort().join(",")}
      data-geraete-ids={p.geraete.map((x) => String(x.id)).join(",")}
      data-geraete-felder={Object.keys(p.geraete[0] ?? {}).sort().join(",")}
      data-flaschen-felder={Object.keys(p.flaschen[0] ?? {}).sort().join(",")}
      data-druecke={p.flaschen.map((f) => String(f.letzterDruck)).join(",")}
      data-verfall={JSON.stringify(p.verfall)}
      data-warn={JSON.stringify(p.warn)}
      /* DRK-306: `typeof` MIT, weil genau der Typ die Zusage ist — ein `Date`
         reist klaglos ueber die RSC-Grenze und formatiert dann in der Zone des
         Geraets. Ein `data-letzter-check="Mon Sep 14 2026 …"` waere in einem
         `toContain`-Test unauffaellig. */
      data-letzter-check={String(p.letzterCheckText)}
      data-letzter-check-typ={typeof p.letzterCheckText}
    />
  ),
}));
/*
 * DRK-373. `_ui/ScanHinweis.tsx` wird BEWUSST GEMOCKT — anders als
 * `_ui/LeerZustand.tsx` daneben, und der Unterschied ist die Frage, die je
 * gestellt wird. Hier zaehlt, WELCHE ZWEI EINHEITEN die Seite dem Hinweis
 * reicht (und ob sie ihn ueberhaupt rendert); dass daraus ein lesbarer,
 * eindeutiger Satz wird, ist Gegenstand von `_ui/ScanHinweis.test.tsx`. Gegen
 * die echte Komponente muesste dieser Block den Satz nachbauen, um an die Ids
 * zu kommen — und wuerde bei jeder Formulierungsaenderung rot.
 *
 * ⚠️ UND HIER STEHT BEWUSST KEIN `data-*-felder`, obwohl die Flow-Attrappe
 * darueber eines traegt. Jenes haelt den RSC-Schnitt aus Falle 15: `CheckFlow`
 * ist eine Client-Insel, jedes Feld mehr reist ueber die Grenze auf ein
 * privates Telefon. `ScanHinweis` ist eine SERVER Component — nichts davon
 * wird serialisiert, und eine Feldmengen-Zusicherung hier behauptete einen
 * Schnitt, den es nicht zu halten gibt.
 */
vi.mock("../../_ui/ScanHinweis", () => ({
  ScanHinweis: (p: {
    gescannt: Record<string, unknown>;
    gezeigt: Record<string, unknown>;
  }) => (
    <div
      data-rolle="scan-hinweis"
      data-gescannt={String(p.gescannt.id)}
      data-gezeigt={String(p.gezeigt.id)}
    />
  ),
}));
/* IDA-222: die Wahl Kurz/Voll — eine Server Component, gemockt wie die Wahl der Einheit. */
vi.mock("../../_ui/CheckArtWahl", () => ({
  CheckArtWahl: (p: {
    fahrzeug: { id: string }; gescannt: string | undefined;
    kurz: Record<string, number>; plombenGesamt: number; geraeteGesamt?: number; sauerstoff?: boolean;
  }) => (
    <div
      data-rolle="art-wahl"
      data-geraete-gesamt={String(p.geraeteGesamt)}
      data-sauerstoff={String(p.sauerstoff)}
      data-fz={p.fahrzeug.id}
      data-gescannt={String(p.gescannt)}
      data-kurz={JSON.stringify(p.kurz)}
      data-plomben-gesamt={String(p.plombenGesamt)}
    />
  ),
}));
vi.mock("../../_ui/FahrzeugWahl", () => ({
  FahrzeugWahl: (p: { fahrzeuge: Record<string, unknown>[] }) => (
    <div
      data-rolle="wahl"
      data-anzahl={String(p.fahrzeuge.length)}
      data-ids={p.fahrzeuge.map((f) => String(f.id)).join(",")}
      data-felder={Object.keys(p.fahrzeuge[0] ?? {}).sort().join(",")}
    />
  ),
}));
vi.mock("../../_ui/HelferRahmen", () => ({
  HelferRahmen: (p: {
    aktiv: string; sitzungsetikett: string; laeuftAb: Date | null; children: ReactNode;
  }) => (
    <div
      data-rolle="rahmen"
      data-aktiv={p.aktiv}
      data-etikett={p.sitzungsetikett}
      // DRK-305: `null` heisst „angemeldetes Konto" — keine Restzeit, kein
      // Ablauf. Die Attrappe schreibt dafuer `kein-ablauf` statt zu werfen.
      data-laeuftab={p.laeuftAb === null ? "kein-ablauf" : p.laeuftAb.toISOString()}
    >
      {p.children}
    </div>
  ),
}));

import CheckSeite, { dynamic as seiteDynamic } from "./page";
import { mount, unmount, query, exists } from "@/app/m/qr/_lib/test-dom";

const TOKEN_ID = "tk1";
/** Ausgeschrieben, NICHT aus denselben Feldern zusammengesetzt (Regel 2). */
const ETIKETT = "Zugangscode · RTW 1";

let t: TestDb;

/** Eine Token-Zeile. `createdBy` ist NOT NULL und gehoert deshalb dazu. */
function tokenAnlegen(aktiv = true): void {
  t.db.insert(tokens).values({
    id: TOKEN_ID, code: "482-137", label: "RTW 1",
    aktiv, createdAt: new Date(), createdBy: "sub-1",
  }).run();
}

/**
 * Macht aus dem angelegten Kaertchen ein FAHRZEUG-Kaertchen (DRK-302).
 *
 * Eine Aenderung an der bestehenden Zeile und kein zweites `insert`: `befund()`
 * sucht ueber `tokens.id`, und zwei Zeilen mit derselben Id gaebe es nicht.
 */
function anFahrzeugBinden(fahrzeugId: string): void {
  t.db.update(tokens).set({ zielTyp: "fahrzeug", zielId: fahrzeugId }).run();
}

/** Eine Zeile aus `fahrzeugListe` — alle fuenf Felder, die der Lesepfad fuehrt. */
const FZ = (id: string, aktiv = true) => ({
  id, name: id.toUpperCase(), kennung: null, aktiv, templateId: null,
});

/** Eine vollstaendige `SollZeile` — inklusive `sort`, `herkunft`, `entfernt`. */
const POS = (id: string, artikelId: string, entfernt = false) => ({
  id, fachLabel: "Fach 1", sort: 1, artikelId, artikelName: "Kompresse",
  einheit: "Stk", handlagerFach: "A-01", soll: 5,
  fahrzeugBestand: 5, handlagerBestand: 10,
  herkunft: "manuell" as const, entfernt,
});

/** Eine vollstaendige `GeraetZeile` — zwoelf Felder, drei davon duerfen weiter. */
const GERAET = (id: string) => ({
  id, typ: "medizin" as const, name: "AED", barcode: "1234",
  lagerortId: "fz-1", lagerortName: "FZ-1", anmerkung: null,
  mtkFaellig: "2027-01-01", beschreibung: null, ablaufdatum: null, aktiv: true, selbsttest: false,
  fachLabel: null, immerPruefen: false,
  faelligkeit: { tage: 500, text: "in 500 Tagen" }, chip: null,
});

const FLASCHE = (id: string, letzterDruck: number | null) => ({
  id, name: `O2 ${id}`, nennfuelldruckBar: 200, letzterDruck,
});

/*
 * ⚠️ `string | string[]`, NICHT `string` — und das ist die Form, die Next
 * WIRKLICH liefert (Codex-Befund P2 zu PR #186). Eine engere Signatur hier
 * machte die Faelle unten unschreibbar und den Befund damit unpruefbar; genau
 * so ist er entstanden.
 */
const sp = (o: Record<string, string | string[]> = {}) => ({ searchParams: Promise.resolve(o) });

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-checkseite-");
  hostKopf = new Headers({ host: "lagerbuch.localtest.me" });
  umleitungen.length = 0;
  kopfRufe = 0;
  fahrzeuge.mockReturnValue([]);
  sollFuer.mockReturnValue([]);
  geraeteFuer.mockReturnValue([]);
  flaschenFuer.mockReturnValue([]);
  verfallFuer.mockReturnValue(new Map());
  tokenAnlegen();
  cookieWert = GUELTIGES_COOKIE;
  angemeldet = null;
});
afterEach(async () => {
  await unmount();
  vi.clearAllMocks();
  t.schliessen();
});

describe("/helfer/check — der Riegel dieser SEITE (N-11)", () => {
  it("wirft auf fremdem Host SELBST — ohne Layout darueber (Falle 17)", async () => {
    /*
     * Route-Group-Grenzen sind KEINE Sicherheitsgrenzen (§2.1 d). Die tragende
     * Zusage sind die aufrufbaren Funktionen — deshalb wird die Seite hier OHNE
     * das Layout gerendert. Und kein einziger Fahrzeug-Lesepfad darf dabei
     * gelaufen sein.
     */
    hostKopf = new Headers({ host: "feedback.localtest.me" });
    await expect(CheckSeite(sp())).rejects.toThrow("NEXT_NOT_FOUND");
    expect(cookieGet).not.toHaveBeenCalled();
    expect(fahrzeuge).not.toHaveBeenCalled();
  });

  it("ruft `requireHelferSitzung` SELBST — und den Host-Riegel NICHT zusaetzlich", async () => {
    /*
     * N-11, verhaltensgeprueft. Ein Layout kann einer Seite keine Props reichen;
     * `sitzungsetikett` und `laeuftAb` kommen genau von hier (§7.8.2). Der
     * Mutant, gegen den das steht, ist ein Rumpf, der sich auf das Layout
     * verlaesst und die zwei Werte anders beschafft — `cookieGet` bliebe dann
     * auf 0. `kopfRufe === 1` haelt zugleich §2.24: der Riegel ruft
     * `requireLagerbuchHost` INTERN.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(cookieGet).toHaveBeenCalledTimes(1);
    expect(kopfRufe).toBe(1);
    expect(query("[data-rolle='rahmen']").getAttribute("data-etikett")).toBe(ETIKETT);
    expect(query("[data-rolle='rahmen']").getAttribute("data-laeuftab"))
      .toBe("2026-08-04T17:00:00.000Z");
  });

  it("WARTET den Riegel ab — ein gesperrter Token kommt nicht durch", async () => {
    /*
     * Der Mutant ist ein fehlendes `await`: die Umleitung waere dann eine
     * unbehandelte Ablehnung in einem Promise, und die Seite renderte weiter.
     * Zusaetzlich: kein Lesepfad darf gelaufen sein.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    t.db.update(tokens).set({ aktiv: false }).run();
    await expect(CheckSeite(sp())).rejects.toThrow("NEXT_REDIRECT:/abmelden?grund=gesperrt");
    expect(umleitungen).toEqual(["/abmelden?grund=gesperrt"]);
    expect(fahrzeuge).not.toHaveBeenCalled();
  });
});

describe("/helfer/check — der Schnitt aufs Fahrzeug (Falle 15)", () => {
  it("keine Einheit angelegt: LeerZustand mit Rueckweg, KEIN CheckFlow", async () => {
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='leer-titel']").textContent).toBe("Keine Einheit angelegt");
    expect(exists("[data-rolle='flow']")).toBe(false);
    expect(exists("[data-rolle='wahl']")).toBe(false);
    // AEUSSERER Pfad (§2.1 g) — ein innerer wuerde auf dem Modul-Host doppelt
    // praefixiert. `LeerZustand` ist deshalb ECHT und nicht gemockt.
    expect(query<HTMLAnchorElement>("[data-rolle='leer-weg']").getAttribute("href"))
      .toBe("/helfer");
    expect(sollFuer).not.toHaveBeenCalled();
  });

  it("mehrere Fahrzeuge, kein `?fz=`: die WAHL, und KEINE Fahrzeugdaten geladen", async () => {
    // DER GANZE PUNKT DES SCHNITTS: erst waehlen, DANN laden. Sonst wandert die
    // Soll-Bestueckung, Geraeteliste, Flaschenliste und Verfallslage der
    // GESAMTEN Organisation in den RSC-Payload — auf ein privates Telefon, in
    // einer Sitzung ohne Konto (§3.4.5).
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='wahl']").getAttribute("data-anzahl")).toBe("2");
    expect(exists("[data-rolle='flow']")).toBe(false);
    expect(sollFuer).not.toHaveBeenCalled();
    expect(geraeteFuer).not.toHaveBeenCalled();
    expect(flaschenFuer).not.toHaveBeenCalled();
    expect(verfallFuer).not.toHaveBeenCalled();
  });

  it("reicht in die Wahl NUR id, name, kennung und die Art", async () => {
    // `fahrzeugListe` traegt zusaetzlich `aktiv` und `templateId`. Beides ist
    // Verwaltungswissen und hat auf einem privaten Telefon nichts zu suchen.
    //
    // ⚠️ `einheitenart` IST DIE AUSNAHME, UND SIE IST BEGRUENDET (DRK-309):
    // sie ist kein Verwaltungswissen, sondern das, was auf dem Schirm STEHT.
    // Eine Tasche traegt keine Kennung — ohne die Art stuende in ihrer
    // Meta-Zeile gar nichts, und die Liste boete „Sanitätstasche 1" unter der
    // Ueberschrift „Fahrzeug wählen" an. Die Zusicherung bleibt eine
    // AUFZAEHLUNG und keine Obergrenze: `aktiv` und `templateId` fallen
    // weiterhin durch, und jedes weitere Feld muss hier begruendet werden.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='wahl']").getAttribute("data-felder"))
      .toBe("einheitenart,id,kennung,name");
    expect(query("[data-rolle='wahl']").getAttribute("data-ids")).toBe("fz-1,fz-2");
  });

  it("laedt NUR fuer das gewaehlte Fahrzeug — alle vier Lesepfade genau einmal", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "fz-2" })));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
    for (const [name, spion] of [
      ["sollFuerFahrzeug", sollFuer], ["geraeteFuerLagerort", geraeteFuer],
      ["o2FlaschenFuerLagerort", flaschenFuer], ["verfallFuerLagerort", verfallFuer],
    ] as const) {
      expect(spion, name).toHaveBeenCalledTimes(1);
      expect(spion, name).toHaveBeenCalledWith(t.db, "fz-2");
    }
  });

  it("reicht in den Flow NUR id, name, kennung und die Art", async () => {
    // Dieselbe Abwaegung wie eine Zusicherung darueber: die Art ist Anzeige,
    // nicht Verwaltungswissen — der Flow sagt danach „in die Tasche legen"
    // statt „aufs Fahrzeug legen" (DRK-309).
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fz-felder"))
      .toBe("einheitenart,id,kennung,name");
  });

  it("genau EIN aktives Fahrzeug: kein Waehlen, und KEIN redirect", async () => {
    // §7.11: ein redirect waere eine zusaetzliche Anfrage und ein geschriebener
    // Pfad mehr, den jemand aeusser/innen verwechseln kann. Das Rendern kostet
    // nichts. `umleitungen` ist der Beleg — die Attrappe von `next/navigation`
    // sammelt JEDES `redirect()`.
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-1");
    expect(exists("[data-rolle='wahl']")).toBe(false);
    expect(umleitungen).toEqual([]);
  });

  it("blendet INAKTIVE Fahrzeuge aus", async () => {
    // Zwei Zeilen, davon eine stillgelegt: waere der Filter weg, gaebe es zwei
    // aktive — also die WAHL statt des Flows.
    fahrzeuge.mockReturnValue([FZ("fz-1", false), FZ("fz-2")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
    expect(exists("[data-rolle='wahl']")).toBe(false);
  });

  it("ein `?fz=` auf ein INAKTIVES Fahrzeug wird verworfen", async () => {
    /*
     * Regel 4 — dieser Test und der naechste halten VERSCHIEDENE Zweige:
     * hier zeigt die verworfene Wahl auf eine EXISTIERENDE, aber stillgelegte
     * Zeile, und es bleibt genau ein aktives Fahrzeug uebrig (Rueckfall auf den
     * Einzelfall). Sonst laedt eine geratene ID die Daten eines stillgelegten
     * Fahrzeugs.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-alt", false)]);
    await mount(await CheckSeite(sp({ fz: "fz-alt" })));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-1");
    expect(sollFuer).toHaveBeenCalledWith(t.db, "fz-1");
  });

  it("ein `?fz=` auf eine erfundene ID bei MEHREREN Fahrzeugen zeigt die Wahl", async () => {
    // Der andere Zweig: die ID existiert ueberhaupt nicht, und es bleibt kein
    // Einzelfall zum Zurueckfallen — also die Wahl, und KEIN Ladevorgang.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "gibt-es-nicht" })));
    expect(exists("[data-rolle='wahl']")).toBe(true);
    expect(exists("[data-rolle='flow']")).toBe(false);
    expect(sollFuer).not.toHaveBeenCalled();
  });

  it("filtert Grabstein-Positionen (`entfernt`) aus dem Soll — am VERHALTEN", async () => {
    /*
     * Befund 44: der Plan prueft hier eine SCHREIBWEISE
     * (`/filter\(\(p\) => !p\.entfernt\)/`) und ruft `CheckSeite` gar nicht auf.
     * Ein semantisch identisches `.filter(p => !p.entfernt)` machte das rot,
     * dieselbe Zeile an beliebiger anderer Stelle gruen. Hier zaehlt, was im
     * Flow ankommt.
     *
     * Grabsteine sind auf dem Fahrzeug bewusst NICHT vorhanden → nicht Teil des
     * Checks (1:1 aus `helfer/check/page.tsx:15`).
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1"), POS("sp-2", "a2", true)]);
    await mount(await CheckSeite(sp({ art: "voll" })));
    expect(query("[data-rolle='flow']").getAttribute("data-soll-ids")).toBe("sp-1");
  });

  it("reicht vom Soll NUR die elf Anzeigefelder — `sort`, `herkunft`, `entfernt` bleiben", async () => {
    /*
     * DIE ZWEITE HAELFTE DES SCHNITTS, und die einzige Sonde dafuer.
     * `SollZeile` ist `CheckPos` PLUS `sort`, `herkunft` und `entfernt`. Weil
     * Arrays kovariant sind und die Ueberschuss-Pruefung nur auf frischen
     * Objektliteralen greift, kompiliert ein Durchreichen OHNE `.map()` sauber —
     * `typecheck` und `build` sehen nichts, und drei Verwaltungsfelder je
     * Position landen im RSC-Payload.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1")]);
    await mount(await CheckSeite(sp({ art: "voll" })));
    expect(query("[data-rolle='flow']").getAttribute("data-soll-felder"))
      .toBe("artikelId,artikelName,einheit,fachLabel,fahrzeugBestand,handlagerBestand,handlagerFach,id,plaetze,soll,sollMax");
  });

  it("reicht von den Geraeten NUR id, typ, name, die Selbsttest-Frage, das Fach und das Ablaufdatum", async () => {
    // `GeraetZeile` traegt vierzehn Felder — darunter `barcode`, `anmerkung`,
    // `beschreibung`, `mtkFaellig` und die gerechnete `faelligkeit`. Der Check braucht sechs
    // (IDA-411: `selbsttest`; IDA-441: `fachLabel` fuer den Laufweg; IDA-461: `ablaufdatum`).
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue([GERAET("g-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-geraete-felder"))
      .toBe("ablaufdatum,fachLabel,id,name,selbsttest,typ");
    expect(query("[data-rolle='flow']").getAttribute("data-geraete-ids")).toBe("g-1");
  });

  it("reicht `letzterDruck` UNVERAENDERT durch — auch `null` (Befund 29)", async () => {
    /*
     * `_lib/lesepfade/o2.ts` setzt `letzterDruck` auf `null`, wenn NIE gemessen
     * wurde. Der Typ ist seit Teil 3 nullbar, und der Grund ist ein Fehlalarm
     * auf einem Medizinprodukte-Nachweis: eine fehlende Messung wurde vorher als
     * „0 bar" gelesen → Ampel rot → jemand lief los, um eine VOLLE Flasche zu
     * tauschen. Ein `?? 0` an dieser Stelle stellte genau das wieder her, und
     * `typecheck` haette nichts dagegen. `CheckFlow.tsx:826` loest den Null-Fall
     * als „noch nicht gemessen" auf (T79) — diese Seite darf ihn deshalb NICHT
     * vorher verschlucken.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    flaschenFuer.mockReturnValue([FLASCHE("o-1", 190), FLASCHE("o-2", null)]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-druecke")).toBe("190,null");
    expect(query("[data-rolle='flow']").getAttribute("data-flaschen-felder"))
      // `wechselAbProzent` seit DRK-308 — der Flow rechnet den Wechselhinweis
      // gegen DIESEN Wert; als Import aus einem Servermodul kaeme in der
      // Client-Insel eine Referenz statt der Zahl an (Falle 6).
      // IDA-441: `fachLabel` — die Zeile nennt, wo die Flasche liegt.
      // IDA-448: `verfall` — der Verfall vom Etikett, `null` = nicht erfasst.
      .toBe("fachLabel,id,letzterDruck,name,nennfuelldruckBar,verfall,wechselAbProzent");
  });

  it("reduziert die Verfallslage auf die Monatszeichenkette je Artikel", async () => {
    // `VerfallAmLagerort` traegt zusaetzlich `erfasstAt`, `ampel`, `abgelaufen`
    // und `text`. Der Flow rechnet die Ampel selbst — aus `verfall` und `warn`,
    // und genau deshalb koennen Chip und Abschlusszahl konstruktiv nicht
    // auseinanderfallen (§7.9.3).
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    verfallFuer.mockReturnValue(new Map([
      ["a1", {
        artikelId: "a1", verfall: "2027-03", erfasstAt: new Date("2026-08-01T00:00:00.000Z"),
        ampel: "gruen", abgelaufen: false, text: "läuft ab 03/2027",
      }],
    ]));
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-verfall"))
      .toBe('{"a1":"2027-03"}');
  });

  it("reicht die Verfallsschwellen vom SERVER herein", async () => {
    // Die Ampel im Zaehlschritt rechnet der Client damit; die Schwellen sind
    // Betriebsgrenzen (`LAGERBUCH_VERFALL_*_TAGE`) und im Client nicht lesbar.
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-warn"))
      .toBe(JSON.stringify(verfallSchwellen()));
  });
});

describe("/helfer/check — der Rahmen", () => {
  it("setzt `aktiv=\"check\"` in JEDER der drei Lagen", async () => {
    const lagen = [[], [FZ("fz-1"), FZ("fz-2")], [FZ("fz-1")]];
    const erwarteteKinder = ["leer-titel", "wahl", "flow"];
    // Die Schleife laeuft ueber ein Literal, kann also nicht leer sein — der
    // Zaehler haelt trotzdem fest, dass alle drei Lagen wirklich geprueft wurden
    // (Regel 2: eine Schleife ohne Durchlauf fuehrt null Zusicherungen aus).
    let geprueft = 0;
    for (const [i, lage] of lagen.entries()) {
      fahrzeuge.mockReturnValue(lage);
      await mount(await CheckSeite(sp()));
      expect(query("[data-rolle='rahmen']").getAttribute("data-aktiv")).toBe("check");
      // Und es ist wirklich die jeweils ANDERE Lage, nicht dreimal dieselbe.
      expect(exists(`[data-rolle='${erwarteteKinder[i]}']`)).toBe(true);
      geprueft += 1;
      await unmount();
    }
    expect(geprueft).toBe(3);
  });

  it("haengt den Inhalt INNERHALB des Rahmens", async () => {
    // Sass er auf einem Geschwister, faenden die `--lb-*`-Variablen ihn nicht —
    // und der Fehler waere STILL: eine nicht aufloesbare CSS-Variable ist
    // gueltiges CSS und faellt auf `transparent` zurueck (Falle 2).
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='rahmen']").contains(query("[data-rolle='flow']"))).toBe(true);
  });
});

describe("Bauform", () => {
  it("traegt die Abgrenzung zur offenen Frage 5 AN der `gebunden`-Zeile", () => {
    /*
     * ANSATZPUNKT 1 VON 2 — seit DRK-302 mit anderer Aufgabe als zuvor.
     *
     * Bis DRK-302 markierte der Kommentar eine LEERE Stelle („hier stuende der
     * Riegel"). Jetzt steht an der Stelle Code, und der Kommentar muss die
     * teurere Frage beantworten: WARUM ist diese Begrenzung kein Riegel, und
     * warum laeuft sie NICHT ueber `tokens.scope_lagerort_id`? Ohne beide
     * Saetze ist der naechstliegende Handgriff, sie „nur konsequent" in
     * `_actions/check.ts` nachzuziehen — und damit die offene Betreiberfrage 5
     * im Vorbeigehen zu beantworten, obwohl sie an der physischen Verteilung
     * der Etiketten haengt.
     *
     * Ein blosses `toMatch(/scope_lagerort_id/)` ueber die ganze Datei bliebe
     * gruen, wenn der Satz irgendwo sonst staende. Also: den zusammenhaengenden
     * Kommentarblock UEBER der `gebunden`-Zeile ablesen und dort suchen.
     *
     * ⚠️ Dieser Scan liest den ROHTEXT und darf es: er prueft die ANWESENHEIT
     * eines Kommentars. `ohneKommentare()` machte ihn strukturell unerfuellbar.
     */
    const zeilen = readFileSync(QUELLE, "utf8").split("\n");
    const i = zeilen.findIndex((z) => /^\s*const gebunden\b/.test(z));
    expect(i, "keine `const gebunden`-Zeile gefunden").toBeGreaterThan(0);
    const block: string[] = [];
    for (let j = i - 1; j >= 0 && /^(\/\/|\/\*|\*)/.test(zeilen[j].trimStart()); j--) {
      block.unshift(zeilen[j]);
    }
    expect(block.length).toBeGreaterThan(0);
    const text = block.join("\n");
    // Die tote Spalte ist NICHT der Weg — und das muss dort stehen, wo jemand
    // den Weg sucht.
    expect(text, "nennt `scope_lagerort_id` nicht").toMatch(/scope_lagerort_id/);
    // Und der zweite Ansatzpunkt bleibt ausdruecklich offen.
    expect(text, "nennt den zweiten Ansatzpunkt nicht").toMatch(/check\.ts|checkAbschluss/);
  });

  /**
   * ⚠️ DIESE ZUSICHERUNG HIESS BIS DRK-406 „benutzt KEIN `redirect`", UND SIE
   * IST VERENGT WORDEN, NICHT GESTRICHEN. Ihr Gegenstand war nie „kein
   * `redirect` im Modul", sondern: die FAHRZEUGWAHL leitet nicht um — weder bei
   * genau einem Fahrzeug, noch um ein `?fz=` geradezuziehen, das gegen die
   * Kärtchenbindung verliert (DRK-302). Beides gilt unverändert.
   *
   * DRK-406 fügt genau EINEN Redirect hinzu, und er steht vor jedem Lesepfad:
   * der Ortscode des Handlagers darf den Check gar nicht erst sehen. Deshalb
   * wird jetzt die ZAHL und das ZIEL festgehalten statt der Abwesenheit — ein
   * zweiter Aufruf irgendwo weiter unten wäre wieder genau der Fall, den die
   * alte Fassung verbot, und käme durch ein bloßes „mindestens einer" hindurch.
   */
  it("leitet GENAU EINMAL um — für den Regal-Code, nie aus der Fahrzeugwahl", () => {
    // Über `ohneKommentare()`, weil die Begründungen das Wort selbst nennen
    // (Regel 1, Befund 1).
    const rumpf = ohneKommentare(readFileSync(QUELLE, "utf8"));
    const aufrufe = rumpf.match(/redirect\s*\(/g) ?? [];
    expect(aufrufe).toHaveLength(1);
    /*
     * ⚠️ UEBER `bereichsAbweisung`, NICHT UEBER `zugang.reichweite` DIREKT.
     * Das ist kein Formalismus: die Funktion schreibt die Protokollzeile mit
     * dem Akteur des Zugangs (`_lib/helferBereich.ts`). Ein direkter
     * Feldzugriff waere kuerzer, liesse die Umleitung aber STILL — und still
     * ist sie genau in dem Fall falsch, fuer den es sie gibt: jemand tippt die
     * Adresse, weil die Reiterleiste sie nicht anbietet.
     *
     * ⚠️ UND MIT DEM BEREICHSNAMEN — DRK-417. Ein `bereichsAbweisung(zugang,
     * "box")` an dieser Stelle waere typkorrekt, liefe fehlerfrei und liesse
     * jeden Check-fremden Code durch; die Reiterleiste daneben zeigte das
     * Gegenteil. Der Name ist das Einzige, was die beiden Flaechen hier
     * unterscheidet.
     */
    expect(rumpf).toMatch(/bereichsAbweisung\(zugang, "check"\)/);
    /*
     * ⚠️ DAS ZIEL IST `startPfad`, NICHT `"\/helfer"` (DRK-417). Fest auf die
     * Artikelliste umzuleiten war richtig, solange der einzige abgewiesene
     * Zugang der Regal-Code war — der darf dort hin. Die Karte an der
     * Entnahmebox darf es nicht, und sie liefe in die naechste Umleitung.
     */
    expect(rumpf).toMatch(/redirect\(startPfad\(/);
  });

  it("ist `force-dynamic`", () => {
    // Der WERT des Exports, nicht seine Schreibweise im Dateitext.
    expect(seiteDynamic).toBe("force-dynamic");
  });
});

describe("/helfer/check — der Einstieg nach dem Fahrzeug-Scan (DRK-302)", () => {
  /*
   * DIE FRAGE, DIE DIESER BLOCK BEANTWORTET: „nur die Checklisten des
   * GESCANNTEN Fahrzeugs". Die Bindung kommt aus der Token-Zeile
   * (`_lib/helferZugang.ts`), nicht aus `?fz=` — ein Suchparameter ist
   * Nutzereingabe und waere als Beleg wertlos.
   *
   * ⚠️ ES IST EINE ANZEIGE-ENTSCHEIDUNG, KEIN RIEGEL (Ticket: „Fahrzeugfilterung
   * ist nicht automatisch eine neue Berechtigungsregel"). Die Seite BIETET kein
   * anderes Fahrzeug mehr an; `_actions/check.ts` bleibt unveraendert offen, und
   * das ist Absicht — Ansatzpunkt 2, offene Betreiberfrage 5.
   */

  it("zeigt bei gebundenem Kaertchen NUR sein Fahrzeug — ohne Wahl", async () => {
    // DER KERN DES TICKETS. Ohne die Bindung stuenden hier drei Fahrzeuge zur
    // Wahl, und die Helferin muesste im Fahrzeug erst heraussuchen, in welchem
    // sie gerade sitzt.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
    expect(exists("[data-rolle='wahl']")).toBe(false);
    expect(sollFuer).toHaveBeenCalledWith(t.db, "fz-2");
  });

  it("verwirft ein `?fz=` auf ein ANDERES Fahrzeug", async () => {
    /*
     * Die zweite Haelfte derselben Zusage, und die teurere: nach dem Scan liegt
     * `?fz=` in der URL, sie ist teilbar und bleibt im Verlauf stehen. Gaelte
     * der Parameter staerker als das Kaertchen, genuegte ein Tippfehler oder ein
     * alter Verlaufseintrag, um den Check am FALSCHEN Fahrzeug zu fuehren — und
     * der URL sieht das niemand an.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-1" })));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
    expect(sollFuer).toHaveBeenCalledTimes(1);
    expect(sollFuer).toHaveBeenCalledWith(t.db, "fz-2");
  });

  it("sagt dem Flow, dass es kein anderes Fahrzeug gibt", async () => {
    // GRUND 1 VON ZWEI (DRK-302). Das Prop steuert allein die zwei Auswege
    // „Andere Einheit" im Flow (`_ui/CheckFlow.tsx`). Ohne es zeigte die Seite
    // zwar ein einziges Fahrzeug, boete am Ende aber einen Knopf in die volle
    // Liste — der Einstieg waere genau eine Bedienung weit von seiner
    // Begrenzung entfernt. ZWEI aktive Einheiten, damit allein die Bindung
    // entscheidet: mit einer waere die Zusicherung auf dem anderen Grund gruen.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("false");
  });

  it("laesst ein UNGEBUNDENES Kaertchen unveraendert waehlen", async () => {
    // Der Regelfall des Bestands, und er MUSS bleiben: das allgemeine
    // Helfer-Kaertchen (`zielTyp: null`) und das Regaletikett fuehren weiter in
    // die volle Wahl. DRK-305 fuehrt die uebergreifende Ansicht als eigenen
    // Einstieg — hier wird sie nicht nebenbei abgeschafft.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='wahl']").getAttribute("data-anzahl")).toBe("2");
    expect(exists("[data-rolle='flow']")).toBe(false);
  });

  /*
   * ⚠️ KEIN WEG IM CHECK DARF IM KREIS FUEHREN — DRK-376.
   *
   * Die zwei Auswege des Flows zeigen auf `/helfer/check`, also auf DIESE
   * Seite; sie sind genau dann wirkungslos, wenn `gewaehlt` oben dieselbe
   * Einheit erneut liefert. Die drei Faelle stehen einzeln da, weil sie DREI
   * verschiedene Gruende haben, nicht einer mit drei Gesichtern — dieselbe
   * Aufteilung wie an der Entnahmebox (`helfer/box/page.test.tsx`).
   */
  it("bietet den Weg auf eine andere Einheit an, solange es eine andere gibt", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "fz-1" })));
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("true");
  });

  it("nimmt dem Flow den Weg bei GENAU EINER aktiven Einheit", async () => {
    /*
     * DER KERN VON DRK-376. Ohne Wahl waehlt die Seite oben wieder fz-1 — der
     * Link laedt denselben Schirm. Kaputt sieht das nicht aus: er funktioniert,
     * die Seite laedt, sie zeigt dasselbe, und wer davorsteht haelt den eigenen
     * Klick fuer danebengegangen. Getroffen hat es genau die Bereitschaften mit
     * einer einzigen aktiven Einheit.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("false");
  });

  it("zaehlt nur AKTIVE Einheiten — eine stillgelegte ist keine Alternative", async () => {
    // Die Zahl kommt aus der bereits gefilterten Liste. Eine Rechnung auf der
    // ungefilterten saehe hier zwei Einheiten und boete den Weg an, obwohl die
    // Wahl nur eine Zeile zeigte und die Seite sofort wieder auf fz-1 faellt.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2", false)]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("false");
  });

  it("bindet ein ARTIKEL-Kaertchen an kein Fahrzeug", async () => {
    // Ein Regaletikett fuehrt nach `/a/<id>`; wer von dort auf den Tab
    // „Fahrzeug-Check" wechselt, muss waehlen koennen. Eine Bindung ueber
    // `zielId` OHNE Blick auf `zielTyp` haette hier die Artikel-Id fuer eine
    // Fahrzeug-Id gehalten — und gar kein Fahrzeug mehr gefunden.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    t.db.update(tokens).set({ zielTyp: "artikel", zielId: "fz-1" }).run();
    await mount(await CheckSeite(sp()));
    expect(exists("[data-rolle='wahl']")).toBe(true);
    expect(exists("[data-rolle='flow']")).toBe(false);
  });

  it("faellt auf die WAHL zurueck, wenn das gebundene Fahrzeug stillgelegt ist", async () => {
    /*
     * Ein laminiertes Kaertchen ueberlebt die Stilllegung seines Fahrzeugs, und
     * die Verwaltung raeumt es nicht zwingend nach. Eine Sackgasse waere hier
     * der teuerste Ausgang: die Helferin steht im Fahrzeug und kaeme mit einem
     * gueltigen Kaertchen nirgendwohin.
     *
     * ⚠️ Zulaessig ist der Rueckfall NUR, weil die Bindung eine Anzeige-
     * Entscheidung ist und kein Riegel. Waere sie ein Riegel, oeffnete genau
     * diese Zeile ihn wieder — dann gehoerte hier ein Leerzustand hin.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-alt", false)]);
    anFahrzeugBinden("fz-alt");
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-1");
    // ⚠️ KEINE ZUSICHERUNG AUF `data-andere` HIER: nach dem `aktiv`-Filter
    // bleibt genau EINE Einheit uebrig, der Weg faellt also ohnehin aus dem
    // zweiten Grund weg (DRK-376). Sie waere gruen, egal ob die Bindung
    // durchgefallen ist — und genau das soll dieser Test zeigen.
  });

  it("faellt auf die WAHL zurueck, wenn das gebundene Fahrzeug geloescht ist", async () => {
    // Der zweite Zweig desselben Randfalls: `tokens.ziel_id` traegt keinen
    // Fremdschluessel (`_db/schema.ts`, „bewusst polymorph, OHNE FK"), die Zeile
    // kann also ins Leere zeigen.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("gibt-es-nicht");
    await mount(await CheckSeite(sp()));
    expect(exists("[data-rolle='wahl']")).toBe(true);
    expect(sollFuer).not.toHaveBeenCalled();
  });

  it("laedt fuer das gebundene Fahrzeug GENAU EINMAL, alle vier Lesepfade", async () => {
    // Der Schnitt aus Falle 15 bleibt: es wandert nur EIN Fahrzeug in den
    // RSC-Payload, nicht die Bestueckung der ganzen Organisation.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    anFahrzeugBinden("fz-3");
    await mount(await CheckSeite(sp()));
    for (const [name, spion] of [
      ["sollFuerFahrzeug", sollFuer], ["geraeteFuerLagerort", geraeteFuer],
      ["o2FlaschenFuerLagerort", flaschenFuer], ["verfallFuerLagerort", verfallFuer],
    ] as const) {
      expect(spion, name).toHaveBeenCalledTimes(1);
      expect(spion, name).toHaveBeenCalledWith(t.db, "fz-3");
    }
  });

  it("leitet NICHT um — auch nicht, um `?fz=` geradezuziehen", async () => {
    // §7.11: ein `redirect()` waere eine zusaetzliche Anfrage und ein
    // geschriebener Pfad mehr. Die Seite rendert das richtige Fahrzeug, die URL
    // bleibt wie sie ist.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-1" })));
    expect(umleitungen).toEqual([]);
  });
});

describe("/helfer/check — der uebergangene Scan (DRK-373)", () => {
  /*
   * DIE FRAGE, DIE DIESER BLOCK BEANTWORTET: erfaehrt die Person, dass ihr Scan
   * nicht gegolten hat? Die Bindung schlaegt den Scan seit DRK-302/DRK-312 —
   * bis DRK-373 SCHWEIGEND. Sie las in der Ueberschrift den Namen ihrer
   * gebundenen Einheit und musste selbst schliessen, dass das nicht die ist, vor
   * der sie steht; bei „RTW 1" neben „RTW 2" merkt das niemand, und gezaehlt
   * wuerde der Inhalt der einen in das Buch der anderen.
   *
   * ⚠️ ZWEI EINGAENGE, EINE ZUSAGE. `gescannt=` setzt die Ortsetikett-Weiche
   * (`_lib/ortZiel.ts`), `?fz=` kann auch von Hand kommen — aus Serversicht
   * sind beide Nutzereingabe, derselbe Vorrang gilt, also gehoert dieselbe
   * Auskunft dazu (offene Frage 3 des Tickets). Jeder Test unten laeuft deshalb
   * gegen BEIDE Eingaenge, wo er kann.
   */

  it("nennt beide Einheiten, wenn das Etikett einer FREMDEN gescannt wurde", async () => {
    // Der Weg ueber `/o/<B>`: `fz` traegt die gebundene, `gescannt` die
    // gemeinte Einheit.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-1" })));
    const hinweis = query("[data-rolle='scan-hinweis']");
    expect(hinweis.getAttribute("data-gescannt")).toBe("fz-1");
    expect(hinweis.getAttribute("data-gezeigt")).toBe("fz-2");
  });

  it("nennt beide Einheiten auch bei einem von HAND getippten `?fz=`", async () => {
    // Offene Frage 3: derselbe Vorrang, also dieselbe Auskunft. Ohne
    // `gescannt=` ist `fz` selbst die gemeinte Einheit.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-1" })));
    const hinweis = query("[data-rolle='scan-hinweis']");
    expect(hinweis.getAttribute("data-gescannt")).toBe("fz-1");
    expect(hinweis.getAttribute("data-gezeigt")).toBe("fz-2");
  });

  /**
   * ⚠️ AK 3 — WER SEIN EIGENES ETIKETT SCANNT, SIEHT NICHTS. Der Normalweg:
   * Kaertchen an der Einheit, Etikett an derselben Einheit. Ein Hinweis hier
   * waere nicht bloss Ballast, er waere FALSCH — und weil er den Normalfall
   * trifft, lernte man ihn in einer Woche zu uebersehen.
   */
  it("schweigt, wenn das Etikett der GEBUNDENEN Einheit gescannt wurde", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    const faelle: Record<string, string>[] = [{ fz: "fz-2" }, { fz: "fz-2", gescannt: "fz-2" }];
    for (const params of faelle) {
      await mount(await CheckSeite(sp(params)));
      expect(exists("[data-rolle='scan-hinweis']"), JSON.stringify(params)).toBe(false);
      await unmount();
    }
  });

  it("schweigt, wenn gar kein Fahrzeug verlangt wurde", async () => {
    // Der Scan des KAERTCHENS selbst (`/t/<code>` → `?fz=<gebundene>`) und ein
    // nackter Aufruf von `/helfer/check`: es wurde nichts uebergangen.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp()));
    expect(exists("[data-rolle='scan-hinweis']")).toBe(false);
  });

  /**
   * ⚠️ AK 4 — OHNE BINDUNG AENDERT SICH NICHTS. Wer ungebunden mit `?fz=`
   * kommt, hat seine Einheit selbst gewaehlt; ihm wird nichts uebergangen, und
   * ein Hinweis behauptete das Gegenteil.
   *
   * ⚠️ UND DER ZWEITE FALL IST DER TEURERE: ein ungebundenes Kaertchen mit
   * einem `gescannt=`, das jemand selbst an die Adresse haengt. Die Bedingung
   * MUSS an der Bindung haengen und nicht am Parameter — sonst zeigte eine
   * gebaute URL einem Konto-Zugang einen Hinweis ueber eine Bindung, die es
   * nicht gibt.
   */
  it("zeigt OHNE Bindung nichts — auch nicht mit `gescannt=`", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    const faelle: Record<string, string>[] = [{ fz: "fz-1" }, { fz: "fz-1", gescannt: "fz-2" }];
    for (const params of faelle) {
      await mount(await CheckSeite(sp(params)));
      expect(exists("[data-rolle='scan-hinweis']"), JSON.stringify(params)).toBe(false);
      expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-1");
      await unmount();
    }
  });

  /**
   * ⚠️ EINE EINHEIT, DIE DIE SEITE NICHT KENNT, WIRD NICHT BENANNT — und das
   * ist die richtige Antwort statt eines halben Hinweises. AK 2 verlangt, dass
   * die Auskunft BEIDE Einheiten beim Namen nennt; einen Namen, den die
   * Datenbank nicht hergibt, koennte nur der Suchparameter selbst liefern —
   * Nutzereingabe, ungeprueft auf dem Schirm. Ueber `/o/<id>` ist der Fall
   * ohnehin unerreichbar (dort faellt ein Etikett ohne Ort vorher auf
   * `/helfer`); ueber ein getipptes `?fz=` ist er es nicht.
   */
  it("schweigt bei einer erfundenen oder stillgelegten Einheit", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-alt", false)]);
    anFahrzeugBinden("fz-2");
    const faelle: Record<string, string>[] = [
      { fz: "gibt-es-nicht" }, { fz: "fz-alt" }, { fz: "fz-2", gescannt: "fz-alt" },
    ];
    for (const params of faelle) {
      await mount(await CheckSeite(sp(params)));
      expect(exists("[data-rolle='scan-hinweis']"), JSON.stringify(params)).toBe(false);
      // Und der Check laeuft trotzdem auf der gebundenen Einheit weiter.
      expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
      await unmount();
    }
  });

  /**
   * ⚠️ `gescannt` SCHLAEGT `fz` BEI DER FRAGE „WAS WAR GEMEINT?" — und die
   * Reihenfolge ist nicht beliebig. Auf dem Etikettenweg traegt `fz` bereits
   * die GEBUNDENE Einheit; laese die Seite `fz ?? gescannt`, waere „gemeint"
   * gleich „gebunden" und der Hinweis blieb genau auf dem Weg weg, fuer den er
   * gebaut ist. Beide Parameter zeigen hier auf verschiedene Einheiten, und nur
   * eine Leserichtung ergibt einen Hinweis.
   */
  it("liest `gescannt` als das Gemeinte, nicht `fz`", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-3" })));
    expect(query("[data-rolle='scan-hinweis']").getAttribute("data-gescannt")).toBe("fz-3");
  });

  /**
   * ⚠️ `gescannt` DARF DEN HINWEIS NICHT ABSCHALTEN — Codex-Befund P2 zu
   * `4bb5135`, und der Vorrang aus dem Test darueber war genau die Luecke.
   * `gescannt ?? fz` nahm `gescannt` BEDINGUNGSLOS, obwohl beide Parameter
   * Nutzereingabe sind: mit `?fz=B&gescannt=A` an einem Kaertchen auf A wurde
   * „gemeint" gleich „gebunden", und der Hinweis fiel weg — obwohl B
   * uebergangen wurde. Der Hinweis liess sich also per Adresse abschalten,
   * und das ist der Ausgang, gegen den dieses Ticket geschrieben ist.
   *
   * Die Bedingung ist die FORM des echten Weges: `ortZielPfad` schreibt `fz`
   * immer als die gebundene Einheit. Traegt `fz` etwas anderes, ist `fz` selbst
   * die uebergangene — hier also B.
   */
  it("laesst sich mit `gescannt` NICHT abschalten", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-1");
    // `fz` zeigt auf fz-2, `gescannt` auf die gebundene fz-1.
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-1" })));
    const hinweis = query("[data-rolle='scan-hinweis']");
    expect(hinweis.getAttribute("data-gescannt")).toBe("fz-2");
    expect(hinweis.getAttribute("data-gezeigt")).toBe("fz-1");
  });

  /**
   * ⚠️ UND ER DARF KEINE EINHEIT BENENNEN, DIE NIEMAND GESCANNT HAT — dieselbe
   * Ursache, die teurere Haelfte. Mit `?fz=B&gescannt=C` an einem Kaertchen auf
   * A nannte der Hinweis C, und C kam in dem Vorgang gar nicht vor: eine
   * falsche Auskunft auf einer Datenflaeche, schlimmer als das Schweigen, das
   * dieses Ticket behebt. Uebergangen wurde B, und B gehoert dort hin.
   */
  it("benennt nicht die Einheit, die ein fremdes `gescannt` behauptet", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    anFahrzeugBinden("fz-1");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-3" })));
    const hinweis = query("[data-rolle='scan-hinweis']");
    expect(hinweis.getAttribute("data-gescannt")).toBe("fz-2");
    expect(hinweis.getAttribute("data-gezeigt")).toBe("fz-1");
  });

  /**
   * Ein `?gescannt=` OHNE `fz` entsteht nirgends — `ortZielPfad` schreibt immer
   * beide — und behauptet keine uebergangene Einheit: die Adresse hat gar nicht
   * versucht, woandershin zu fuehren. Also kein Hinweis, und der Check laeuft
   * auf der gebundenen Einheit weiter.
   */
  it("schweigt bei `gescannt=` ohne `fz`", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-1");
    await mount(await CheckSeite(sp({ gescannt: "fz-2" })));
    expect(exists("[data-rolle='scan-hinweis']")).toBe(false);
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-1");
  });

  /**
   * ⚠️ DER HINWEIS STEHT IM RAHMEN UND VOR DEM FLOW.
   *
   * Im Rahmen: ausserhalb faenden die `--lb-*`-Variablen ihn nicht, und der
   * Fehler waere STILL — eine nicht aufloesbare CSS-Variable ist gueltiges CSS
   * und faellt auf `transparent` zurueck (Falle 2).
   *
   * Vor dem Flow: der Flow ist eine Client-Insel mit vier Phasen. Ein Hinweis
   * DARIN muesste an vier Stellen stehen und faellt bei der naechsten Phase an
   * einer davon weg; ein Hinweis DANACH stuende unter der Zaehlliste, also dort,
   * wo im Zaehlschritt niemand mehr hinsieht.
   */
  it("haengt den Hinweis in den Rahmen, VOR den Flow", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-1" })));
    const rahmen = query("[data-rolle='rahmen']");
    const hinweis = query("[data-rolle='scan-hinweis']");
    const flow = query("[data-rolle='flow']");
    expect(rahmen.contains(hinweis)).toBe(true);
    expect(hinweis.contains(flow)).toBe(false);
    // `DOCUMENT_POSITION_FOLLOWING` = 4: der Flow kommt NACH dem Hinweis.
    expect(hinweis.compareDocumentPosition(flow) & 4).toBe(4);
  });

  /**
   * Der Hinweis aendert an der Begrenzung NICHTS — er beschreibt sie nur. Die
   * Seite laedt weiter genau EIN Fahrzeug, und zwar das gebundene (Falle 15,
   * DRK-302). Ohne diese Zeile waere der naheliegendste „Komfort"-Handgriff,
   * neben dem Hinweis auch noch die Daten der gescannten Einheit
   * mitzuladen — und damit stuenden zwei Bestaende auf einem Schirm.
   */
  it("laedt trotz Hinweis nur die GEBUNDENE Einheit", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-1" })));
    for (const [name, spion] of [
      ["sollFuerFahrzeug", sollFuer], ["geraeteFuerLagerort", geraeteFuer],
      ["o2FlaschenFuerLagerort", flaschenFuer], ["verfallFuerLagerort", verfallFuer],
    ] as const) {
      expect(spion, name).toHaveBeenCalledTimes(1);
      expect(spion, name).toHaveBeenCalledWith(t.db, "fz-2");
    }
  });

  it("leitet auch dafuer NICHT um", async () => {
    // §7.11 gilt unveraendert: die Adresse bleibt stehen, samt `gescannt=`.
    // Ein `redirect()`, das den Parameter „aufraeumt", loeschte den Hinweis
    // beim ersten Neuladen.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: "fz-1" })));
    expect(umleitungen).toEqual([]);
  });
});

describe("/helfer/check — der doppelte Suchparameter (Codex P2 zu PR #186)", () => {
  /*
   * NEXTS `searchParams` IST `string | string[] | undefined`, unabhaengig
   * davon, was die Seite als Typ hinschreibt. Bei `?gescannt=b&gescannt=b`
   * verglich die Seite ein ARRAY mit einer Id, traf nie, und der Hinweis
   * verschwand STILL — der Ausgang, gegen den DRK-373 geschrieben ist.
   *
   * ⚠️ DIESE FAELLE SIND NUR SCHREIBBAR, WEIL `sp()` ARRAYS ANNIMMT. Mit der
   * engeren Signatur waere der Befund typseitig unpruefbar geblieben, und genau
   * so ist er entstanden: die Verengung verbirgt den Laufzeitwert, statt ihn zu
   * aendern.
   */

  it("nennt beide Einheiten auch bei DOPPELTEM `gescannt`", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: ["fz-1", "fz-1"] })));
    expect(query("[data-rolle='scan-hinweis']").getAttribute("data-gescannt")).toBe("fz-1");
  });

  /**
   * ⚠️ ZWEI VERSCHIEDENE WERTE SIND EIN WIDERSPRUCH, KEINE WAHL — dieselbe
   * Bedeutung wie `zaehlOrtAus` (DRK-337). Den ersten zu nehmen hiesse, sich
   * still fuer eine von zwei Anweisungen zu entscheiden, und auf dem Schirm
   * stuende nichts, was sagt, welche. Der Hinweis benennt dann lieber nichts.
   */
  it("schweigt bei WIDERSPRECHENDEM `gescannt`", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp({ fz: "fz-2", gescannt: ["fz-1", "fz-3"] })));
    expect(exists("[data-rolle='scan-hinweis']")).toBe(false);
    // Und der Check laeuft trotzdem auf der gebundenen Einheit weiter.
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
  });

  it("waehlt bei doppeltem `?fz=` auf DENSELBEN Wert dieses Fahrzeug", async () => {
    // Vorher fiel das still in die Wahl: das Array traf keine Id. Jetzt ist es
    // eine Wahl — derselbe Wert zweimal ist keine Mehrdeutigkeit.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: ["fz-2", "fz-2"] })));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
  });

  it("faellt bei WIDERSPRECHENDEM `?fz=` auf die Wahl zurueck", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: ["fz-1", "fz-2"] })));
    expect(exists("[data-rolle='wahl']")).toBe(true);
    expect(exists("[data-rolle='flow']")).toBe(false);
  });

  /**
   * ⚠️ UND DER LEERE PARAMETER IST KEIN WERT. `?fz=` ergibt die leere
   * Zeichenkette; die Seite behandelte sie sonst als „Id nicht gefunden" —
   * dieselbe Wirkung, aber aus dem falschen Grund, und der naechste Leser sucht
   * den Fehler in der Fahrzeugliste.
   */
  it("behandelt ein leeres `?fz=` wie keine Angabe", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "" })));
    expect(exists("[data-rolle='wahl']")).toBe(true);
  });
});

describe("/helfer/check — der letzte Check (DRK-306, AK1)", () => {
  /**
   * `lesepfade/checks` ist BEWUSST KEINE ATTRAPPE — anders als die vier
   * Fahrzeug-Lesepfade daneben. Der Punkt dieses Blocks ist nicht, dass die
   * Seite irgendeine Funktion ruft, sondern dass aus einer ECHTEN Zeile in
   * `checks` ein zonenrichtiger TEXT wird. Gegen eine Attrappe waere beides
   * eine Zusicherung gegen die Attrappe.
   *
   * Die `lagerorte`-Zeile ist trotzdem noetig: `checks.fahrzeug_id` traegt
   * einen Fremdschluessel, und die Fahrzeugliste daneben ist eine Attrappe.
   */
  function checkAnlegen(fahrzeugId: string, at: Date, id = "chk-1"): void {
    t.db.insert(lagerorte).values(
      { id: fahrzeugId, name: fahrzeugId.toUpperCase(), typ: "fahrzeug", kennung: null, aktiv: true })
      .onConflictDoNothing().run();
    t.db.insert(checks).values({
      id, fahrzeugId, quelleTyp: "token", quelleId: "482-137",
      startedAt: at, completedAt: at, ergebnis: null,
    }).run();
  }

  it("reicht den Zeitpunkt als TEXT in Europe/Berlin — kein Date an die Insel", async () => {
    /*
     * ⚠️ DER TYP IST DIE ZUSAGE. Ein `Date` serialisiert klaglos ueber die
     * RSC-Grenze und wird dann in der Zone des GERAETS formatiert — auf einem
     * privaten Telefon im Ausland stuende der Zeitpunkt um Stunden daneben, und
     * kein Tor meldete etwas. 06:12 UTC sind 08:12 Berliner Sommerzeit; ein
     * durchgereichtes `Date` liefe hier unter der Prozesszone des Testlaufs.
     */
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    checkAnlegen("fz-1", new Date("2026-09-14T06:12:00Z"));
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-letzter-check"))
      .toBe("14.09.2026, 08:12");
    expect(query("[data-rolle='flow']").getAttribute("data-letzter-check-typ"))
      .toBe("string");
  });

  it("reicht `null` fuer ein Fahrzeug ohne Check — nicht einen leeren Text", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-letzter-check")).toBe("null");
    expect(query("[data-rolle='flow']").getAttribute("data-letzter-check-typ"))
      .toBe("object");
  });

  it("nimmt den Check DIESES Fahrzeugs, nicht den juengsten der Organisation", async () => {
    // Ein Blick in die falsche Zeile faellt hier besonders spaet auf: die Zahl
    // sieht plausibel aus, und sie ist bei nur einem Fahrzeug im Seed sogar
    // richtig.
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    checkAnlegen("fz-1", new Date("2026-09-14T06:12:00Z"), "chk-1");
    checkAnlegen("fz-2", new Date("2026-09-20T06:12:00Z"), "chk-2");
    await mount(await CheckSeite(sp({ fz: "fz-1" })));
    expect(query("[data-rolle='flow']").getAttribute("data-letzter-check"))
      .toBe("14.09.2026, 08:12");
  });
});

/**
 * DRK-305 — DIESELBE SEITE, ZWEITER EINSTIEG.
 *
 * Das Kärtchen wird hier abgeräumt (`cookieWert = undefined`), nicht ergänzt:
 * geprüft wird der Zustand „angemeldet, nichts gescannt" — der Weg über
 * „Check durchführen" in der Verwaltungsnavigation.
 */
describe("DRK-305 — der angemeldete Einstieg", () => {
  beforeEach(() => {
    cookieWert = undefined;
    angemeldet = { sub: "sub-42", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };
  });

  it("bietet die VOLLE Fahrzeugwahl an — keine Bindung, kein Kärtchen", async () => {
    // Der Satz aus der User Story, als Zusicherung: „damit ich nicht auf ein
    // einzelnes gescanntes Fahrzeug beschränkt bin".
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2"), FZ("fz-3")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='wahl']").getAttribute("data-anzahl")).toBe("3");
  });

  it("zeigt im Kopf den NAMEN statt eines Token-Codes", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp()));
    const rahmen = query("[data-rolle='rahmen']");
    const etikett = rahmen.getAttribute("data-etikett");
    expect(etikett).toBe("Angemeldet: A. Verwaltung");
    // Kein Ablauf: der Rahmen zeigt darum keine Restzeit und keinen
    // Beenden-Knopf, sondern den Weg zurueck in die Verwaltung.
    expect(rahmen.getAttribute("data-laeuftab")).toBe("kein-ablauf");
    // Und ausdrücklich NICHT die Kennung: ein `sub` auf dem Schirm sagt
    // niemandem etwas.
    expect(etikett).not.toContain("sub-42");
  });

  it("`?fz=` wählt vor und meldet den Flow als UNGEBUNDEN", async () => {
    /*
     * Der Weg vom Fahrzeugblatt („Check durchführen" an einem einzelnen
     * Fahrzeug). Die Vorauswahl greift — aber die Bindung bleibt aus, und weil
     * es eine zweite aktive Einheit gibt, bietet der Flow den Ausweg „Andere
     * Einheit" weiterhin an. Genau darin unterscheidet sich dieser Einstieg vom
     * gescannten (DRK-302).
     */
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "fz-2" })));
    expect(query("[data-rolle='flow']").getAttribute("data-fz")).toBe("fz-2");
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("true");
  });

  it("ein stillgelegtes `?fz=` fällt auf die Wahl zurück, nicht in eine Sackgasse", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    await mount(await CheckSeite(sp({ fz: "fz-weg" })));
    expect(exists("[data-rolle='wahl']")).toBe(true);
  });

  it("OHNE die Gruppe bleibt es beim Gate — die Seite rendert NICHT", async () => {
    // Die Anmeldung allein öffnet nichts. Das Prädikat ist dieselbe EINE Stufe,
    // die auch `/verwaltung` gatet — kein zweites Rollenkonzept (DRK-305).
    angemeldet = { sub: "sub-99", groups: ["andere"], name: "B. Fremd", email: null };
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    await expect(CheckSeite(sp())).rejects.toThrow("NEXT_REDIRECT");
    expect(umleitungen).toEqual(["/"]);
  });

  it("ein GÜLTIGES Kärtchen gewinnt weiterhin gegen die Anmeldung", async () => {
    /*
     * Die Reihenfolge aus `_lib/helferZugang.ts`, hier an der Seite belegt: wer
     * ein Fahrzeug-Kärtchen gescannt hat, steht vor genau diesem Fahrzeug —
     * auch wenn er nebenbei angemeldet ist. Käme das Konto zuerst, verschwände
     * die Bindung aus DRK-302 für jede angemeldete Person.
     */
    cookieWert = GUELTIGES_COOKIE;
    fahrzeuge.mockReturnValue([FZ("fz-1"), FZ("fz-2")]);
    anFahrzeugBinden("fz-2");
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-andere")).toBe("false");
    expect(query("[data-rolle='rahmen']").getAttribute("data-etikett")).toBe(ETIKETT);
  });
});

describe("/helfer/check — Kurzcheck oder Vollcheck (IDA-222)", () => {
  const plombe = (id: string, nummer: string | null, fachLabel: string | null) =>
    t.db.insert(plomben).values({
      id, lagerortId: "fz-1", bezeichnung: `Plombe ${id}`, fachLabel, nummer,
      gesetztAt: nummer ? new Date() : null, createdAt: new Date(),
    }).run();

  beforeEach(() => {
    t.db.insert(lagerorte).values({
      id: "fz-1", name: "FZ-1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug",
    }).run();
  });

  it("fragt nach der Art, sobald es etwas zu zaehlen gibt", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1"), POS("sp-2", "a2")]);
    await mount(await CheckSeite(sp()));
    expect(exists("[data-rolle='flow']")).toBe(false);
    const wahl = query("[data-rolle='art-wahl']");
    expect(wahl.getAttribute("data-fz")).toBe("fz-1");
    expect(JSON.parse(wahl.getAttribute("data-kurz")!)).toEqual({
      positionen: 2, plomben: 0, abgedeckt: 0, gesamt: 2, geraete: 0,
    });
  });

  it("fragt NICHT, wenn es nichts zu zaehlen gibt — dann ist es ein Vollcheck", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue([GERAET("g-1")]);
    await mount(await CheckSeite(sp()));
    expect(exists("[data-rolle='art-wahl']")).toBe(false);
    expect(query("[data-rolle='flow']").getAttribute("data-art")).toBe("voll");
  });

  it("ein unbekanntes `?art=` faellt auf die Frage zurueck", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1")]);
    await mount(await CheckSeite(sp({ art: "schnell" })));
    expect(exists("[data-rolle='art-wahl']")).toBe(true);
  });

  it("der Kurzcheck bekommt die Stichprobe und jede Plombe, mit Nummer wo bekannt (IDA-432)", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1"), POS("sp-2", "a2")]);
    plombe("pl-steht", "12 345", "Fach 9");
    plombe("pl-nie", null, "Fach 8");
    plombe("pl-ohne-fach", "777", null);
    await mount(await CheckSeite(sp({ art: "kurz" })));
    const flow = query("[data-rolle='flow']");
    expect(flow.getAttribute("data-art")).toBe("kurz");
    expect(Object.keys(JSON.parse(flow.getAttribute("data-stichprobe")!)).sort()).toEqual(["sp-1", "sp-2"]);
    const pl = JSON.parse(flow.getAttribute("data-plomben")!) as { id: string; erwartet: string | null }[];
    // IDA-432: jede Plombe wird abgelesen, auch eine ohne Fach
    expect(pl.map((p) => [p.id, p.erwartet]))
      .toEqual([["pl-nie", null], ["pl-ohne-fach", "777"], ["pl-steht", "12345"]]);
  });

  /*
   * IDA-447 — sechs Geräte, eines davon Pflicht: der Kurzcheck nimmt das Pflichtgerät und vier im
   * Wechsel, eines bleibt für den nächsten. Nie geprüft sind sie alle; der Grund sagt es.
   */
  const SECHS = () => ["g-1", "g-2", "g-3", "g-4", "g-5", "g-6"]
    .map((id) => ({ ...GERAET(id), immerPruefen: id === "g-1" }));

  it("eine Einheit NUR mit Geräten bekommt die Wahl, sobald der Kurzcheck nicht alle nimmt (IDA-447)", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(SECHS());
    await mount(await CheckSeite(sp()));
    const wahl = query("[data-rolle='art-wahl']");
    expect(JSON.parse(wahl.getAttribute("data-kurz")!)).toMatchObject({ positionen: 0, geraete: 5 });
    expect(wahl.getAttribute("data-geraete-gesamt")).toBe("6");
    expect(wahl.getAttribute("data-sauerstoff")).toBe("false");
  });

  it("der Kurzcheck bekommt das Pflichtgerät und vier im Wechsel, je mit Grund (IDA-447)", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(SECHS());
    await mount(await CheckSeite(sp({ art: "kurz" })));
    const flow = query("[data-rolle='flow']");
    const ids = flow.getAttribute("data-geraete-ids")!.split(",");
    expect(ids).toHaveLength(5);
    expect(ids).toContain("g-1");
    const gruende = JSON.parse(flow.getAttribute("data-geraete-gruende")!) as string[];
    expect(gruende[ids.indexOf("g-1")]).toBe("Wird jedes Mal geprüft");
    expect(gruende.filter((g) => g === "Noch nie geprüft")).toHaveLength(4);
    expect(flow.getAttribute("data-geraete-uebrig")).toBe("1");
  });

  it("der Vollcheck bekommt alle Geräte, ohne Grund und ohne Rest (IDA-447)", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(SECHS());
    await mount(await CheckSeite(sp({ art: "voll" })));
    const flow = query("[data-rolle='flow']");
    expect(flow.getAttribute("data-geraete-ids")).toBe("g-1,g-2,g-3,g-4,g-5,g-6");
    expect(JSON.parse(flow.getAttribute("data-geraete-gruende")!)).toEqual(Array(6).fill(null));
    expect(flow.getAttribute("data-geraete-uebrig")).toBe("0");
  });

  it("der Vollcheck bekommt alle Plomben, aber keine Nummer und keine Stichprobe", async () => {
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    sollFuer.mockReturnValue([POS("sp-1", "a1")]);
    plombe("pl-steht", "12345", "Fach 9");
    await mount(await CheckSeite(sp({ art: "voll" })));
    const flow = query("[data-rolle='flow']");
    expect(flow.getAttribute("data-stichprobe")).toBe("null");
    expect(JSON.parse(flow.getAttribute("data-plomben")!)).toEqual([
      { id: "pl-steht", bezeichnung: "Plombe pl-steht", fachLabel: "Fach 9", erwartet: null },
    ]);
  });
});

describe("/helfer/check — Schritt „Fahrzeug“ (IDA-449)", () => {
  const einheit = (einheitenart: "fahrzeug" | "tasche" | null) =>
    t.db.insert(lagerorte).values({ id: "fz-1", name: "FZ-1", typ: "fahrzeug", aktiv: true, einheitenart }).run();

  it("reicht einer Einheit der Art Fahrzeug die Liste — ohne Verknüpfung ohne Kilometerstand", async () => {
    einheit("fahrzeug");
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue([GERAET("g-1")]);
    await mount(await CheckSeite(sp()));
    expect(JSON.parse(query("[data-rolle='flow']").getAttribute("data-fahrzeug-pruefung")!))
      .toEqual({ art: "fahrzeug", kmAkte: null });
  });

  /*
   * IDA-461 — der Erste-Hilfe-Kasten gehört zum Schritt „Fahrzeug" und damit zu jedem Check: er wird
   * nicht gezogen und nimmt keinem Gerät den Platz im Wechsel.
   */
  const MIT_KASTEN = () => [
    ...["g-1", "g-2", "g-3", "g-4", "g-5", "g-6"].map((id) => ({ ...GERAET(id), immerPruefen: id === "g-1" })),
    { ...GERAET("g-eh"), typ: "objekt" as const, name: "KFZ-Verbandkasten", mtkFaellig: null, ablaufdatum: "2031-05-31" },
  ];

  it("der Kurzcheck eines Fahrzeugs bekommt den Erste-Hilfe-Kasten immer, zusätzlich zu den gezogenen (IDA-461)", async () => {
    einheit("fahrzeug");
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(MIT_KASTEN());
    await mount(await CheckSeite(sp({ art: "kurz" })));
    const flow = query("[data-rolle='flow']");
    const ids = flow.getAttribute("data-geraete-ids")!.split(",");
    expect(ids).toHaveLength(6);
    expect(ids).toContain("g-eh");
    const gruende = JSON.parse(flow.getAttribute("data-geraete-gruende")!) as (string | null)[];
    expect(gruende[ids.indexOf("g-eh")]).toBeNull();
    expect(gruende.filter((g) => g !== null)).toHaveLength(5);
    expect(flow.getAttribute("data-geraete-uebrig")).toBe("1");
  });

  it("die Wahl zählt den Kasten nicht zu den Geräten im Wechsel (IDA-461)", async () => {
    einheit("fahrzeug");
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(MIT_KASTEN());
    await mount(await CheckSeite(sp()));
    const wahl = query("[data-rolle='art-wahl']");
    expect(JSON.parse(wahl.getAttribute("data-kurz")!)).toMatchObject({ geraete: 5 });
    expect(wahl.getAttribute("data-geraete-gesamt")).toBe("6");
  });

  it("ohne Schritt „Fahrzeug“ ist der Kasten ein Gerät wie jedes andere und läuft im Wechsel mit (IDA-461)", async () => {
    einheit("tasche");
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue(MIT_KASTEN());
    await mount(await CheckSeite(sp({ art: "kurz" })));
    const flow = query("[data-rolle='flow']");
    expect(flow.getAttribute("data-geraete-ids")!.split(",")).toHaveLength(5);
    expect(flow.getAttribute("data-geraete-uebrig")).toBe("2");
  });

  it.each(["tasche", null] as const)("reicht einer Einheit der Art %s keinen Schritt", async (art) => {
    einheit(art);
    fahrzeuge.mockReturnValue([FZ("fz-1")]);
    geraeteFuer.mockReturnValue([GERAET("g-1")]);
    await mount(await CheckSeite(sp()));
    expect(query("[data-rolle='flow']").getAttribute("data-fahrzeug-pruefung")).toBe("null");
  });
});
