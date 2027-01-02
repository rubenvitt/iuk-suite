import { eq } from "drizzle-orm";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { artikel, checks, geraete, lagerorte, o2Flaschen, sollPositionen, tokens, users }
  from "../../_db/schema";
import { checkHistorie, checkDetail, letzterCheckZeitpunkt } from "./checks";
import { CHECK_GRENZE } from "../grenzen";
import { summiereCheckErgebnis } from "../domain/check";

const NOW = new Date("2026-06-15T10:00:00Z");
let t: TestDb;

const V2 = {
  positionen: [{ sollPositionId: "sp1", artikelId: "a1", soll: 4, ist: 3 }],
  artikel: [{ artikelId: "a1", sollSumme: 4, istSumme: 3, recordedVorher: 5,
              korrektur: -2, nachfuellGewuenscht: 1, nachfuellGebucht: 1 }],
  geraete: [{ geraetId: "g1", vorhanden: false, zustand: "In Ordnung", bemerkung: "fehlt" }],
  flaschen: [{ flascheId: "f-300", druckBar: 150 }],   // OHNE Snapshot!
  verfall: [{ artikelId: "a1", verfall: "2026-07", ampel: "gruen", abgelaufen: false }],
};

/**
 * DIE VERFALLSSCHWELLEN WERDEN AUSDRUECKLICH GEPINNT.
 *
 * Der Pfad ruft `verfallSchwellen()` ohne Argument, liest also `process.env` —
 * und dieser Test behauptet konkrete Ampelwerte. Ein Entwickler mit
 * `LAGERBUCH_VERFALL_ROT_TAGE=7` in seiner Shell bekaeme sonst eine rote Datei
 * mit einer Meldung, die nichts erklaert. Teil 2 hat die Regel in
 * `grenzen.test.ts` aufgeschrieben: „Der Test darf nicht davon abhaengen, was in
 * der Entwicklerumgebung zufaellig gesetzt ist."
 *
 * `vi.stubEnv`/`vi.unstubAllEnvs` ist das etablierte Muster des Repos fuer genau
 * diesen Fall (`core/bootstrap.test.ts`, `devLogin.test.ts`) — `process.env.X = …`
 * scheitert an Nexts `readonly`-Augmentierung.
 *
 * ⚠️ NICHT „vereinfachen". Ohne den Pin ist die Datei rennabhaengig gruen.
 */
function pinneSchwellen(): void {
  vi.stubEnv("LAGERBUCH_VERFALL_ROT_TAGE", "31");
  vi.stubEnv("LAGERBUCH_VERFALL_GELB_TAGE", "56");
}

beforeEach(() => {
  pinneSchwellen();
  t = migrierteTestDb("lagerbuch-lp-checks-");
  t.db.insert(lagerorte).values(
    { id: "rtw-1", name: "RTW 1", typ: "fahrzeug", kennung: "MS-1", aktiv: true }).run();
  t.db.insert(artikel).values(
    { id: "a1", name: "Verband", einheit: "Stk.", fach: "A1",
      mindestbestand: 0, aktiv: true, createdAt: NOW }).run();
  t.db.insert(sollPositionen).values(
    { id: "sp1", fahrzeugId: "rtw-1", fachLabel: "Fach 1", sort: 0,
      artikelId: "a1", soll: 4, templatePositionId: null,
      ueberschrieben: false, entfernt: false }).run();
  t.db.insert(geraete).values(
    { id: "g1", typ: "objekt", name: "Spineboard", lagerortId: "rtw-1",
      aktiv: true, createdAt: NOW, barcode: null, anmerkung: null,
      mtkFaellig: null, beschreibung: null, ablaufdatum: null }).run();
  // 300-bar-Flasche — der Fall, den der ?? 200-Rueckfall still falsch rechnete.
  t.db.insert(o2Flaschen).values(
    { id: "f-300", name: "O2 300", lagerortId: "rtw-1", groesseLiter: 10,
      nennfuelldruckBar: 300, aktiv: true, createdAt: NOW }).run();
  t.db.insert(checks).values(
    { id: "chk-1", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "111-111",
      startedAt: NOW, completedAt: NOW, ergebnis: JSON.stringify(V2) }).run();
});
afterEach(() => {
  t.schliessen();
  vi.unstubAllEnvs();
});

