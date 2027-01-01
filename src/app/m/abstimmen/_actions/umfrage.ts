"use server";

import { and, count, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { auditActor, auditDenied, withAuditContext } from "@/core/audit/server";
import { RateLimiter, clientIpAus } from "@/core/ratelimit";
import { TURNSTILE_ABGELEHNT, TURNSTILE_AKTIONEN, TURNSTILE_FELD } from "@/core/turnstile/aktionen";
import { pruefeTurnstile } from "@/core/turnstile/server";
import { getDb, type AbstimmenDb } from "../_db/client";
import { umfrageAntworten, umfragen } from "../_db/schema";
import type { AbgabeErgebnis, ActionErgebnis } from "../_lib/ergebnis";
import { ladeUmfrage, UMFRAGE_GEHEIMNIS_ZEICHEN, type UmfrageDaten } from "../_lib/umfrage/abfragen";
import { pruefeAntworten } from "../_lib/umfrage/antworten";
import { bereitZumOeffnen } from "../_lib/umfrage/bereit";
import { STRUKTUR_GESPERRT } from "../_lib/umfrage/oberflaeche";
import { strukturSignatur, type Frage } from "../_lib/umfrage/fragen";
import { antwortZeile, legeUmfrageAn, leereFrage, MAX_TITEL, umfrageEingabe, umfrageTitel } from "../_lib/umfrage/schreiben";
import { effektiverUmfrageStatus } from "../_lib/umfrage/zustand";
import { pruefFehler } from "@/core/formular/fehler";
import { darfVerwalten, requireAbstimmenAktion, type Akteur } from "../_lib/zugang";

/*
 * DIE AKTIONEN DER UMFRAGE (Spec Teil 2).
 *
 * Verwaltung: jede Aktion prüft Zugang (`requireAbstimmenAktion`) und Besitz aus der Datenbank
 * (`darfVerwalten`, IDOR) selbst und läuft im Audit-Kontext der Person.
 *
 * Abgabe (`antwortAbgeben`): öffentlich, unter dem anonymen Akteur. Die IP ist nur Schlüssel der flüchtigen
 * Ratenbegrenzung; gespeichert werden nur die geprüften Antworten und der Kalendertag. Doppelabgaben sind
 * bewusst nur weich begrenzt (allgemeiner Link): Ratenbegrenzung, Turnstile, Honigtopf.
 */

const PFAD = "/m/abstimmen";
/** Je IP und Umfrage 30 Antworten in 10 Minuten (eine Gruppe hinter einem Anschluss passt hinein). */
const abgaben = new RateLimiter({ windowMs: 600_000, max: 30 });

const NICHT_GEFUNDEN = "Diese Umfrage gibt es nicht.";
const NICHT_OFFEN = "Diese Umfrage ist noch nicht freigegeben.";
const BEENDET = "Diese Umfrage ist beendet.";
const BESCHAEDIGT = "Deine Antworten sind nicht angekommen. Bitte lade die Seite neu.";
/** Eine leere Abgabe zählt nicht: sie verfälschte die Zahl der Antworten (Wortlaut wie im Formular). */
const NICHTS_BEANTWORTET = "Bitte beantworte mindestens eine Frage.";

/** Das Feld mit den Antworten als JSON (verstecktes Feld des Abgabeformulars). */
const ANTWORTEN_FELD = "antworten";
/** Honigtopf wie im Kummerkasten (`feedback/_lib/ehrlich/themen.ts`). */
const HONIGTOPF_FELD = "webseite";
const MAX_ANTWORTEN_JSON = 64 * 1024;
const MAX_ID = 64;

function fehler(text: string): { ok: false; fehler: string } {
  return { ok: false, fehler: text };
}

function istText(x: unknown, max: number): x is string {
  return typeof x === "string" && x.length > 0 && x.length <= max;
}

/** Ein Textfeld aus dem Formular, abgeschnitten auf `max`; Dateien und Fehlendes werden zu "". */
function feld(fd: FormData, name: string, max: number): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.slice(0, max).trim() : "";
}

/** Lädt die Umfrage und prüft Besitz; fremde Umfrage → Audit-Zeile und `Forbidden`. */
function verwaltbar(db: AbstimmenDb, akteur: Akteur, id: unknown): UmfrageDaten | null {
  if (!istText(id, MAX_ID)) return null;
  const u = ladeUmfrage(db, id);
  if (!u) return null;
  if (!darfVerwalten(akteur, u.besitzerSub)) {
    auditDenied("abstimmen", auditActor(akteur));
    throw new Error("Forbidden");
  }
  return u;
}

// ---- Verwaltung ----

