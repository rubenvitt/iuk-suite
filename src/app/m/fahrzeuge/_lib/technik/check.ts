/**
 * DER TECHNISCHE CHECK SCHREIBT (IDA-490, Etappe 2): der Check, seine neuen Meldungen, die Ergänzungen zu
 * bekannten Meldungen, die Verknüpfungen und der Kilometerstand der Akte — in EINER Transaktion. Dazu das
 * Sperren mitten im Check und was die Check-Seite liest. Kein `"use client"`.
 *
 * IDEMPOTENT JE VORGANG: kommt dieselbe Sendung (`vorgangId`) noch einmal, entsteht nichts Neues. Kennungen
 * neuer Meldungen und Ergänzungen vergibt der Aufrufer vorab (`vorab`), damit die Route die Fotos vor der
 * Transaktion ablegen und bei einem Fehler wieder entfernen kann.
 *
 * ZUGEHÖRIGKEIT KOMMT AUS DER DATENBANK: jede gewählte Meldung muss zu DIESEM Fahrzeug gehören (`stamm_id`),
 * nie gilt eine Kennung aus der Sendung allein.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb } from "../../_db/client";
import { einsatzwechsel, fahrzeugmeldung, meldungsergaenzung, meldungsverknuepfung, meldungsverlauf, stammfahrzeug, technikcheck } from "../../_db/schema";
import { ladeAkte, trageKilometerEin } from "../akte/daten";
import { fahrzeugTitel } from "../akte/anzeige";
import { tagInZone } from "../akte/heute";
import { NichtGefunden } from "../daten";
import { kmHinweisFuer, pruefeCheckEingabe } from "./checkRegeln";
import { speichereMeldungen, TechnikFehler } from "./daten";
import { ladeZusatz } from "./fuhrpark";
import { zusatzVorlage } from "./fuhrparkRegeln";
import { punkteFuer } from "./katalog";
import { kurzText } from "./regeln";
import {
  type BekannteMeldung, type CheckArt, type CheckEingabe, type CheckKontext, type Herkunft, type MangelEintrag, type NeueMeldung, type PunktErgebnis, type SperrEingabe,
} from "./typen";

const HERKUNFT: Record<CheckArt, Herkunft> = { technisch: "technikcheck", fuhrpark: "fuhrparkcheck" };
const IM_CHECK: Record<CheckArt, string> = { technisch: "Technischen Check", fuhrpark: "Fuhrparkcheck" };

type Tx = Parameters<Parameters<FahrzeugeDb["transaction"]>[0]>[0];

/** Woher der Check kommt: Anmeldung (`oidc`, Kennung = sub) oder Übergang aus dem Lagerbuch (Kennung = Kartenbeschriftung). */
export interface CheckQuelle {
  typ: "oidc" | "uebergang";
  id: string | null;
}

/** Offene und in Bearbeitung befindliche Meldungen eines Fahrzeugs mit allem, was der Check zeigt; älteste zuerst. */
export function bekannteMeldungen(db: FahrzeugeDb | Tx, stammId: string): BekannteMeldung[] {
  return db.select().from(fahrzeugmeldung)
    .where(and(eq(fahrzeugmeldung.stammId, stammId), inArray(fahrzeugmeldung.status, ["offen", "in_bearbeitung"])))
    .orderBy(asc(fahrzeugmeldung.gemeldetAm), asc(fahrzeugmeldung.position)).all()
    .flatMap((z): BekannteMeldung[] => z.status === "erledigt" ? [] : [{
      id: z.id, kurz: kurzText(z.beschreibung), status: z.status, kategorie: z.kategorie, punkt: z.punkt, punktTitel: z.punktTitel,
      beschreibung: z.beschreibung, schadensstelle: z.schadensstelle, einschaetzung: z.einschaetzung,
      gemeldetAm: z.gemeldetAm.toISOString(), fotos: z.fotos,
    }]);
}

/**
 * Was die Check-Seite braucht; `null`, wenn es das Fahrzeug nicht (mehr) gibt. Der Fuhrparkcheck prüft dieselben
 * Punkte wie der technische Check und danach die eigenen des Fahrzeugs (`fuhrpark.ts`).
 */
export function ladeCheckKontext(db: FahrzeugeDb, stammId: string, art: CheckArt = "technisch"): CheckKontext | null {
  const akte = ladeAkte(db, stammId);
  if (!akte) return null;
  const f = akte.fahrzeug;
  const anhaenger = f.art === "anhaenger";
  return {
    art, stammId: f.id, titel: fahrzeugTitel(f), kennzeichen: f.kennzeichen, anhaenger,
    einsatz: f.einsatz, kmAkte: anhaenger ? null : akte.km,
    vorlage: [...punkteFuer(akte), ...(art === "fuhrpark" ? zusatzVorlage(ladeZusatz(db, stammId)) : [])], bekannt: bekannteMeldungen(db, stammId),
  };
}

