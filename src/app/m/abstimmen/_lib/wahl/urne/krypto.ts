/**
 * Verschlüsselte Urne (Spec „Wahlgeheimnis — technische Deckung"). Nur Standard-Primitive über
 * `globalThis.crypto.subtle`, damit derselbe Code im Browser (Abgabe, Auszählung) und in Node (Tests,
 * Formprüfung) läuft. Kein `"use client"` (Falle 6), kein `node:crypto`.
 *
 * Verfahren (HPKE-artig): Je Stimmzettel ein ephemeres ECDH-P-256-Paar; gemeinsames Geheimnis per
 * `deriveBits` → HKDF-SHA-256 (Salt leer, Info `abstimmen/urne/v1/<wahlId>`) → AES-256-GCM-Schlüssel,
 * IV 12 Byte. Klartext = 2 Byte Länge (big endian) ‖ JSON ‖ Nullbytes, immer 1024 Byte — die Länge
 * der Chiffre verrät nichts über den Zettel. Format `v1.<epk>.<iv>.<ct>`, alles base64url.
 *
 * Auszählschlüssel: `oeffentlich` = rohes P-256-Public-Key (65 Byte), `privat` = `ABST1.` ‖ PKCS#8.
 * Der private Schlüssel erreicht nie den Server.
 */
import type { WahlArt } from "../art";
import type { Stimmzettel } from "../stimmzettel";

const subtle = () => globalThis.crypto.subtle;

const KURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const PRIVAT_PRAEFIX = "ABST1.";
const KLARTEXT_BYTES = 1024;
const LAENGE_BYTES = 2;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PUNKT_BYTES = 65;
const SCHLUESSEL_BYTES = 32;
const MAX_PRIVAT_ZEICHEN = 1024;

// ── base64url, streng ───────────────────────────────────────────────────────