describe("checkHistorie", () => {
  it("liefert die Summen aus summiereCheckErgebnis", () => {
    const z = checkHistorie(t.db).zeilen[0];
    expect(z).toMatchObject({
      fahrzeugName: "RTW 1", positionen: 1, nachgefuellt: 1,
      korrigiert: 2, offen: 0, geraeteAuffaellig: 1, altFormat: false,
    });
  });

  it("zaehlt die Flasche OHNE Snapshot in nichtBewertbar, nicht in flaschenAuffaellig", () => {
    // §5.12: die HISTORIE hat keinen Rueckgriff auf den Flaschenstamm und ist
    // damit der LEICHTERE der beiden Wege in den Rueckfall. Ein Altcheck ueber
    // 300-bar-Flaschen meldete dort systematisch zu wenige auffaellige Flaschen.
    const z = checkHistorie(t.db).zeilen[0];
    expect(z.nichtBewertbar).toBe(1);
    expect(z.flaschenAuffaellig).toBe(0);
  });

  /**
   * DRK-311 — DER VERFASSER WIRD AUFGELOEST, NICHT ROH DURCHGEREICHT.
   *
   * Die drei Herkuenfte gehen verschiedene Wege (`_db/quelle.ts`): das Kaertchen
   * ueber `tokens.code` auf sein Etikett, das Konto ueber `users.id` auf den
   * Namen, „system" auf ein festes Wort. In der Datenbank bleibt die rohe
   * Kennung stehen — nachweisfest —, angezeigt wird der Name.
   */
  it("nennt den Verfasser mit Namen, je nach Herkunft", () => {
    t.db.insert(tokens).values({
      id: "tk1", code: "111-111", label: "Kärtchen RTW 1", aktiv: true,
      createdAt: NOW, createdBy: "sub-anna",
      scopeLagerortId: null, zielTyp: null, zielId: null,
    }).run();
    t.db.insert(users).values(
      { id: "sub-anna", name: "Anna Beispiel", email: null, lastLoginAt: NOW }).run();
    t.db.insert(checks).values([
      { id: "chk-konto", fahrzeugId: "rtw-1", quelleTyp: "oidc", quelleId: "sub-anna",
        startedAt: NOW, completedAt: NOW, ergebnis: JSON.stringify(V2) },
      { id: "chk-system", fahrzeugId: "rtw-1", quelleTyp: "system", quelleId: "boot",
        startedAt: NOW, completedAt: NOW, ergebnis: JSON.stringify(V2) },
    ]).run();

    const nachId = new Map(checkHistorie(t.db).zeilen.map((z) => [z.id, z.wer]));
    expect(nachId.get("chk-1")).toBe("Kärtchen RTW 1");
    expect(nachId.get("chk-konto")).toBe("Anna Beispiel");
    expect(nachId.get("chk-system")).toBe("System");
    // Dieselbe Antwort auf der Detailseite — wer aus der Historie dorthin
    // tippt, soll denselben Namen wiederfinden.
    expect(checkDetail(t.db, "chk-konto", NOW)!.wer).toBe("Anna Beispiel");
  });

  /**
   * ⚠️ „SOWEIT VORHANDEN" HEISST ROHE KENNUNG, NICHT EIN STRICH. Ein geloeschtes
   * Kaertchen oder ein Konto aus dem alten Kennungsraum (§4.13) loest auf
   * nichts auf; „unbekannt" liesse offen, ob niemand es weiss oder niemand es
   * erfasst hat — die rohe Kennung ist wenigstens nachschlagbar.
   */
  it("faellt auf die rohe Kennung zurueck, wenn sie auf nichts auflöst", () => {
    expect(checkHistorie(t.db).zeilen[0].wer).toBe("111-111");
  });

  /**
   * DRK-196, Codex-Review zu PR #210 (P1) — GEMESSEN UND BESTAETIGT.
   *
   * ⛔ DER SCHALTER ALLEIN REICHTE NICHT, und der Grund ist die Reihenfolge:
   * SQLite sortiert NULLs bei `DESC` nach HINTEN (diese Datei schreibt das
   * weiter unten selbst aus, am Fall zu `letzterCheckZeitpunkt`). Die offenen
   * Zeilen standen damit hinter JEDEM abgeschlossenen Check — und `limit(grenze
   * + 1)` schnitt sie ab, bevor sie je gemappt wurden.
   *
   * ⚠️ DIE FOLGE WAR GENAU DAS, WAS DER SCHALTER VERHINDERN SOLLTE: ab
   * `grenze + 1` abgeschlossenen Checks war ein offener Check ueber die
   * Oberflaeche NICHT MEHR ERREICHBAR, obwohl der Schalter gesetzt war. Diese
   * Liste ist der einzige Link auf die Detailseite; damit waeren die
   * importierten Zeilen dauerhaft unsichtbar gewesen — eine Lage, die mit
   * kleinem Seed gruen ist und erst im Betrieb auftritt.
   */
  it("holt offene Checks VOR die Grenze, nicht hinter sie", () => {
    // Drei abgeschlossene Zeilen und eine offene, bei `grenze: 2`. Ohne die
    // Sortierung faellt die offene heraus — mit ihr steht sie vorn.
    for (const [i, id] of ["chk-a", "chk-b", "chk-c"].entries()) {
      t.db.insert(checks).values({
        id, fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "111-111",
        startedAt: new Date(NOW.getTime() - i * 1000),
        completedAt: new Date(NOW.getTime() - i * 1000),
        ergebnis: JSON.stringify(V2),
      }).run();
    }
    t.db.insert(checks).values({
      id: "chk-offen", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "111-111",
      startedAt: NOW, completedAt: null, ergebnis: null,
    }).run();

    const mit = checkHistorie(t.db, { mitOffenen: true, grenze: 2 }).zeilen.map((z) => z.id);
    expect(mit, "der offene Check faellt hinter die Grenze").toContain("chk-offen");

    /*
     * ⚠️ DIE GEGENPROBE, damit die Sortierung nicht die andere Haelfte kaputt
     * macht: ohne Schalter bleibt die Liste rein abgeschlossen, und die Grenze
     * gilt weiter.
     */
    const ohne = checkHistorie(t.db, { grenze: 2 }).zeilen.map((z) => z.id);
    expect(ohne).not.toContain("chk-offen");
    expect(ohne).toHaveLength(2);
  });

  /**
   * DRK-196, Codex-Review zu PR #210 (P2) — die zweite Haelfte der Sortierung.
   *
   * ⛔ DER OFFEN-ZUERST-SCHLUESSEL ORDNET DIE OFFENEN UNTEREINANDER NICHT. Dort
   * ist `completedAt` ueberall NULL; ein blosses `completedAt desc` als zweiter
   * Schluessel laesst sie alle gleich aussehen, und uebrig bleibt der
   * `id`-Tiebreaker — also die Reihenfolge zufaelliger Kennungen. Bei mehreren
   * importierten offenen Checks stuende die Historie damit unchronologisch, und
   * sobald ihre Zahl die Grenze uebersteigt, fielen die NEUEREN heraus.
   *
   * ⚠️ DIE IDs SIND HIER ABSICHTLICH GEGENLAEUFIG ZUR ZEIT gewaehlt: „chk-a" ist
   * die aelteste und stuende bei einer reinen ID-Sortierung vorn. Nur so
   * unterscheidet der Fall die beiden Ordnungen ueberhaupt.
   */
  it("ordnet mehrere laufende Checks nach ihrem Beginn, nicht nach der Kennung", () => {
    const stunde = (h: number) => new Date(`2026-06-15T0${h}:00:00Z`);
    for (const [id, h] of [["chk-a", 1], ["chk-b", 3], ["chk-c", 2]] as const) {
      t.db.insert(checks).values({
        id, fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
        startedAt: stunde(h), completedAt: null, ergebnis: null,
      }).run();
    }

    const offene = checkHistorie(t.db, { mitOffenen: true }).zeilen
      .filter((z) => z.completedAt === null)
      .map((z) => z.id);

    expect(offene, "juengster Beginn zuerst").toEqual(["chk-b", "chk-c", "chk-a"]);
  });

  /**
   * DRK-196, Codex-Review zu PR #210 (P2) — GEMESSEN UND BESTAETIGT.
   *
   * ⛔ DER SCHALTER WURDE VON EINEM DATUM STILL AUSGEHEBELT. Die Grenzen
   * verglichen `completedAt`, und SQL vergleicht NULL mit nichts — sobald also
   * ein Zeitraum gesetzt war, verschwanden die laufenden Checks WIEDER. Das ist
   * dieselbe Unerreichbarkeit wie bei der Mengengrenze, nur mit anderem
   * Ausloeser, und sie faellt noch weniger auf: der Schalter steht ja sichtbar.
   */
  it("laesst einen laufenden Check auch mit gesetztem Zeitraum stehen", () => {
    const BEGONNEN = new Date("2026-06-15T08:00:00Z");
    t.db.insert(checks).values({
      id: "chk-offen-zeit", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: BEGONNEN, completedAt: null, ergebnis: null,
    }).run();

    const imFenster = checkHistorie(t.db, {
      mitOffenen: true,
      von: new Date("2026-06-15T00:00:00Z"),
      bis: new Date("2026-06-16T00:00:00Z"),
    }).zeilen.map((z) => z.id);
    expect(imFenster, "der Zeitraum misst den Beginn, wenn kein Abschluss da ist")
      .toContain("chk-offen-zeit");

    /*
     * ⚠️ DIE GEGENPROBE, ohne die der Fall nur „NULL faellt immer durch" hiesse:
     * liegt der BEGINN ausserhalb, bleibt die Zeile draussen. Der Zeitraum
     * bleibt also ein Filter und wird nicht zur Ausnahme fuer offene Zeilen.
     */
    const davor = checkHistorie(t.db, {
      mitOffenen: true,
      von: new Date("2026-07-01T00:00:00Z"),
    }).zeilen.map((z) => z.id);
    expect(davor).not.toContain("chk-offen-zeit");
  });

  it("filtert nach Fahrzeug und Zeitraum", () => {
    expect(checkHistorie(t.db, { fahrzeugId: "rtw-1" }).zeilen).toHaveLength(1);
    expect(checkHistorie(t.db, { fahrzeugId: "gibtsnicht" }).zeilen).toHaveLength(0);
    expect(checkHistorie(t.db, { von: new Date("2026-07-01T00:00:00Z") }).zeilen).toHaveLength(0);
  });

  it("macht den Deckel BEOBACHTBAR — CHECK_GRENZE + 1", () => {
    // §5.14.3, der strengere Fall: die Checks-Seite nennt ihre 50 heute an KEINER
    // Stelle.
    for (let i = 0; i < CHECK_GRENZE; i++) {
      t.db.insert(checks).values({
        id: `c${i}`, fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
        startedAt: NOW, completedAt: NOW, ergebnis: "[]",
      }).run();
    }
    const h = checkHistorie(t.db);
    expect(h.zeilen).toHaveLength(CHECK_GRENZE);
    expect(h.mehrVorhanden).toBe(true);
  });

  it("meldet bei EXAKT CHECK_GRENZE Zeilen mehrVorhanden FALSE", () => {
    /**
     * ⚠️ DER GEGENFALL ZUM DECKEL-TEST DARUEBER, und er ist der eigentlich
     * scharfe: ohne ihn ueberlebt die Mutation `rows.length > grenze` →
     * `>= grenze`, weil kein Fall mit EXAKT `GRENZE` Zeilen existiert. Ihre Folge
     * ist genau die Fehlaussage, gegen die §5.14.3 gebaut wurde — „Neueste 50 von
     * mehr Treffern", obwohl die Grenze gar nicht griff. `journal.test.ts:37`
     * fuehrt denselben Gegenfall.
     *
     * `chk-1` steht schon in der Fixture, also werden `CHECK_GRENZE − 1`
     * ergaenzt.
     */
    for (let i = 0; i < CHECK_GRENZE - 1; i++) {
      t.db.insert(checks).values({
        id: `g${i}`, fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
        startedAt: NOW, completedAt: NOW, ergebnis: "[]",
      }).run();
    }
    const h = checkHistorie(t.db);
    expect(h.zeilen).toHaveLength(CHECK_GRENZE);
    expect(h.mehrVorhanden).toBe(false);
  });

  it("sortiert completedAt DESC mit id-Tiebreaker", () => {
    // Dieselbe Sekundengranularitaet wie im Journal (§5.14.4).
    t.db.insert(checks).values({
      id: "chk-2", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW, ergebnis: "[]",
    }).run();
    expect(checkHistorie(t.db).zeilen.map((z) => z.id)).toEqual(["chk-2", "chk-1"]);
  });
});

