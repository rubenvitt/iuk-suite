"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { auditActor, auditDenied, withAuditContext } from "@/core/audit/server";
import { RateLimiter, clientIpAus } from "@/core/ratelimit";
import { randomId } from "@/core/zufallsId";
import { getDb, type AbstimmenDb } from "../_db/client";
import { wahlCodes, wahlen, wahlErgebnis, wahlKandidaten, wahlStimmzettel, wahlUrne } from "../_db/schema";
import type { ActionErgebnis } from "../_lib/ergebnis";
import {
  codeHash, ladeWahl, leseWahlcode, urneFuerAuszaehlung, wahlFuerCode, wahlRahmen, type StimmzettelDaten, type WahlDaten,
} from "../_lib/wahl/abfragen";
import { zaehle } from "../_lib/wahl/auszaehlung";
import { MAX_CODES_GESAMT, MAX_CODES_JE_SCHRITT } from "../_lib/wahl/grenzen";
import { istLoeschbar, loescheWahl } from "../_lib/wahl/loeschen";
import {
  legeWahlAn, neueCodes, neueKandidaten, wahlEingabe, ZU_GROSS, type WahlEingabeRoh,
} from "../_lib/wahl/schreiben";
import { pruefeStimmzettel, type Stimmzettel } from "../_lib/wahl/stimmzettel";
import { mitSicheremLoeschen } from "../_lib/wahl/urne/sicherLoeschen";
import { istOeffentlicherSchluessel, oeffneMitZettelSchluessel, passtInUrne, pruefeUrnenChiffre } from "../_lib/wahl/urne/krypto";
import { pruefFehler, SEITE_VERALTET } from "@/core/formular/fehler";
import { darfVerwalten, requireAbstimmenAktion, type Akteur } from "../_lib/zugang";

/*
 * DIE AKTIONEN DER GEHEIMEN WAHL (Spec Teil 1).
 *
 * Verwaltung: jede Aktion prüft Zugang (`requireAbstimmenAktion`) und Besitz aus der Datenbank
 * (`darfVerwalten`, IDOR) selbst und läuft im Audit-Kontext der Person.
 *
 * Abgabe (`stimmeAbgeben`): öffentlich, unter dem anonymen Akteur. Die IP ist nur Schlüssel der flüchtigen
 * Ratenbegrenzung; der Datenschicht geht weder IP noch Konto noch Zeitpunkt zu. Die Abgabe schreibt nie an
 * `wahlen` — auch eine abgelaufene Frist wird erst von der Verwaltung festgeschrieben (`zustand.ts`).
 */

const PFAD = "/m/abstimmen";
/** Falsche Codes: 10 Fehlversuche je 10 Minuten und IP (Code-Raten). */
const fehlversuche = new RateLimiter({ windowMs: 600_000, max: 10 });

const NICHT_GEFUNDEN = "Diese Wahl gibt es nicht.";
const UNBEKANNT = "Diesen Code kennen wir nicht.";
const BENUTZT = "Dieser Code wurde schon benutzt.";
const UNGUELTIG = "Dieser Code ist nicht mehr gültig.";
const NICHT_BEGONNEN = "Die Wahl hat noch nicht begonnen.";
const BEENDET = "Die Wahl ist beendet.";
const SCHLUESSEL_PASST_NICHT = "Dieser Schlüssel passt nicht zu dieser Wahl.";
const NUR_ENTWURF = "Die Wahl ist schon offen und lässt sich nicht mehr ändern.";
const NICHT_LOESCHBAR = "Eine Wahl lässt sich nur als Entwurf oder nach der Auszählung löschen.";

const MAX_ID = 64;
const MAX_CHIFFRE = 2048;

function fehler(text: string): { ok: false; fehler: string } {
  return { ok: false, fehler: text };
}

function istText(x: unknown, max: number): x is string {
  return typeof x === "string" && x.length > 0 && x.length <= max;
}

/** Lädt die Wahl und prüft Besitz; fremde Wahl → Audit-Zeile und `Forbidden`. */
function verwaltbar(db: AbstimmenDb, akteur: Akteur, id: unknown): WahlDaten | null {
  if (!istText(id, MAX_ID)) return null;
  const w = ladeWahl(db, id);
  if (!w) return null;
  if (!darfVerwalten(akteur, w.besitzerSub)) {
    auditDenied("abstimmen", auditActor(akteur));
    throw new Error("Forbidden");
  }
  return w;
}