/** Neuer Entwurf mit einer leeren Einfachauswahl-Frage. */
export async function umfrageAnlegen(eingabe: { titel: string }): Promise<ActionErgebnis<{ id: string }>> {
  const akteur = await requireAbstimmenAktion();
  const r = umfrageTitel.safeParse(eingabe?.titel);
  if (!r.success) return pruefFehler(r.error);
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    const id = legeUmfrageAn(getDb(), akteur.sub, { titel: r.data, fragen: [leereFrage()] });
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: { id } };
  });
}

/**
 * Speichert Titel, Rahmentexte, Fragen und Frist — in jedem Zustand. Hat die Umfrage schon Antworten, darf
 * sich die Struktur (`strukturSignatur`: IDs, Arten, Optionen, Grenzen) nicht mehr ändern, nur Texte und
 * Reihenfolge. Prüfung und Schreiben laufen in EINER Transaktion, damit keine Antwort dazwischenrutscht.
 * Solange sie offen ist, muss der neue Stand `bereitZumOeffnen` bestehen: Teilnehmende sähen sonst eine
 * leere Frage oder Option. Im Entwurf ist ein leerer Text ein normaler Zwischenstand des Autospeicherns.
 */
export async function umfrageSpeichern(
  id: string,
  eingabe: { titel: string; einleitung: string; abschluss: string; fragen: Frage[]; frist?: number | null },
): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const u = verwaltbar(db, akteur, id);
    if (!u) return fehler(NICHT_GEFUNDEN);
    const r = umfrageEingabe.safeParse(eingabe);
    if (!r.success) return pruefFehler(r.error);
    const e = r.data;
    const fragen = e.fragen as Frage[];
    // Offen ist, was NACH dem Speichern gilt: die neue Frist kann eine abgelaufene Umfrage wieder öffnen.
    if (effektiverUmfrageStatus({ status: u.gespeicherterStatus, frist: e.frist ?? null }, Date.now()) === "offen") {
      const problem = bereitZumOeffnen(fragen)[0];
      if (problem) return fehler(problem.text);
    }
    const ausgang = db.transaction((tx): "ok" | "nur-texte" | "weg" => {
      const zeile = tx.select({ fragen: umfragen.fragen }).from(umfragen).where(eq(umfragen.id, u.id)).get();
      if (!zeile) return "weg";
      const antworten = tx.select({ n: count() }).from(umfrageAntworten).where(eq(umfrageAntworten.umfrageId, u.id)).get()?.n ?? 0;
      if (antworten > 0 && strukturSignatur(JSON.parse(zeile.fragen) as Frage[]) !== strukturSignatur(fragen)) return "nur-texte";
      tx.update(umfragen).set({
        titel: e.titel,
        einleitung: e.einleitung,
        abschluss: e.abschluss,
        fragen: JSON.stringify(fragen),
        frist: e.frist ?? null,
      }).where(eq(umfragen.id, u.id)).run();
      return "ok";
    });
    if (ausgang === "weg") return fehler(NICHT_GEFUNDEN);
    if (ausgang === "nur-texte") return fehler(STRUKTUR_GESPERRT);
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/** Öffnet einen Entwurf oder eine geschlossene Umfrage wieder. Die Fragen müssen `bereitZumOeffnen` bestehen. */
export async function umfrageOeffnen(id: string): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const u = verwaltbar(db, akteur, id);
    if (!u) return fehler(NICHT_GEFUNDEN);
    if (u.status === "offen") return fehler("Die Umfrage ist schon offen.");
    const problem = bereitZumOeffnen(u.fragen)[0];
    if (problem) return fehler(problem.text);
    if (u.frist !== null && u.frist <= Date.now()) return fehler("Die Frist ist schon vorbei. Wähl einen späteren Zeitpunkt oder nimm die Frist heraus.");
    db.update(umfragen).set({ status: "offen" })
      .where(and(eq(umfragen.id, u.id), inArray(umfragen.status, ["entwurf", "geschlossen"]))).run();
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

export async function umfrageSchliessen(id: string): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const u = verwaltbar(db, akteur, id);
    if (!u) return fehler(NICHT_GEFUNDEN);
    if (u.gespeicherterStatus === "entwurf") return fehler("Die Umfrage ist noch nicht offen.");
    db.update(umfragen).set({ status: "geschlossen" }).where(and(eq(umfragen.id, u.id), eq(umfragen.status, "offen"))).run();
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: null };
  });
}