describe("checkDetail — stabile Positions-IDs", () => {
  it("übernimmt für neue V2-Einträge die sollPositionId unverändert", () => {
    const position = checkDetail(t.db, "chk-1", NOW)!.positionen[0];

    expect(position.id).toBe("sp1");
  });

  it("vergibt Legacy-V2-Einträgen stabile IDs je Vorkommen desselben Fingerprints", () => {
    t.db.insert(checks).values({
      id: "chk-legacy", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW,
      ergebnis: JSON.stringify({
        positionen: [
          { artikelId: "a1", soll: 9, ist: 9 },
          { artikelId: "a1", soll: 4, ist: 3 },
          { artikelId: "a1", soll: 2, ist: 1 },
          { artikelId: "a1", soll: 4, ist: 3 },
        ],
        artikel: [], geraete: [], flaschen: [], verfall: [],
      }),
    }).run();

    const beimErstenLesen = checkDetail(t.db, "chk-legacy", NOW)!.positionen.map((p) => p.id);
    const beimZweitenLesen = checkDetail(t.db, "chk-legacy", NOW)!.positionen.map((p) => p.id);

    expect(beimErstenLesen).toEqual([
      "legacy:chk-legacy:a1:9:9:0",
      "legacy:chk-legacy:a1:4:3:0",
      "legacy:chk-legacy:a1:2:1:0",
      "legacy:chk-legacy:a1:4:3:1",
    ]);
    expect(beimZweitenLesen).toEqual(beimErstenLesen);
    expect(new Set(beimErstenLesen).size).toBe(beimErstenLesen.length);
  });
});