/** Schreibt eine abgelaufene Frist als „geschlossen" fest (nur aus der Verwaltung). */
function schreibeStatusFest(db: AbstimmenDb, w: WahlDaten): void {
  if (w.gespeicherterStatus === "offen" && w.status === "geschlossen") {
    db.update(wahlen).set({ status: "geschlossen" }).where(and(eq(wahlen.id, w.id), eq(wahlen.status, "offen"))).run();
  }
}

function eingabeFehler(eingabe: unknown): ReturnType<typeof pruefFehler> | { ok: true; e: ReturnType<typeof wahlEingabe.parse> } {
  const r = wahlEingabe.safeParse(eingabe);
  if (!r.success) return pruefFehler(r.error);
  return { ok: true, e: r.data };
}

// ---- Verwaltung ----

export async function wahlAnlegen(eingabe: WahlEingabeRoh): Promise<ActionErgebnis<{ id: string }>> {
  const akteur = await requireAbstimmenAktion();
  const r = eingabeFehler(eingabe);
  if (!r.ok) return r;
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    try {
      const id = legeWahlAn(getDb(), akteur.sub, r.e);
      revalidatePath(PFAD, "layout");
      return { ok: true, daten: { id } };
    } catch (e) {
      if (e instanceof Error && e.message === ZU_GROSS) return fehler(ZU_GROSS);
      throw e;
    }
  });
}

/** Nur im Entwurf. Die Kandidierenden werden ersetzt (neue IDs — es gibt noch keine Stimmzettel). */
export async function wahlBearbeiten(id: string, eingabe: WahlEingabeRoh): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    if (w.gespeicherterStatus !== "entwurf") return fehler(NUR_ENTWURF);
    const r = eingabeFehler(eingabe);
    if (!r.ok) return r;
    const kandidaten = neueKandidaten(r.e);
    if (!kandidaten) return fehler(ZU_GROSS);
    const geaendert = db.transaction((tx) => {
      const u = tx.update(wahlen).set({
        titel: r.e.titel,
        beschreibung: r.e.beschreibung ?? "",
        plaetze: r.e.plaetze,
        reihenfolge: r.e.reihenfolge,
        frist: r.e.frist ?? null,
      }).where(and(eq(wahlen.id, w.id), eq(wahlen.status, "entwurf"))).run();
      if (u.changes !== 1) return false;
      tx.delete(wahlKandidaten).where(eq(wahlKandidaten.wahlId, w.id)).run();
      if (kandidaten.length) tx.insert(wahlKandidaten).values(kandidaten.map((k) => ({ ...k, wahlId: w.id }))).run();
      return true;
    });
    if (!geaendert) return fehler(NUR_ENTWURF);
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/**
 * Öffnet die Wahl: speichert den öffentlichen Auszählschlüssel (der private bleibt im Browser der
 * Wahlleitung) und erzeugt die Codes — alles in einer Transaktion.
 */