function b64u(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Strenges Dekodieren: nur kanonisches base64url ohne Auffüllung; mit `bytes` genau diese Länge. */
function ausB64u(s: string, bytes?: number): Uint8Array<ArrayBuffer> {
  if (bytes !== undefined && s.length !== Math.ceil((bytes * 4) / 3)) throw new Error("Falsche Länge.");
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw new Error("Kein base64url.");
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  if (b64u(out) !== s) throw new Error("Kein kanonisches base64url.");
  return out;
}

// ── Schlüssel ───────────────────────────────────────────────────────────────

export async function erzeugeAuszaehlschluessel(): Promise<{ oeffentlich: string; privat: string }> {
  const paar = await subtle().generateKey(KURVE, true, ["deriveBits"]);
  const [roh, pkcs8] = await Promise.all([
    subtle().exportKey("raw", paar.publicKey),
    subtle().exportKey("pkcs8", paar.privateKey),
  ]);
  return { oeffentlich: b64u(new Uint8Array(roh)), privat: PRIVAT_PRAEFIX + b64u(new Uint8Array(pkcs8)) };
}

function importiereOeffentlich(oeffentlich: string): Promise<CryptoKey> {
  return subtle().importKey("raw", ausB64u(oeffentlich, PUNKT_BYTES), KURVE, true, []);
}

function importierePrivat(privat: string): Promise<CryptoKey> {
  if (!privat.startsWith(PRIVAT_PRAEFIX) || privat.length > MAX_PRIVAT_ZEICHEN) {
    throw new Error("Kein Auszählschlüssel.");
  }
  return subtle().importKey("pkcs8", ausB64u(privat.slice(PRIVAT_PRAEFIX.length)), KURVE, false, ["deriveBits"]);
}

/** ECDH → HKDF-SHA-256 → 32 Byte AES-Schlüsselmaterial. */
async function leiteAb(privat: CryptoKey, gegenueber: CryptoKey, wahlId: string): Promise<Uint8Array<ArrayBuffer>> {
  const geteilt = await subtle().deriveBits({ name: "ECDH", public: gegenueber }, privat, 256);
  const ikm = await subtle().importKey("raw", geteilt, "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode(`abstimmen/urne/v1/${wahlId}`) },
    ikm,
    SCHLUESSEL_BYTES * 8,
  );
  return new Uint8Array(bits);
}

function aesSchluessel(roh: Uint8Array<ArrayBuffer>, zweck: "encrypt" | "decrypt"): Promise<CryptoKey> {
  return subtle().importKey("raw", roh, { name: "AES-GCM" }, false, [zweck]);
}

// ── Chiffre-Format ──────────────────────────────────────────────────────────

type Teile = { epk: string; iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer> };

/** Prüft Form und Längen, bevor irgendetwas dekodiert oder entschlüsselt wird. Wirft bei Fremdem. */
function zerlege(chiffre: string): Teile {
  const teile = chiffre.split(".");
  if (teile.length !== 4 || teile[0] !== "v1") throw new Error("Keine Urnen-Chiffre.");
  ausB64u(teile[1], PUNKT_BYTES);
  return { epk: teile[1], iv: ausB64u(teile[2], IV_BYTES), ct: ausB64u(teile[3], KLARTEXT_BYTES + TAG_BYTES) };
}

/** Synchrone Vorprüfung einer Chiffre: Format und Längen. Vollständig prüft `pruefeUrnenChiffre`. */
export function istUrnenChiffre(chiffre: string): boolean {
  try {
    zerlege(chiffre);
    return true;
  } catch {
    return false;
  }
}

/**
 * Prüfung bei der Abgabe auf dem Server (Form, nie Inhalt): Format, Längen und ob der ephemere Schlüssel
 * ein gültiger P-256-Punkt ist — sonst wäre der Zettel später nicht einmal ableitbar. Wirft nie.
 */
export async function pruefeUrnenChiffre(chiffre: string): Promise<boolean> {
  try {
    await importiereOeffentlich(zerlege(chiffre).epk);
    return true;
  } catch {
    return false;
  }
}

/** Ist das ein gültiger öffentlicher Auszählschlüssel (roher P-256-Punkt, base64url)? Für das Öffnen der Wahl. Wirft nie. */
export async function istOeffentlicherSchluessel(oeffentlich: string): Promise<boolean> {
  try {
    await importiereOeffentlich(oeffentlich);
    return true;
  } catch {
    return false;
  }
}

/** Größe des aufgefüllten Klartexts (Länge + JSON) eines Zettels in Byte. */
function zettelBytes(z: Stimmzettel): number {
  return LAENGE_BYTES + new TextEncoder().encode(JSON.stringify(z)).length;
}

/**
 * Passt der größtmögliche Zettel dieser Wahl in die Urne? `einzeln`: alle Personen mit „enthaltung"
 * (längstes Votum); `auswahl`: die `plaetze` IDs mit der längsten Kodierung. Bei echten ID-Längen.
 */
export function passtInUrne(rahmen: { art: WahlArt; kandidatenIds: string[]; plaetze: number }): boolean {
  if (rahmen.art === "einzeln") {
    const je = Object.fromEntries(rahmen.kandidatenIds.map((id) => [id, "enthaltung" as const]));
    return zettelBytes({ art: "einzeln", je }) <= KLARTEXT_BYTES;
  }
  const laenge = (id: string) => new TextEncoder().encode(JSON.stringify(id)).length;
  const laengste = [...rahmen.kandidatenIds].sort((a, b) => laenge(b) - laenge(a)).slice(0, Math.max(0, rahmen.plaetze));
  return (
    zettelBytes({ art: "auswahl", gewaehlt: laengste }) <= KLARTEXT_BYTES &&
    zettelBytes({ art: "auswahl", enthaltung: true }) <= KLARTEXT_BYTES
  );
}

// ── Abgabe ──────────────────────────────────────────────────────────────────

export async function verschluesseleStimmzettel(z: Stimmzettel, oeffentlich: string, wahlId: string): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(z));
  if (json.length > KLARTEXT_BYTES - LAENGE_BYTES) throw new Error("Stimmzettel ist zu groß für die Urne.");
  const klar = new Uint8Array(KLARTEXT_BYTES);
  klar[0] = json.length >> 8;
  klar[1] = json.length & 0xff;
  klar.set(json, LAENGE_BYTES);

  const empfaenger = await importiereOeffentlich(oeffentlich);
  // Privater Teil nicht exportierbar; der öffentliche bleibt es immer.
  const ephemer = await subtle().generateKey(KURVE, false, ["deriveBits"]);
  const schluessel = await aesSchluessel(await leiteAb(ephemer.privateKey, empfaenger, wahlId), "encrypt");
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await subtle().encrypt({ name: "AES-GCM", iv }, schluessel, klar);
  const epk = new Uint8Array(await subtle().exportKey("raw", ephemer.publicKey));
  return `v1.${b64u(epk)}.${b64u(iv)}.${b64u(new Uint8Array(ct))}`;
}

