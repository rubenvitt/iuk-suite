/**
 * Wahlcodes: 12 Zeichen Crockford-Base32 (60 bit) aus `ZUGANG_ALPHABET`, angezeigt und gespeichert als
 * `XXXX-XXXX-XXXX`. Nur serverseitig: Prüfung per HMAC-SHA-256 mit Server-Pepper (`serverSchluessel
 * ("code-hash")`), Nachdruck per AES-256-GCM (`serverSchluessel("code-lesbar")`). Synchron über
 * `node:crypto`, darum nie im Browser importieren.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { customAlphabet } from "nanoid";
import { gruppiereZugangscode, ZUGANG_ALPHABET } from "@/core/helferlink/code";

export const WAHLCODE_ZEICHEN = 12;

const ziehe = customAlphabet(ZUGANG_ALPHABET, WAHLCODE_ZEICHEN);

/** Neuer Code in der gespeicherten Form `XXXX-XXXX-XXXX`. */
export function neuerWahlcode(): string {
  return gruppiereZugangscode(ziehe());
}

/**
 * Getippte Eingabe → `XXXX-XXXX-XXXX`, oder `null`. Großschreibung, Leerzeichen und Bindestriche weg,
 * O → 0, I/L → 1. Nur druckbares ASCII (sonst `null`, noch vor `toUpperCase`). Wirft nie.
 */
export function normalisiereWahlcode(roh: string): string | null {
  if (!/^[\x20-\x7E]*$/.test(roh)) return null;
  const nur = roh.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (nur.length !== WAHLCODE_ZEICHEN) return null;
  for (const z of nur) if (!ZUGANG_ALPHABET.includes(z)) return null;
  return gruppiereZugangscode(nur);
}

function kanonisch(code: string): string {
  const n = normalisiereWahlcode(code);
  if (!n) throw new Error("Kein gültiger Wahlcode.");
  return n;
}

/** HMAC-SHA-256 (hex) über die normalisierte Form. Wirft bei ungültigem Code. */
export function hashWahlcode(code: string, schluessel: Uint8Array): string {
  return createHmac("sha256", schluessel).update(kanonisch(code), "utf8").digest("hex");
}

/** AES-256-GCM, Ausgabe `base64url(iv).base64url(ct‖tag)`. */
export function verschliesseCode(code: string, schluessel: Uint8Array): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", schluessel, iv);
  const ct = Buffer.concat([c.update(kanonisch(code), "utf8"), c.final(), c.getAuthTag()]);
  return `${iv.toString("base64url")}.${ct.toString("base64url")}`;
}

/** Gegenstück zu `verschliesseCode`. Wirft bei falschem Schlüssel oder beschädigter Chiffre. */
export function oeffneCode(chiffre: string, schluessel: Uint8Array): string {
  const teile = chiffre.split(".");
  if (teile.length !== 2) throw new Error("Beschädigte Code-Chiffre.");
  const iv = Buffer.from(teile[0], "base64url");
  const roh = Buffer.from(teile[1], "base64url");
  if (iv.length !== 12 || roh.length < 17) throw new Error("Beschädigte Code-Chiffre.");
  const d = createDecipheriv("aes-256-gcm", schluessel, iv);
  d.setAuthTag(roh.subarray(roh.length - 16));
  const klar = Buffer.concat([d.update(roh.subarray(0, roh.length - 16)), d.final()]).toString("utf8");
  return kanonisch(klar);
}