export async function wahlOeffnen(id: string, oeffentlich: string, anzahlCodes: number): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    if (w.gespeicherterStatus !== "entwurf") return fehler("Die Wahl ist schon offen.");
    if (w.kandidaten.length < 1) return fehler("Die Wahl braucht mindestens eine kandidierende Person.");
    if (!Number.isInteger(anzahlCodes) || anzahlCodes < 1 || anzahlCodes > MAX_CODES_JE_SCHRITT) {
      return fehler(`Du kannst auf einmal 1 bis ${MAX_CODES_JE_SCHRITT} Codes erzeugen.`);
    }
    if (w.frist !== null && w.frist <= Date.now()) return fehler("Die Frist ist schon vorbei. Wähl einen späteren Zeitpunkt oder nimm die Frist heraus.");
    if (!passtInUrne(wahlRahmen(w))) return fehler(ZU_GROSS);
    if (!istText(oeffentlich, 200) || !(await istOeffentlicherSchluessel(oeffentlich))) {
      return fehler("Der Auszählschlüssel ist beschädigt. Bitte erzeuge ihn neu.");
    }
    const schreibeCodes = await neueCodes(w.id, anzahlCodes);
    const geoeffnet = db.transaction((tx) => {
      const u = tx.update(wahlen).set({ status: "offen", oeffentlicherSchluessel: oeffentlich })
        .where(and(eq(wahlen.id, w.id), eq(wahlen.status, "entwurf"))).run();
      if (u.changes !== 1) return false;
      schreibeCodes(tx);
      return true;
    });
    if (!geoeffnet) return fehler("Die Wahl ist schon offen.");
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/** Weitere Codes, solange die Wahl offen ist. */
export async function codesNachlegen(id: string, anzahl: number): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    schreibeStatusFest(db, w);
    if (w.status !== "offen") return fehler("Codes lassen sich nur nachlegen, solange die Wahl offen ist.");
    if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > MAX_CODES_JE_SCHRITT) {
      return fehler(`Du kannst auf einmal 1 bis ${MAX_CODES_JE_SCHRITT} Codes erzeugen.`);
    }
    const schreibeCodes = await neueCodes(w.id, anzahl);
    // Zählen und Schreiben in EINER Transaktion: zwei gleichzeitige Klicks überschreiten die Grenze nicht.
    const passt = db.transaction((tx) => {
      const bisher = tx.select({ n: count() }).from(wahlCodes).where(eq(wahlCodes.wahlId, w.id)).get()?.n ?? 0;
      if (bisher + anzahl > MAX_CODES_GESAMT) return false;
      schreibeCodes(tx);
      return true;
    });
    if (!passt) return fehler(`Eine Wahl kann höchstens ${MAX_CODES_GESAMT} Codes haben. Nimm eine kleinere Zahl.`);
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/** Macht einen noch unbenutzten Code ungültig; sein Klartext wird gelöscht. */
export async function codeUngueltig(id: string, nummer: number): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    if (w.status === "ausgezaehlt") return fehler("Die Wahl ist schon ausgezählt.");
    if (!Number.isInteger(nummer)) return fehler("Diesen Code gibt es nicht.");
    const u = db.update(wahlCodes).set({ ungueltig: true, lesbar: null })
      .where(and(eq(wahlCodes.wahlId, w.id), eq(wahlCodes.nummer, nummer), eq(wahlCodes.verbraucht, false), eq(wahlCodes.ungueltig, false)))
      .run();
    if (u.changes !== 1) {
      const da = db.select({ verbraucht: wahlCodes.verbraucht, ungueltig: wahlCodes.ungueltig }).from(wahlCodes)
        .where(and(eq(wahlCodes.wahlId, w.id), eq(wahlCodes.nummer, nummer))).get();
      if (!da) return fehler("Diesen Code gibt es nicht.");
      if (da.verbraucht) return fehler(BENUTZT);
      return { ok: true, daten: null };
    }
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

export async function wahlSchliessen(id: string): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    if (w.gespeicherterStatus === "entwurf") return fehler("Die Wahl ist noch nicht offen.");
    if (w.gespeicherterStatus === "ausgezaehlt") return fehler("Die Wahl ist schon ausgezählt.");
    db.update(wahlen).set({ status: "geschlossen" }).where(and(eq(wahlen.id, w.id), eq(wahlen.status, "offen"))).run();
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/** Die verschlüsselte Urne für die Auszählung im Browser — nur Verwaltende, nur geschlossen. */
export async function urneLaden(id: string): Promise<ActionErgebnis<{ id: string; chiffre: string }[]>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<{ id: string; chiffre: string }[]>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    schreibeStatusFest(db, w);
    if (w.status === "ausgezaehlt") return fehler("Die Wahl ist schon ausgezählt.");
    if (w.status !== "geschlossen") return fehler("Ausgezählt wird erst, wenn die Wahl geschlossen ist.");
    return { ok: true, daten: urneFuerAuszaehlung(db, w.id) };
  });
}

/**
 * Auszählung: Der Browser schickt je Urnen-Zeile den abgeleiteten Zettelschlüssel (nie den privaten
 * Auszählschlüssel). Der Server öffnet jeden Zettel selbst, prüft ihn gegen die Wahl und zählt selbst —
 * ein Ergebnis aus dem Browser nimmt er gar nicht erst an. Unlesbare oder für die Wahl ungültige Zettel
 * zählen als ungültig; abgelehnt wird nur, wenn Anzahl oder Zuordnung nicht stimmen oder kein einziger
 * Zettel aufgeht (falscher Schlüssel). Dann bleibt alles, wie es war.
 */