describe("checkDetail — der Nennfuelldruck wird NICHT geraten (§5.12)", () => {
  it("greift auf den FLASCHENSTAMM zurueck, wenn der Snapshot fehlt", () => {
    // Die Kette `e.nennfuelldruckBar ?? f?.nennfuelldruckBar ?? null`. Die
    // 300-bar-Flasche existiert noch → 150/300 = 50 % → gruen.
    const f = checkDetail(t.db, "chk-1", NOW)!.flaschen[0];
    expect(f.nennfuelldruckBar).toBe(300);
    expect(f.prozent).toBe(50);
    expect(f.ampel).toBe("gruen");
    expect(f.niedrig).toBe(false);
  });

  it("liefert null statt 200, wenn Snapshot UND Stamm fehlen", () => {
    /**
     * ⚠️ DIE MUTATION, DIE DAS FAENGT (§5.19.3): den `?? null` wieder auf `?? 200`
     * setzen. Fuer eine 300-bar-Flasche erschienen 150 bar als 75 % statt der
     * wahren 50 %, und die Ampel spraenge von gelb auf gruen.
     */
    t.db.delete(o2Flaschen).run();
    const f = checkDetail(t.db, "chk-1", NOW)!.flaschen[0];
    expect(f.nennfuelldruckBar).toBeNull();
    expect(f.prozent).toBeNull();
    expect(f.ampel).toBeNull();
    expect(f.name).toBe("(gelöschte Flasche)");
  });

  it("zaehlt eine unbewertbare Flasche in nichtBewertbar, NICHT in flaschenAuffaellig", () => {
    t.db.delete(o2Flaschen).run();
    const d = checkDetail(t.db, "chk-1", NOW)!;
    expect(d.summe.nichtBewertbar).toBe(1);
    expect(d.summe.flaschenAuffaellig).toBe(0);
  });

  it("ueberschreibt die Flaschenzaehler der Summe in die SICHERE Richtung, wenn der Stamm mehr weiss", () => {
    /**
     * Der diskriminierende Fall fuer die zweite Entscheidung, die diese Datei
     * traegt: `summiereCheckErgebnis` (T40) kennt den Flaschenstamm NICHT und
     * zaehlt eine Flasche ohne JSON-Snapshot immer als "nicht bewertbar" — auch
     * dann, wenn der Stamm die Flasche noch kennt und der Druck tatsaechlich
     * niedrig ist. Das Detail rechnet die volle Kette und ueberschreibt die
     * beiden Zaehler: aus "nicht bewertbar" wird "auffaellig".
     *
     * f-300 lebt hier WEITER (kein delete) — 50 bar / 300 bar = 17 % → rot →
     * niedrig. Ohne die Ueberschreibung in checks.ts bliebe die Summe bei T40s
     * (0, 1) stehen; SIE MUSS (1, 0) werden.
     */
    const ergebnisMitNiedrigemDruck = JSON.stringify({
      ...V2,
      flaschen: [{ flascheId: "f-300", druckBar: 50 }],
    });
    t.db.insert(checks).values({
      id: "chk-druck-niedrig", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW, ergebnis: ergebnisMitNiedrigemDruck,
    }).run();

    // Beweis, dass T40 allein den Fall NICHT auffaellig sieht — der Stammbezug
    // ist ausschliesslich hier in checks.ts eingebaut.
    const summeOhneStamm = summiereCheckErgebnis(ergebnisMitNiedrigemDruck);
    expect(summeOhneStamm.flaschenAuffaellig).toBe(0);
    expect(summeOhneStamm.nichtBewertbar).toBe(1);

    const d = checkDetail(t.db, "chk-druck-niedrig", NOW)!;
    expect(d.summe.flaschenAuffaellig).toBe(1);
    expect(d.summe.nichtBewertbar).toBe(0);
  });
});