/** Der Weg zur geänderten Fassung: neuer Entwurf mit denselben Fragen, neuem Link, ohne Antworten und Frist. */
export async function umfrageDuplizieren(id: string): Promise<ActionErgebnis<{ id: string }>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    const db = getDb();
    const u = verwaltbar(db, akteur, id);
    if (!u) return fehler(NICHT_GEFUNDEN);
    const titel = `${u.titel} (Kopie)`.slice(0, MAX_TITEL);
    const neu = legeUmfrageAn(db, akteur.sub, { titel, einleitung: u.einleitung, abschluss: u.abschluss, fragen: u.fragen });
    revalidatePath(PFAD, "layout");
    return { ok: true, daten: { id: neu } };
  });
}

/** Löscht die Umfrage samt Antworten (Kaskade). */
export async function umfrageLoeschen(id: string): Promise<ActionErgebnis<null>> {
  const akteur = await requireAbstimmenAktion();
  return withAuditContext({ actor: auditActor(akteur) }, async (): Promise<ActionErgebnis<null>> => {
    const db = getDb();
    const u = verwaltbar(db, akteur, id);
    if (!u) return fehler(NICHT_GEFUNDEN);
    db.delete(umfragen).where(eq(umfragen.id, u.id)).run();
    // Kein `revalidatePath`: es renderte die gelöschte Seite als 404 in die Antwort (IDA-471); der Client wechselt zur Liste.
    return { ok: true, daten: null };
  });
}

// ---- Abgabe (öffentlich) ----

function leseAntworten(fd: FormData): unknown {
  const roh = fd.get(ANTWORTEN_FELD);
  if (typeof roh !== "string" || roh.length === 0 || roh.length > MAX_ANTWORTEN_JSON) return undefined;
  try {
    return JSON.parse(roh) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Eine Antwort abgeben. Reihenfolge: Umfrage zum Geheimnis, Ratenbegrenzung je IP und Umfrage, Honigtopf
 * (gefüllt → Schein-Erfolg ohne Zeile, ein Bot soll nicht lernen, woran es lag), Turnstile, Zustand und Frist,
 * dann in EINER Transaktion Zustand und Fragen frisch lesen, Antworten prüfen (`pruefeAntworten`) und schreiben.
 */
export async function antwortAbgeben(geheimnis: string, formular: FormData): Promise<AbgabeErgebnis> {
  return withAuditContext({ actor: { kind: "anonymous" } }, async (): Promise<AbgabeErgebnis> => {
    if (typeof geheimnis !== "string" || geheimnis.length !== UMFRAGE_GEHEIMNIS_ZEICHEN || !(formular instanceof FormData)) {
      return fehler(NICHT_GEFUNDEN);
    }
    const db = getDb();
    const zeile = db.select({ id: umfragen.id }).from(umfragen).where(eq(umfragen.geheimnis, geheimnis)).get();
    const u = zeile ? ladeUmfrage(db, zeile.id) : null;
    if (!u) return fehler(NICHT_GEFUNDEN);

    const ip = clientIpAus(await headers());
    if (!abgaben.check(`${ip}|${u.id}`)) return fehler("Von hier kamen gerade sehr viele Antworten. Bitte warte ein paar Minuten.");
    if (feld(formular, HONIGTOPF_FELD, 200) !== "") return { ok: true, daten: null };
    if (!(await pruefeTurnstile(feld(formular, TURNSTILE_FELD, 4096), TURNSTILE_AKTIONEN.umfrage))) return fehler(TURNSTILE_ABGELEHNT);

    if (u.status === "entwurf") return fehler(NICHT_OFFEN);
    if (u.status !== "offen") return fehler(BEENDET);

    const roh = leseAntworten(formular);
    if (roh === undefined) return fehler(BESCHAEDIGT);

    // Zustand und Fragen frisch in der Transaktion: Schließen oder Umbauen dazwischen gewinnt.
    const jetzt = Date.now();
    const ausgang = db.transaction((tx): AbgabeErgebnis | "beendet" => {
      const stand = tx.select({ status: umfragen.status, frist: umfragen.frist, fragen: umfragen.fragen }).from(umfragen).where(eq(umfragen.id, u.id)).get();
      if (!stand || effektiverUmfrageStatus(stand, jetzt) !== "offen") return "beendet";
      const geprueft = pruefeAntworten(JSON.parse(stand.fragen) as Frage[], roh);
      if (!geprueft.ok) return { ok: false, fehler: "Die Fragen haben sich inzwischen geändert. Bitte lade die Seite neu und antworte noch einmal.", felder: { ...geprueft.fehler } };
      if (Object.keys(geprueft.antworten).length === 0) return fehler(NICHTS_BEANTWORTET);
      tx.insert(umfrageAntworten).values(antwortZeile(u.id, geprueft.antworten, jetzt)).run();
      return { ok: true, daten: null };
    });
    return ausgang === "beendet" ? fehler(BEENDET) : ausgang;
  });
}