/** Darf eine Sitzung, die an `stammId` gebunden ist, dieses Foto sehen? Nur offene Meldungen ihres Fahrzeugs. */
export function meldungFuerSitzung(db: FahrzeugeDb, meldungId: string, stammId: string): { fotos: number } | null {
  const z = db.select({ stammId: fahrzeugmeldung.stammId, status: fahrzeugmeldung.status, fotos: fahrzeugmeldung.fotos })
    .from(fahrzeugmeldung).where(eq(fahrzeugmeldung.id, meldungId)).get();
  if (!z || z.stammId !== stammId || z.status === "erledigt") return null;
  return { fotos: z.fotos };
}

/** Anzahl der Fotos einer Meldung bzw. Ergänzung; `null`, wenn es sie nicht gibt. */
export function fotoAnzahl(db: FahrzeugeDb, art: "meldungen" | "ergaenzungen", id: string): number | null {
  if (art === "meldungen") return db.select({ n: fahrzeugmeldung.fotos }).from(fahrzeugmeldung).where(eq(fahrzeugmeldung.id, id)).get()?.n ?? null;
  return db.select({ n: meldungsergaenzung.fotos }).from(meldungsergaenzung).where(eq(meldungsergaenzung.id, id)).get()?.n ?? null;
}

/** Ist dieser Vorgang schon als Check geschrieben? Gehört er einem anderen Fahrzeug, ist das ein Fehler. */
export function checkVorhanden(db: FahrzeugeDb, vorgangId: string, stammId: string): string | null {
  const z = db.select({ id: technikcheck.id, stammId: technikcheck.stammId }).from(technikcheck).where(eq(technikcheck.vorgangId, vorgangId)).get();
  if (!z) return null;
  if (z.stammId !== stammId) throw new TechnikFehler("Die Sendung kam nicht vollständig an. Bitte noch einmal senden.");
  return z.id;
}

/** Schreibt eine Ergänzung an eine bestehende Meldung, mit ihrem Satz im Verlauf. Zugehörigkeit prüft der Aufrufer. */
export function ergaenze(
  tx: Tx, x: Omit<typeof meldungsergaenzung.$inferInsert, "am">, was: string, jetzt: Date,
): void {
  tx.insert(meldungsergaenzung).values({ ...x, am: jetzt }).run();
  tx.insert(meldungsverlauf).values({ id: nanoid(), meldungId: x.meldungId, name: x.name, was, am: jetzt }).run();
}

export interface CheckErgebnis {
  checkId: string;
  /** Schon vorher geschrieben (dieselbe Sendung zweimal). */
  schon: boolean;
  /** Neue Meldungen dieses Checks. */
  meldungen: string[];
}

/** Die neuen Meldungen der Sendung in fester Reihenfolge (Punkte der Vorlage, dann freie Einträge), mit Position. */
function neueMeldungen(e: CheckEingabe, kontext: CheckKontext, vorab: ReadonlyMap<string, string>): { schluessel: string; m: NeueMeldung }[] {
  const kategorieVon = new Map(kontext.vorlage.flatMap((k) => k.punkte.map((p) => [p.schluessel, { kategorie: k.schluessel, titel: p.titel }] as const)));
  const aus: { schluessel: string; m: NeueMeldung }[] = [];
  const nimm = (m: MangelEintrag, punkt: string | null) => {
    if (m.art !== "neu") return;
    const k = punkt ? kategorieVon.get(punkt) : undefined;
    aus.push({
      schluessel: m.schluessel,
      m: {
        position: aus.length, id: vorab.get(m.schluessel), kategorie: k?.kategorie ?? null, punkt: k ? punkt : null, punktTitel: k?.titel ?? null,
        beschreibung: m.beschreibung, schadensstelle: m.schadensstelle.trim() || null, einschaetzung: m.einschaetzung, fotos: m.fotos,
      },
    });
  };
  const reihenfolge = kontext.vorlage.flatMap((k) => k.punkte.map((p) => p.schluessel));
  const jePunkt = new Map(e.punkte.map((p) => [p.punkt, p]));
  for (const punkt of reihenfolge) for (const m of jePunkt.get(punkt)?.maengel ?? []) nimm(m, punkt);
  for (const m of e.frei) nimm(m, null);
  return aus;
}

/**
 * Schreibt einen abgeschlossenen Check (technisch oder Fuhrpark). Prüft die Sendung gegen die Prüfpunkte DIESES Fahrzeugs
 * (`pruefeCheckEingabe`, dieselben Regeln wie am Telefon), dann in einer Transaktion: Check, neue Meldungen
 * (`speichereMeldungen`, Statusregel inklusive), Ergänzungen und Verknüpfungen, Kilometerstand nach der Regel
 * der Spezifikation (fehlt oder höher → Akte; gleich → bleibt; niedriger nur bestätigt, die Akte bleibt).
 */