describe("checkDetail — eine Flasche OHNE gemessenen Druck (§5.12)", () => {
  it("liefert druckBar null statt 0 und zaehlt sie in nichtBewertbar", () => {
    /**
     * ⚠️ DIE MUTATION, DIE DAS FAENGT: `x.druckBar ?? 0` statt der Null-Pruefung.
     * Aus der FEHLENDEN Messung entstuende „0 bar / 300 bar = 0 % → rot →
     * niedrig" — die Zeile behauptete auf einem Fahrzeug-Check-Nachweis eine
     * LEERE Flasche, die niemand gemessen hat, und `flaschenAuffaellig` stiege.
     * Der Nenndruck ist hier BEKANNT (300 aus dem Stamm); unbewertbar ist die
     * Zeile allein wegen der fehlenden Messung.
     */
    t.db.insert(checks).values({
      id: "chk-ohne-druck", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW,
      ergebnis: JSON.stringify({ ...V2, flaschen: [{ flascheId: "f-300" }] }),
    }).run();
    const d = checkDetail(t.db, "chk-ohne-druck", NOW)!;
    expect(d.flaschen[0].druckBar).toBeNull();
    expect(d.flaschen[0].nennfuelldruckBar).toBe(300);
    expect(d.flaschen[0].prozent).toBeNull();
    expect(d.flaschen[0].ampel).toBeNull();
    expect(d.flaschen[0].niedrig).toBe(false);
    expect(d.summe.nichtBewertbar).toBe(1);
    expect(d.summe.flaschenAuffaellig).toBe(0);
  });
});

describe("checkDetail — die `offen`-Zeilen addieren sich zur ausgewiesenen Summe (§5.8.3)", () => {
  it("haelt beide Aufrufstellen von `offenJeArtikel` gegeneinander", () => {
    /**
     * ⚠️ DIE ZUSICHERUNG, DIE DEN ZWEITEN RECHENWEG VERHINDERT. Bis zu diesem Fix
     * stand `max(0, soll − ist − nachgefuellt)` ZWEIMAL woertlich da: einmal je
     * Detailzeile (`checks.ts`) und einmal in der Summe (`domain/check.ts`).
     * Genau so lief die Alt-Anwendung beim Nennfuelldruck auseinander. Laeuft
     * eine der beiden Stellen weg, zeigt die Detailseite Zeilen, deren `offen`
     * sich nicht zur Summe addiert — auf einem Fahrzeug-Check-Nachweis.
     *
     * Die Fixture ist bewusst NICHT trivial: drei Artikel, einer davon
     * UEBERFUELLT (b), sodass eine erst in der Summe geklemmte Rechnung 8 statt
     * 12 lieferte, und einer mit Nachfuellung (c).
     */
    t.db.insert(artikel).values([
      { id: "a-b", name: "Ueberfuellt", einheit: "Stk.", fach: "B1",
        mindestbestand: 0, aktiv: true, createdAt: NOW },
      { id: "a-c", name: "Nachgefuellt", einheit: "Stk.", fach: "C1",
        mindestbestand: 0, aktiv: true, createdAt: NOW },
    ]).run();
    t.db.insert(checks).values({
      id: "chk-offen", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW,
      ergebnis: JSON.stringify({
        positionen: [], geraete: [], flaschen: [], verfall: [],
        artikel: [
          { artikelId: "a1", sollSumme: 10, istSumme: 2, nachfuellGebucht: 0 },  // 8
          { artikelId: "a-b", sollSumme: 1, istSumme: 9, nachfuellGebucht: 0 },  // 0, nicht −8
          { artikelId: "a-c", sollSumme: 7, istSumme: 1, nachfuellGebucht: 2 },  // 4
        ],
      }),
    }).run();
    const d = checkDetail(t.db, "chk-offen", NOW)!;
    // VON HAND gerechnet, nicht aus der Implementierung abgeleitet.
    expect(d.artikel.map((a) => a.offen)).toEqual([8, 0, 4]);
    expect(d.summe.offen).toBe(12);
    // DIE BINDUNG: die Zeilen addieren sich zur Summe.
    expect(d.artikel.reduce((s, a) => s + a.offen, 0)).toBe(d.summe.offen);
  });
});

describe("checkDetail — Positionen in der Fachfolge des Checks (IDA-435)", () => {
  it("„Fach 2“ vor „Fach 10“, im Fach nach `sort`, die geloeschte Position unter „–“ wie bisher vorn", () => {
    t.db.insert(artikel).values(
      { id: "a2", name: "Zellstoff", einheit: "Stk.", fach: "A2",
        mindestbestand: 0, aktiv: true, createdAt: NOW }).run();
    t.db.insert(sollPositionen).values([
      { id: "sp-10", fahrzeugId: "rtw-1", fachLabel: "Fach 10", sort: 0, artikelId: "a1", soll: 1,
        templatePositionId: null, ueberschrieben: false, entfernt: false },
      // `sort` und Artikelname bewusst gegen die erwartete Folge im Fach.
      { id: "sp-2b", fahrzeugId: "rtw-1", fachLabel: "Fach 2", sort: 2, artikelId: "a1", soll: 1,
        templatePositionId: null, ueberschrieben: false, entfernt: false },
      { id: "sp-2a", fahrzeugId: "rtw-1", fachLabel: "Fach 2", sort: 1, artikelId: "a2", soll: 1,
        templatePositionId: null, ueberschrieben: false, entfernt: false },
    ]).run();
    t.db.insert(checks).values({
      id: "chk-folge", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW,
      ergebnis: JSON.stringify({
        ...V2,
        positionen: [
          { sollPositionId: "sp-10", artikelId: "a1", soll: 1, ist: 1 },
          { sollPositionId: "sp-weg", artikelId: "a1", soll: 1, ist: 1 },
          { sollPositionId: "sp-2b", artikelId: "a1", soll: 1, ist: 1 },
          { sollPositionId: "sp1", artikelId: "a1", soll: 4, ist: 3 },
          { sollPositionId: "sp-2a", artikelId: "a2", soll: 1, ist: 1 },
        ],
      }),
    }).run();
    const d = checkDetail(t.db, "chk-folge", NOW)!;
    expect(d.positionen.map((p) => p.id)).toEqual(["sp-weg", "sp1", "sp-2a", "sp-2b", "sp-10"]);
  });
});

