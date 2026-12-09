/**
 * Reine Bausteine der Wahl-Verwaltung, geteilt von Server-Seiten und Client-Inseln. Kein `"use client"`
 * (Falle 6: ein Wert aus einem Client-Modul käme in einer Server Component als Client-Referenz an).
 */
import type { Statuston } from "@/core/status/Statuschip";
import { ausWanduhr, wanduhr, zeitFormat } from "@/core/zeit";
import { wahlArt } from "./art";
import type { Status } from "./zustand";

export const STATUS_TITEL: Record<Status, string> = {
  entwurf: "Entwurf",
  offen: "Offen",
  geschlossen: "Geschlossen",
  ausgezaehlt: "Ausgezählt",
};

/** Geschlossen wartet auf die Auszählung — darum `warnung`; nie `fehler` (Falle 3). */
export const STATUS_TON: Record<Status, Statuston> = {
  entwurf: "neutral",
  offen: "info",
  geschlossen: "warnung",
  ausgezaehlt: "ok",
};

/**
 * Der öffentliche Link eines Wahlcodes. `basis` = `<proto>://<host>` aus `resolveHost`, nie aus `req.url`. Der Code
 * steht im Fragment (`w/fragment.ts`): kein Request trägt ihn in Pfad oder Query, kein Zugriffsprotokoll nennt ihn.
 */
export function codeLink(basis: string, code: string): string {
  return `${basis}/w#${code}`;
}

/** Der lokale Merker „ausgegeben“ — nur im Browser, die Datenbank weiß nicht, an wen oder wann. */
export function ausgegebenSchluessel(wahlId: string): string {
  return `abstimmen:ausgegeben:${wahlId}`;
}

/**
 * Fingerabdruck eines Auszählschlüssels: die letzten 6 Zeichen des öffentlichen Schlüssels, groß geschrieben.
 * Kein Geheimnis — er steht im Dialog, im Dateinamen, auf dem Ausdruck und beim Auszählen, damit die Wahlleitung
 * die richtige Datei findet. Gerechnet aus dem öffentlichen Schlüssel, den der Server kennt.
 */
export function fingerabdruck(oeffentlich: string): string {
  return oeffentlich.trim().slice(-6).toUpperCase();
}

/** Dateiname des Auszählschlüssels: `auszaehlschluessel-<titel-slug>-<FINGERABDRUCK>.txt`. */
export function schluesselDateiname(titel: string, abdruck: string): string {
  const slug = titel
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `auszaehlschluessel-${slug || "wahl"}-${abdruck}.txt`;
}

/** Der Inhalt der Schlüsseldatei: ein paar Sätze für Menschen, darunter der Schlüssel auf eigener Zeile. */
export function schluesselDatei(titel: string, privat: string, abdruck: string): string {
  return [
    `Auszählschlüssel für die Wahl „${titel}“`,
    `Fingerabdruck: ${abdruck}`,
    "",
    "Ohne diesen Schlüssel lässt sich die Wahl nicht auszählen. Bewahre ihn auf wie eine versiegelte Urne",
    "und gib ihn nicht weiter.",
    "",
    privat,
    "",
  ].join("\n");
}

/** Findet den Auszählschlüssel in eingefügtem Text oder einer Datei (Präfix `ABST1.`); sonst `null`. */
export function schluesselAusText(text: string): string | null {
  const treffer = /ABST1\.[A-Za-z0-9_-]+/.exec(text);
  return treffer ? treffer[0] : null;
}

/** Ein Satz, wie auf dem Stimmzettel abgestimmt wird — folgt aus Kandidierenden und Plätzen. */
export function artHinweis(kandidierende: number, plaetze: number): string {
  if (kandidierende < 1) return "Trag mindestens eine Person ein.";
  if (wahlArt(kandidierende, plaetze) === "einzeln") {
    return kandidierende === 1
      ? "Abgestimmt wird mit Ja, Nein oder Enthaltung. Gewählt ist, wer mehr Ja als Nein bekommt."
      : "Abgestimmt wird über jede Person mit Ja, Nein oder Enthaltung. Gewählt ist, wer mehr Ja als Nein bekommt.";
  }
  return plaetze === 1
    ? "Jede Stimme kreuzt einen Namen an oder enthält sich. Gewählt ist, wer die meisten Stimmen hat."
    : `Jede Stimme kreuzt bis zu ${plaetze} Namen an oder enthält sich. Gewählt sind die ${plaetze} mit den meisten Stimmen.`;
}

/** Mischt eine Liste (Fisher–Yates mit Kryptozufall) — die Reihenfolge der Zettel verrät nichts. */
export function mische<T>(liste: readonly T[]): T[] {
  const aus = [...liste];
  const zufall = new Uint32Array(1);
  for (let i = aus.length - 1; i > 0; i--) {
    globalThis.crypto.getRandomValues(zufall);
    const j = zufall[0] % (i + 1);
    [aus[i], aus[j]] = [aus[j], aus[i]];
  }
  return aus;
}

const zwei = (n: number) => String(n).padStart(2, "0");

/** Frist (ms) → Wert eines `datetime-local`-Felds, als Wanduhr der Suite-Zone (`core/zeit`). */
export function fristAlsFeld(ms: number | null): string {
  if (ms === null) return "";
  const w = wanduhr(ms);
  return `${w.jahr}-${zwei(w.monat)}-${zwei(w.tag)}T${zwei(w.stunde)}:${zwei(w.minute)}`;
}

/** Wert eines `datetime-local`-Felds → ms in der Suite-Zone; leer → `null`, Unlesbares → `undefined`. */
export function fristAusFeld(wert: string): number | null | undefined {
  if (!wert.trim()) return null;
  const t = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wert.trim());
  if (!t) return undefined;
  return ausWanduhr({ jahr: +t[1], monat: +t[2], tag: +t[3], stunde: +t[4], minute: +t[5] });
}

const DATUM_ZEIT = zeitFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DATUM = zeitFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
const UHR = zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** „Fr., 15.01.2027, 18:00“ in der Suite-Zone. */
export const datumZeit = (ms: number): string => DATUM_ZEIT.format(ms);
/** „15.01.2027“ in der Suite-Zone. */
export const datum = (ms: number): string => DATUM.format(ms);
/** „18:00“ in der Suite-Zone. */
export const uhrzeit = (ms: number): string => UHR.format(ms);

/**
 * WebCrypto (`crypto.subtle`) gibt es nur im sicheren Kontext — über https oder `localhost`, nicht über
 * `http://*.localtest.me`. Ohne sie lässt sich weder ein Auszählschlüssel erzeugen noch auszählen.
 */
export const OHNE_KRYPTO = "Dein Browser erlaubt die Verschlüsselung nur über eine sichere Verbindung. Öffne die Seite über https.";

export function kryptoVerfuegbar(): boolean {
  return typeof globalThis.crypto?.subtle?.generateKey === "function";
}