export function speichereCheck(
  db: FahrzeugeDb, e: CheckEingabe, quelle: CheckQuelle, vorab: ReadonlyMap<string, string> = new Map(), jetzt = new Date(),
): CheckErgebnis {
  const schon = checkVorhanden(db, e.vorgangId, e.stammId);
  if (schon) return { checkId: schon, schon: true, meldungen: [] };
  const kontext = ladeCheckKontext(db, e.stammId, e.art);
  if (!kontext) throw new NichtGefunden();
  const f = pruefeCheckEingabe(e, kontext);
  if (f) throw new TechnikFehler(f.fehler, f.feld);
  const name = e.name.trim();

  return db.transaction((tx) => {
    // Jede gewählte Meldung gehört zu diesem Fahrzeug — aus der Datenbank, nicht aus der Sendung.
    const gewaehlt = [...e.punkte.flatMap((p) => p.maengel), ...e.frei].filter((m) => m.art !== "neu");
    const ids = [...new Set(gewaehlt.map((m) => m.meldungId))];
    const gefunden = new Map(ids.length === 0 ? [] : tx.select({ id: fahrzeugmeldung.id, stammId: fahrzeugmeldung.stammId, herkunft: fahrzeugmeldung.herkunft })
      .from(fahrzeugmeldung).where(inArray(fahrzeugmeldung.id, ids)).all().map((z) => [z.id, z]));
    for (const m of gewaehlt) {
      const z = gefunden.get(m.meldungId);
      if (!z || z.stammId !== e.stammId) throw new TechnikFehler("Diese Meldung gehört nicht zu diesem Fahrzeug.", `mangel.${m.schluessel}`);
    }

    const checkId = nanoid();
    const neu = neueMeldungen(e, kontext, vorab);
    const neuId = new Map(neu.map((x) => [x.schluessel, x.m.id ?? nanoid()]));
    for (const x of neu) x.m.id = neuId.get(x.schluessel);
    const ergaenzungId = new Map(gewaehlt.filter((m) => m.art === "bekannt").map((m) => [m.schluessel, vorab.get(m.schluessel) ?? nanoid()]));
    const idVon = (m: MangelEintrag): string => (m.art === "neu" ? neuId.get(m.schluessel)! : m.meldungId);
    const ergebnisse: PunktErgebnis[] = kontext.vorlage.flatMap((k) => k.punkte.map((v): PunktErgebnis => {
      const p = e.punkte.find((x) => x.punkt === v.schluessel)!;
      return {
        punkt: p.punkt, ergebnis: p.ergebnis,
        ...(p.ergebnis === "nicht_geprueft" && p.begruendung?.trim() ? { begruendung: p.begruendung.trim() } : {}),
        ...(v.stufe && p.stufe && p.ergebnis !== "nicht_geprueft" && p.ergebnis !== "fehlt" ? { stufe: p.stufe } : {}),
        ...(p.maengel.length > 0 ? { meldungen: p.maengel.map(idVon) } : {}),
      };
    }));

    // Kilometerstand: die Regel der Spezifikation; die Akte schreibt `trageKilometerEin` (nie rückwärts).
    const kmHinweis = kmHinweisFuer(kontext.anhaenger, e.km, kontext.kmAkte);
    if (kmHinweis === "uebernommen") trageKilometerEin(tx as unknown as FahrzeugeDb, e.stammId, { km: e.km! }, tagInZone(jetzt.getTime()));

    tx.insert(technikcheck).values({
      id: checkId, stammId: e.stammId, art: e.art, name, km: kontext.anhaenger ? null : e.km, kmVorher: kontext.kmAkte, kmHinweis,
      vorlage: kontext.vorlage, ergebnisse, bemerkung: e.bemerkung.trim() || null, abgeschlossenAm: jetzt,
      vorgangId: e.vorgangId, quelleTyp: quelle.typ, quelleId: quelle.id,
    }).run();

    const geschrieben = neu.length === 0 ? [] : speichereMeldungen(tx, {
      stammId: e.stammId, vorgangId: e.vorgangId, herkunft: HERKUNFT[e.art], name, checkId, meldungen: neu.map((x) => x.m),
    }, jetzt).neu;

    for (const m of gewaehlt) {
      if (m.art === "gesperrt") {
        tx.insert(meldungsverknuepfung).values({ meldungId: m.meldungId, checkId, art: "neu" }).onConflictDoNothing().run();
        // Der Name steht am Ende des Checks, gesperrt wurde mittendrin: er kommt jetzt dazu.
        if (name) {
          tx.update(fahrzeugmeldung).set({ name }).where(and(eq(fahrzeugmeldung.id, m.meldungId), eq(fahrzeugmeldung.name, ""))).run();
          tx.update(meldungsverlauf).set({ name }).where(and(eq(meldungsverlauf.meldungId, m.meldungId), eq(meldungsverlauf.name, ""))).run();
          tx.update(einsatzwechsel).set({ name }).where(and(eq(einsatzwechsel.meldungId, m.meldungId), eq(einsatzwechsel.name, ""))).run();
        }
        continue;
      }
      ergaenze(tx, {
        id: ergaenzungId.get(m.schluessel)!, meldungId: m.meldungId, name,
        beobachtung: m.beobachtung.trim() || `Im ${IM_CHECK[e.art]} erneut festgestellt.`, fotos: m.fotos, checkId, vorgangId: e.vorgangId,
      }, `Ergänzt im ${IM_CHECK[e.art]}`, jetzt);
      tx.insert(meldungsverknuepfung).values({ meldungId: m.meldungId, checkId, art: "erneut" }).onConflictDoNothing().run();
    }
    return { checkId, schon: false, meldungen: geschrieben };
  });
}