describe("checkDetail — tolerant gegen geloeschte Bezugsobjekte", () => {
  it("ueberbrueckt Artikel, Geraet und Soll-Position", () => {
    // `ergebnis` ist freies JSON OHNE Fremdschluessel (§4.10, 1:1-Pflicht 3).
    t.db.delete(geraete).run();
    const d = checkDetail(t.db, "chk-1", NOW)!;
    expect(d.geraete[0].name).toBe("(gelöschtes Gerät)");
    expect(d.positionen[0].fachLabel).toBe("Fach 1");
    expect(d.positionen[0].artikelName).toBe("Verband");
  });
});

describe("checkDetail — Verfall-Ampel gegen HEUTE, nicht gegen den Check-Zeitpunkt", () => {
  it("rechnet neu und ignoriert den gespeicherten Ampelwert", () => {
    /**
     * §5.6.3: der Snapshot traegt `ampel: "gruen"`. Gegen einen `now` von 2026-08
     * ist 2026-07 ABGELAUFEN. Das ist eine bewusste Entscheidung und bleibt — mit
     * der Konsequenz, dass die Detailseite fuer DENSELBEN Check ueber die Zeit
     * verschiedene Ampeln zeigt. VERBINDLICH: die Seite schreibt das aus (Teil 5).
     */
    const spaeter = new Date("2026-08-15T10:00:00Z");
    const d = checkDetail(t.db, "chk-1", spaeter)!;
    const v = d.verfall[0];
    expect(v.abgelaufen).toBe(true);
    expect(v.ampel).toBe("rot");
    expect(v.text).toBe("abgelaufen 07/26");
    // `verfallAuffaellig` zaehlt Zeilen mit Ampel != gruen — der abgelaufene
    // Eintrag ist die einzige Verfallszeile im Fixture.
    expect(d.summe.verfallAuffaellig).toBe(1);
  });
});

describe("checkDetail — das ALTE Format", () => {
  it("setzt altFormat true und liefert leere Detaillisten", () => {
    t.db.insert(checks).values({
      id: "chk-alt", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW, ergebnis: JSON.stringify([{ fehlt: 3, gebucht: 1 }]),
    }).run();
    const d = checkDetail(t.db, "chk-alt", NOW)!;
    expect(d.altFormat).toBe(true);
    expect(d.positionen).toEqual([]);
    expect(d.artikel).toEqual([]);
    // Die Summen kommen trotzdem — das ist die EINZIGE Auswertung, die es fuer
    // Altchecks je gab (§4.10, 1:1-Pflicht 1).
    expect(d.summe.nachgefuellt).toBe(1);
  });

  it("reicht die Art der Einheit durch — und den Zwischenstand als null", () => {
    /**
     * DRK-309, Reviewrunde 11. Die Detailseite baut ihren Kopf aus diesem
     * Feld; fehlt es im Lesepfad, steht dort wieder ein blosser Name, den
     * sich ein Fahrzeug und eine gleichnamige Tasche teilen duerfen.
     *
     * ⚠️ Die BEIDEN Faelle stehen hier absichtlich zusammen: der Lagerort aus
     * `beforeEach` traegt KEINE `einheitenart` (Migration 0010 fuellt nicht
     * nach), und `null` muss null bleiben. Ein Rueckfall auf „fahrzeug" waere
     * genau die Behauptung, die der Zwischenstand vermeiden soll.
     */
    expect(checkDetail(t.db, "chk-1", NOW)!.fahrzeugEinheitenart).toBeNull();

    t.db.update(lagerorte).set({ einheitenart: "tasche" })
      .where(eq(lagerorte.id, "rtw-1")).run();
    expect(checkDetail(t.db, "chk-1", NOW)!.fahrzeugEinheitenart).toBe("tasche");
  });

  it("liefert null fuer eine unbekannte ID", () => {
    expect(checkDetail(t.db, "gibtsnicht", NOW)).toBeNull();
  });
});

/**
 * §11.5, Zustand 27. Der Leser reicht den Grund durch, den der Parser gefunden
 * hat — sonst kommt er auf der Seite nie an, und ein zerstoerter Datensatz
 * sieht dort aus wie ein Check, bei dem nichts zu tun war.
 */