export async function auszaehlen(id: string, zettel: { urneId: string; zettelSchluessel: string }[]): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    schreibeStatusFest(db, w);
    if (w.status === "ausgezaehlt") return fehler("Die Wahl ist schon ausgezählt.");
    if (w.status !== "geschlossen") return fehler("Ausgezählt wird erst, wenn die Wahl geschlossen ist.");

    const urne = urneFuerAuszaehlung(db, w.id);
    const verbraucht = db.select({ n: count() }).from(wahlCodes)
      .where(and(eq(wahlCodes.wahlId, w.id), eq(wahlCodes.verbraucht, true))).get()?.n ?? 0;
    if (!Array.isArray(zettel) || zettel.length !== urne.length || verbraucht !== urne.length) return fehler(SCHLUESSEL_PASST_NICHT);
    const schluesselJe = new Map<string, string>();
    for (const z of zettel) {
      if (typeof z !== "object" || z === null || !istText(z.urneId, MAX_ID) || !istText(z.zettelSchluessel, 64)) return fehler(SCHLUESSEL_PASST_NICHT);
      if (schluesselJe.has(z.urneId)) return fehler(SCHLUESSEL_PASST_NICHT);
      schluesselJe.set(z.urneId, z.zettelSchluessel);
    }

    const rahmen = wahlRahmen(w);
    const gueltige: Stimmzettel[] = [];
    let ungueltig = 0;
    let geoeffnet = 0;
    for (const u of urne) {
      const schluessel = schluesselJe.get(u.id);
      if (schluessel === undefined) return fehler(SCHLUESSEL_PASST_NICHT);
      const offen = await oeffneMitZettelSchluessel(u.chiffre, schluessel);
      if (!offen) { ungueltig += 1; continue; }
      geoeffnet += 1;
      const geprueft = pruefeStimmzettel(offen, rahmen);
      if (geprueft) gueltige.push(geprueft); else ungueltig += 1;
    }
    if (urne.length > 0 && geoeffnet === 0) return fehler(SCHLUESSEL_PASST_NICHT);

    const ergebnis = zaehle(gueltige, rahmen, ungueltig);
    // Die Urne leert sich auch von der Platte (`secure_delete` + Checkpoint), nicht nur aus den Tabellen.
    const festgeschrieben = mitSicheremLoeschen(db, () => db.transaction((tx) => {
      const s = tx.update(wahlen).set({ status: "ausgezaehlt" }).where(and(eq(wahlen.id, w.id), eq(wahlen.status, "geschlossen"))).run();
      if (s.changes !== 1) return false;
      if (gueltige.length) {
        const zeilen = gueltige.map((z) => ({ id: randomId(), wahlId: w.id, inhalt: JSON.stringify(z) }));
        for (let i = 0; i < zeilen.length; i += 200) tx.insert(wahlStimmzettel).values(zeilen.slice(i, i + 200)).run();
      }
      tx.delete(wahlUrne).where(eq(wahlUrne.wahlId, w.id)).run();
      tx.insert(wahlErgebnis).values({ wahlId: w.id, inhalt: JSON.stringify(ergebnis), ausgezaehltAm: Date.now() }).run();
      return true;
    }));
    if (!festgeschrieben) return fehler("Die Wahl ist schon ausgezählt.");
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/**
 * Der öffentliche Ergebnislink (`/ergebnis/<zeichen>`, `ergebnisZeichen` in `abfragen.ts`, ein HMAC über die
 * Wahl-ID — nicht das Beamer-Geheimnis; Spec Teil 1, standardmäßig aus) — erst nach der Auszählung.
 */
export async function ergebnisOeffentlichSetzen(id: string, an: boolean): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    if (typeof an !== "boolean") return fehler(SEITE_VERALTET);
    if (w.status !== "ausgezaehlt") return fehler("Das Ergebnis lässt sich erst nach der Auszählung teilen.");
    db.update(wahlen).set({ ergebnisOeffentlich: an }).where(and(eq(wahlen.id, w.id), eq(wahlen.status, "ausgezaehlt"))).run();
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/**
 * Löscht die Wahl mit allem, auch dem Ergebnis (`loescheWahl`) — nur im Entwurf und nach der Auszählung.
 * Die Zeile „gelöscht“ schreibt der Trigger im Audit-Kontext der Person; sie hängt nicht an der Wahl.
 */
export async function wahlLoeschen(id: string): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const w = verwaltbar(db, akteur, id);
    if (!w) return fehler(NICHT_GEFUNDEN);
    schreibeStatusFest(db, w);
    if (!istLoeschbar(w.status) || !loescheWahl(db, w.id)) return fehler(NICHT_LOESCHBAR);
    // Kein `revalidatePath`: es renderte die gelöschte Seite als 404 in die Antwort (IDA-471); der Client wechselt zur Liste.
    return { ok: true, daten: null };
  });
}

// ---- Abgabe (öffentlich) ----

/**
 * Den Stimmzettel hinter einem Code öffnen. Der Code kommt aus dem Fragment des Links oder vom Eintippen und
 * erreicht den Server NUR hier im Rumpf (`w/fragment.ts`) — nie in Pfad oder Query, also in keinem
 * Zugriffsprotokoll. Liest nur; Reihenfolge wie in `stimmeAbgeben`: Zustand der Wahl vor dem Zustand des Codes.
 * Ein unbekannter oder formloser Code verrät keine Wahl. Keine Ratenbegrenzung, wie vorher die Seite unter
 * `/w/<code>`: die 60 Bit des Codes tragen das Raten nicht, und eine Sperre je IP träfe eine ganze Versammlung
 * hinter einem WLAN.
 */