// ── Auszählung ──────────────────────────────────────────────────────────────

/**
 * Leitet den AES-Schlüssel eines Zettels ab (raw base64url). Ein falscher privater Schlüssel oder eine
 * falsche `wahlId` liefert einen anderen Schlüssel, an dem `oeffneMitZettelSchluessel` scheitert.
 * Kaputte Chiffre oder kaputter Schlüssel → `null`; wirft nie (ein solcher Zettel zählt als ungültig).
 */
export async function zettelSchluessel(chiffre: string, privat: string, wahlId: string): Promise<string | null> {
  try {
    const { epk } = zerlege(chiffre);
    const [eigen, ephemer] = await Promise.all([importierePrivat(privat), importiereOeffentlich(epk)]);
    return b64u(await leiteAb(eigen, ephemer, wahlId));
  } catch {
    return null;
  }
}

function istStimmzettelForm(x: unknown): x is Stimmzettel {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  if (o.art === "einzeln") {
    const je = o.je;
    return (
      typeof je === "object" && je !== null && !Array.isArray(je) &&
      Object.values(je).every((v) => v === "ja" || v === "nein" || v === "enthaltung")
    );
  }
  if (o.art === "auswahl") {
    if (o.enthaltung === true) return !("gewaehlt" in o);
    return Array.isArray(o.gewaehlt) && o.gewaehlt.every((id) => typeof id === "string");
  }
  return false;
}

/**
 * Entschlüsselt einen Zettel. Falsches Material, Manipulation oder fremde Form → `null`; wirft nie.
 * Die Prüfung gegen die Wahl (bekannte IDs, Platzzahl) macht danach `pruefeStimmzettel`.
 */
export async function oeffneMitZettelSchluessel(chiffre: string, zettelSchluesselRoh: string): Promise<Stimmzettel | null> {
  try {
    const { iv, ct } = zerlege(chiffre);
    const schluessel = await aesSchluessel(ausB64u(zettelSchluesselRoh, SCHLUESSEL_BYTES), "decrypt");
    const klar = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv }, schluessel, ct));
    if (klar.length !== KLARTEXT_BYTES) return null;
    const laenge = (klar[0] << 8) | klar[1];
    if (laenge > KLARTEXT_BYTES - LAENGE_BYTES) return null;
    if (klar.subarray(LAENGE_BYTES + laenge).some((b) => b !== 0)) return null;
    const json = new TextDecoder("utf-8", { fatal: true }).decode(klar.subarray(LAENGE_BYTES, LAENGE_BYTES + laenge));
    const wert: unknown = JSON.parse(json);
    return istStimmzettelForm(wert) ? wert : null;
  } catch {
    return null;
  }
}

/**
 * Gehört der private Auszählschlüssel zum öffentlichen dieser Wahl? Wirft nie. Geprüft per ECDH-Rundlauf
 * mit einem Wegwerfpaar statt über den im PKCS#8 mitgeführten (fälschbaren) öffentlichen Punkt.
 */
export async function passtSchluessel(privat: string, oeffentlich: string): Promise<boolean> {
  try {
    const [eigen, pub] = await Promise.all([importierePrivat(privat), importiereOeffentlich(oeffentlich)]);
    const probe = await subtle().generateKey(KURVE, false, ["deriveBits"]);
    const [a, b] = await Promise.all([
      subtle().deriveBits({ name: "ECDH", public: probe.publicKey }, eigen, 256),
      subtle().deriveBits({ name: "ECDH", public: pub }, probe.privateKey, 256),
    ]);
    const x = new Uint8Array(a);
    const y = new Uint8Array(b);
    return x.length === y.length && x.every((v, i) => v === y[i]);
  } catch {
    return false;
  }
}