describe("checkDetail — ein UNLESBARES ergebnis (§11.5, 27)", () => {
  function checkMit(id: string, ergebnis: string | null) {
    t.db.insert(checks).values({
      id, fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: NOW, ergebnis,
    }).run();
    return checkDetail(t.db, id, NOW)!;
  }

  it("meldet unlesbar bei kaputtem JSON", () => {
    const d = checkMit("chk-kaputt", "{das ist kein json");
    expect(d.unlesbar).toBe(true);
    // Und es bleibt das, was es ist: KEIN Altformat. Zwei Ursachen, zwei Felder.
    expect(d.altFormat).toBe(false);
  });

  it("meldet unlesbar bei JSON in falscher Form", () => {
    expect(checkMit("chk-skalar", '"nur ein string"').unlesbar).toBe(true);
  });

  it("meldet NICHT unlesbar fuer einen legitim leeren Check", () => {
    // Der Kern der Sache: 0 Positionen sind ein gueltiges Ergebnis. Wer hier
    // warnt, warnt kuenftig bei jedem leeren Check.
    const d = checkMit("chk-leer", JSON.stringify({
      version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [],
    }));
    expect(d.unlesbar).toBe(false);
    expect(d.summe.positionen).toBe(0);
  });

  it("meldet NICHT unlesbar fuer ein leeres ergebnis", () => {
    // „Noch nichts geschrieben" ist kein Lesefehler.
    // ⚠️ DIESER FALL HIESS BIS ZUM CODEX-REVIEW ZU PR #210 „fuer einen OFFENEN
    // Check" — und das war irrefuehrend: `checkMit` setzt `completedAt` auf
    // NOW, die Zeile ist also ABGESCHLOSSEN und nur ohne Ergebnis. Der Name
    // behauptete einen Zustand, den die Vorrichtung gar nicht herstellt.
    expect(checkMit("chk-ohne-ergebnis", null).unlesbar).toBe(false);
  });

  /**
   * DRK-196 — DER OFFENE ZUSTAND HAENGT AN `completedAt`, NICHT AN `ergebnis`.
   *
   * ⛔ DER ERSTE WURF HATTE ES FALSCH HERUM (Codex-Review zu PR #210, P2), und
   * DIESER FALL HAT DEN FEHLER ZEMENTIERT STATT IHN ZU FANGEN: er lief ueber
   * `checkMit`, und das setzt `completedAt` auf NOW. Er sicherte damit
   * `offen: true` fuer eine Zeile MIT Abschlusszeitpunkt zu — und die
   * Detailseite haette dafuer beides nebeneinander gezeigt, den Zeitpunkt und
   * „Dieser Check laeuft noch". Ein gruener Test, der die falsche Bedeutung
   * festhaelt, ist teurer als keiner.
   *
   * ⚠️ DIE VORRICHTUNG IST DESHALB EINE EIGENE: eine Zeile OHNE `completedAt`
   * laesst sich mit `checkMit` gar nicht bauen.
   */
  it("meldet OFFEN genau dann, wenn die Abschlusszeit fehlt", () => {
    t.db.insert(checks).values({
      id: "chk-echt-offen", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: null, ergebnis: null,
    }).run();
    const offen = checkDetail(t.db, "chk-echt-offen", NOW)!;
    expect(offen.offen).toBe(true);
    expect(offen.unlesbar).toBe(false);
    expect(offen.altFormat).toBe(false);

    /*
     * ⛔ DIE GEGENPROBE, DIE DEN P2 FAENGT: abgeschlossen, aber ohne Ergebnis.
     * Das Schema ERLAUBT diese Form — sie ist nicht offen, und die Seite darf
     * neben dem Abschlusszeitpunkt nicht „laeuft noch" behaupten.
     */
    expect(checkMit("chk-fertig-ohne-ergebnis", null).offen).toBe(false);

    // Und die beiden Nachbarzustaende sind es ebenso wenig.
    expect(checkMit("chk-kaputt-2", "{nicht json").offen).toBe(false);
    expect(checkMit("chk-leer-2", JSON.stringify({
      version: 2, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [],
    })).offen).toBe(false);
  });

  /**
   * DRK-196, Codex-Review zu PR #210 — DAS ALTFORMAT TRAEGT KEINE LISTEN, ABER
   * SUMMEN.
   *
   * ⛔ `leer` macht fuer V1 alle fuenf Detaillisten leer — richtig, es gibt dort
   * keine Positionsdetails. Ein `hatZwischenstand`, das NUR die Listen zaehlt,
   * haelt einen laufenden Altformat-Check damit fuer voellig leer und laesst die
   * Seite „es wurde noch kein Ergebnis erfasst" melden — waehrend die
   * Altformat-Meldung daneben sagt, die Summen seien vollstaendig.
   */
  it("erkennt einen Zwischenstand auch im ALTEN Format, wo es keine Listen gibt", () => {
    t.db.insert(checks).values({
      id: "chk-alt-offen", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: null,
      ergebnis: JSON.stringify([{ fehlt: 3, gebucht: 1 }]),
    }).run();
    const d = checkDetail(t.db, "chk-alt-offen", NOW)!;

    expect(d.altFormat).toBe(true);
    expect(d.offen).toBe(true);
    expect(d.positionen, "V1 traegt keine Positionsdetails").toEqual([]);
    expect(d.hatZwischenstand, "die Summen sind der Zwischenstand").toBe(true);

    /*
     * ⚠️ DIE GEGENPROBE: ein laufender Check mit einem LEEREN V1-Ergebnis hat
     * auch in den Summen nichts — der bleibt ohne Zwischenstand. Ohne sie hiesse
     * der Fall nur „Altformat ist immer ein Zwischenstand".
     */
    t.db.insert(checks).values({
      id: "chk-alt-offen-leer", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
      startedAt: NOW, completedAt: null, ergebnis: JSON.stringify([]),
    }).run();
    expect(checkDetail(t.db, "chk-alt-offen-leer", NOW)!.hatZwischenstand).toBe(false);
  });

  it("meldet NICHT unlesbar fuer das ALTE Format — das hat sein eigenes Signal", () => {
    const d = checkMit("chk-alt-lesbar", JSON.stringify([{ fehlt: 3, gebucht: 1 }]));
    expect(d.altFormat).toBe(true);
    expect(d.unlesbar).toBe(false);
  });

  it("meldet NICHT unlesbar fuer einen gefuellten Check", () => {
    expect(checkDetail(t.db, "chk-1", NOW)!.unlesbar).toBe(false);
  });
});