export async function stimmzettelOeffnen(code: string): Promise<ActionErgebnis<StimmzettelDaten>> {
  const kanonisch = typeof code === "string" ? leseWahlcode(code) : null;
  if (!kanonisch) return fehler(UNBEKANNT);
  const wahl = await wahlFuerCode(getDb(), kanonisch);
  if (!wahl) return fehler(UNBEKANNT);
  if (wahl.status === "entwurf" || !wahl.oeffentlicherSchluessel) return fehler(NICHT_BEGONNEN);
  if (wahl.status !== "offen") return fehler(BEENDET);
  if (wahl.codeStatus === "ungueltig") return fehler(UNGUELTIG);
  if (wahl.codeStatus === "benutzt") return fehler(BENUTZT);
  return {
    ok: true,
    daten: {
      code: kanonisch,
      wahlId: wahl.wahlId,
      titel: wahl.titel,
      beschreibung: wahl.beschreibung,
      art: wahl.art,
      plaetze: wahl.plaetze,
      kandidaten: wahl.kandidaten,
      oeffentlicherSchluessel: wahl.oeffentlicherSchluessel,
    },
  };
}

/**
 * Eine Stimme abgeben. Reihenfolge: Form der Chiffre, Sperre wegen Fehlversuchen, Code; dann in EINER
 * Transaktion Code bedingt verbrauchen (`verbraucht = 0` in der Bedingung, `changes` = 1) und den Zettel in
 * die Urne legen. Zwei gleichzeitige Abgaben mit demselben Code: genau eine gewinnt.
 */
export async function stimmeAbgeben(code: string, chiffre: string): Promise<ActionErgebnis<null>> {
  return withAuditContext({ actor: { kind: "anonymous" } }, async (): Promise<ActionErgebnis<null>> => {
    if (typeof code !== "string" || !istText(chiffre, MAX_CHIFFRE) || !(await pruefeUrnenChiffre(chiffre))) {
      return fehler("Der Stimmzettel ist beschädigt. Öffne deinen Link oder QR-Code bitte neu.");
    }
    const ip = clientIpAus(await headers());
    if (fehlversuche.istGesperrt(ip)) return fehler("Zu viele Versuche. Bitte warte ein paar Minuten.");
    const kanonisch = leseWahlcode(code);
    if (!kanonisch) { fehlversuche.check(ip); return fehler(UNBEKANNT); }
    const hash = await codeHash(kanonisch);
    const db = getDb();
    const jetzt = Date.now();

    const ausgang = db.transaction((tx): "ok" | "unbekannt" | "ungueltig" | "benutzt" | "nicht-begonnen" | "beendet" => {
      const zeile = tx
        .select({ wahlId: wahlCodes.wahlId, ungueltig: wahlCodes.ungueltig, status: wahlen.status, frist: wahlen.frist })
        .from(wahlCodes)
        .innerJoin(wahlen, eq(wahlen.id, wahlCodes.wahlId))
        .where(eq(wahlCodes.hash, hash))
        .get();
      if (!zeile) return "unbekannt";
      if (zeile.status === "entwurf") return "nicht-begonnen"; // heute unerreichbar (Codes entstehen erst beim Öffnen), Wächter
      if (zeile.status !== "offen" || (zeile.frist !== null && zeile.frist <= jetzt)) return "beendet";
      if (zeile.ungueltig) return "ungueltig";
      const u = tx.update(wahlCodes).set({ verbraucht: true, lesbar: null })
        .where(and(eq(wahlCodes.hash, hash), eq(wahlCodes.verbraucht, false), eq(wahlCodes.ungueltig, false))).run();
      if (u.changes !== 1) return "benutzt";
      tx.insert(wahlUrne).values({ id: randomId(), wahlId: zeile.wahlId, chiffre }).run();
      return "ok";
    });

    switch (ausgang) {
      case "ok": return { ok: true, daten: null };
      case "unbekannt": fehlversuche.check(ip); return fehler(UNBEKANNT);
      case "ungueltig": fehlversuche.check(ip); return fehler(UNGUELTIG);
      case "benutzt": return fehler(BENUTZT);
      case "nicht-begonnen": return fehler(NICHT_BEGONNEN);
      case "beendet": return fehler(BEENDET);
    }
  });
}