/** Die Kennungen, die eine Sendung vorab braucht: je neuem Mangel eine Meldung, je bekanntem eine Ergänzung. */
export function vorabKennungen(e: Pick<CheckEingabe, "punkte" | "frei">): Map<string, { id: string; art: "meldungen" | "ergaenzungen" }> {
  const aus = new Map<string, { id: string; art: "meldungen" | "ergaenzungen" }>();
  for (const m of [...e.punkte.flatMap((p) => p.maengel), ...e.frei]) {
    if (m.art === "neu") aus.set(m.schluessel, { id: nanoid(), art: "meldungen" });
    else if (m.art === "bekannt") aus.set(m.schluessel, { id: nanoid(), art: "ergaenzungen" });
  }
  return aus;
}

/** Schon gesperrt mit diesem Vorgang? Dann die Kennung der Meldung. */
export function sperreVorhanden(db: FahrzeugeDb, vorgangId: string, stammId: string): string | null {
  const z = db.select({ id: fahrzeugmeldung.id, stammId: fahrzeugmeldung.stammId }).from(fahrzeugmeldung)
    .where(and(eq(fahrzeugmeldung.vorgangId, vorgangId), eq(fahrzeugmeldung.position, 0))).get();
  if (!z) return null;
  if (z.stammId !== stammId) throw new TechnikFehler("Die Meldung kam nicht vollständig an. Bitte noch einmal senden.");
  return z.id;
}

/**
 * „Mangel melden und Fahrzeug sperren“: eine Meldung mit Einschätzung nicht einsatzbereit, sofort, während der
 * Check noch offen ist (eigener Vorgang). Die Statusregel sperrt das Fahrzeug in derselben Transaktion. Beim
 * Abschluss des Checks wird sie nur verknüpft. Idempotent je Vorgang.
 */
export function sperreMitMeldung(db: FahrzeugeDb, e: SperrEingabe, id = nanoid(), jetzt = new Date()): { meldungId: string; schon: boolean } {
  const schon = sperreVorhanden(db, e.vorgangId, e.stammId);
  if (schon) return { meldungId: schon, schon: true };
  const kontext = ladeCheckKontext(db, e.stammId, e.art);
  if (!kontext) throw new NichtGefunden();
  const k = e.punkt ? kontext.vorlage.find((x) => x.punkte.some((p) => p.schluessel === e.punkt)) : undefined;
  if (e.punkt && !k) throw new TechnikFehler("Diesen Prüfpunkt gibt es bei diesem Fahrzeug nicht.", "punkt");
  const r = speichereMeldungen(db, {
    stammId: e.stammId, vorgangId: e.vorgangId, herkunft: HERKUNFT[e.art], name: e.name,
    meldungen: [{
      position: 0, id, kategorie: k?.schluessel ?? null, punkt: k ? e.punkt : null,
      punktTitel: k?.punkte.find((p) => p.schluessel === e.punkt)?.titel ?? null, beschreibung: e.beschreibung,
      schadensstelle: e.schadensstelle.trim() || null, einschaetzung: "nicht_einsatzbereit", fotos: e.fotos,
    }],
  }, jetzt);
  return { meldungId: r.ids[0], schon: false };
}

/** Gibt es das Fahrzeug (nicht gelöscht)? Für den Übergang. */
export function fahrzeugDa(db: FahrzeugeDb, stammId: string): boolean {
  return db.select({ id: stammfahrzeug.id }).from(stammfahrzeug).where(and(eq(stammfahrzeug.id, stammId), isNull(stammfahrzeug.geloeschtAm))).get() !== undefined;
}