describe("letzterCheckZeitpunkt — DRK-306", () => {
  it("liefert den Zeitpunkt des einzigen abgeschlossenen Checks", () => {
    expect(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString()).toBe(NOW.toISOString());
  });

  it("liefert null fuer ein Fahrzeug OHNE Check — und das ist keine leere Zeichenkette", () => {
    // `null` heisst „noch nie geprueft". Die Oberflaeche macht daraus einen
    // anderen Satz als aus einem alten Zeitpunkt; faellt der Fall auf einen
    // Leerstring zusammen, sind die beiden Aussagen nicht mehr trennbar.
    t.db.insert(lagerorte).values(
      { id: "rtw-2", name: "RTW 2", typ: "fahrzeug", kennung: "MS-2", aktiv: true }).run();
    expect(letzterCheckZeitpunkt(t.db, "rtw-2")).toBeNull();
  });

  it("uebergeht einen OFFENEN Check (`completedAt IS NULL`), auch wenn er neuer ist", () => {
    // §4.4: ein offener Check ist kein Stand, auf dem jemand aufbauen kann.
    //
    // ⚠️ DIESER FALL IST HEUTE UEBERBESTIMMT, und das gehoert hingeschrieben:
    // er bleibt gruen, auch wenn man `isNotNull` aus der Abfrage nimmt (gemessen).
    // SQLite sortiert NULLs bei `DESC` nach hinten, und das `?? null` im
    // Lesepfad faengt eine offene Zeile ohnehin zum selben Ergebnis ab. Der Test
    // haelt damit die ZUSAGE fest („ein offener Check zaehlt nicht"), nicht den
    // Riegel — wer hier eine Mutantenprobe fuer `isNotNull` sucht, sucht
    // vergeblich, weil es keinen beobachtbaren Unterschied gibt.
    t.db.insert(checks).values(
      { id: "chk-offen", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "222-222",
        startedAt: new Date("2026-06-20T10:00:00Z"), completedAt: null, ergebnis: null }).run();
    expect(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString()).toBe(NOW.toISOString());
  });

  it("nimmt den JUENGSTEN von mehreren und bleibt bei Gleichstand stabil", () => {
    // `completedAt` sind UNIX-SEKUNDEN (§5.14.4): zwei Checks in derselben
    // Sekunde sind ohne den `id`-Tiebreaker in beliebiger Reihenfolge, und die
    // Anzeige koennte zwischen zwei Aufrufen springen.
    const spaeter = new Date("2026-06-20T08:30:00Z");
    t.db.insert(checks).values(
      { id: "chk-2", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "222-222",
        startedAt: spaeter, completedAt: spaeter, ergebnis: JSON.stringify(V2) }).run();
    t.db.insert(checks).values(
      { id: "chk-3", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "333-333",
        startedAt: spaeter, completedAt: spaeter, ergebnis: JSON.stringify(V2) }).run();
    expect(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString()).toBe(spaeter.toISOString());
    expect(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString())
      .toBe(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString());
  });

  it("sieht den Check eines ANDEREN Fahrzeugs nicht", () => {
    t.db.insert(lagerorte).values(
      { id: "rtw-2", name: "RTW 2", typ: "fahrzeug", kennung: "MS-2", aktiv: true }).run();
    t.db.insert(checks).values(
      { id: "chk-fremd", fahrzeugId: "rtw-2", quelleTyp: "token", quelleId: "444-444",
        startedAt: new Date("2026-06-25T10:00:00Z"),
        completedAt: new Date("2026-06-25T10:00:00Z"), ergebnis: JSON.stringify(V2) }).run();
    expect(letzterCheckZeitpunkt(t.db, "rtw-1")?.toISOString()).toBe(NOW.toISOString());
  });
});

describe("checkDetail — gescannte Geräte anderer Einheiten (IDA-447)", () => {
  const mitFremden = (fremdeGeraete: unknown[]) => t.db.insert(checks).values({
    id: "chk-fremd", fahrzeugId: "rtw-1", quelleTyp: "token", quelleId: "1",
    startedAt: NOW, completedAt: NOW, ergebnis: JSON.stringify({ ...V2, fremdeGeraete }),
  }).run();

  it("nennt Name und Ort, wie sie beim Check waren — auch nach einem Umsetzen", () => {
    mitFremden([{ geraetId: "g1", name: "AED", ort: "KTW 2" }]);
    const d = checkDetail(t.db, "chk-fremd", NOW)!;
    expect(d.fremdeGeraete).toEqual([{ geraetId: "g1", name: "AED", ort: "KTW 2" }]);
  });

  it("fällt bei einem handgebauten Eintrag ohne Namen auf den Stamm zurück, sonst auf einen Platzhalter", () => {
    mitFremden([{ geraetId: "g1" }, { geraetId: "g-weg" }]);
    const d = checkDetail(t.db, "chk-fremd", NOW)!;
    expect(d.fremdeGeraete).toEqual([
      { geraetId: "g1", name: "Spineboard", ort: "einem anderen Ort" },
      { geraetId: "g-weg", name: "(gelöschtes Gerät)", ort: "einem anderen Ort" },
    ]);
  });

  it("ein Check ohne fremde Geräte hat eine leere Liste", () => {
    expect(checkDetail(t.db, "chk-1", NOW)!.fremdeGeraete).toEqual([]);
  });
});
