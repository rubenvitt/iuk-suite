import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { ausBase64, mitLaenge, sha256Hex, utf8, zuBase64, zufall, type Bytes } from "./bytes";
import type { Blockkopf, Umschlag } from "./format";
import { kanonisch } from "./kanonisch";

const KURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const INFO = utf8("einsatzbuch/v1/umschlag");
const INFO_V2 = "einsatzbuch/v2/umschlag";

/**
 * Längen des ML-KEM-768-Teils (FIPS 203). Der private Teil liegt als 64-Byte-Seed `d ‖ z` vor
 * (FIPS 203, ML-KEM.KeyGen_internal), nicht als ausgerollter Entkapselungsschlüssel: kurz genug
 * für die Notfall-Sicherung als QR, und Rust (`ml-kem`) wie TypeScript (`@noble/post-quantum`)
 * rollen ihn gleich aus.
 */
export const MLKEM = { seed: 64, oeffentlich: 1184, kapsel: 1088, zufall: 32 } as const;
/** P-256-SPKI-DER hat feste 91 Byte; die letzten 65 sind der unkomprimierte Punkt. */
const SPKI_P256_BYTES = 91;

/** Die ersten 16 Hex-Zeichen von SHA-256 über den öffentlichen Schlüssel (SPKI-DER). */
export async function schluesselIdVon(oeffentlich: CryptoKey): Promise<string> {
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", oeffentlich));
  return (await sha256Hex(spki)).slice(0, 16);
}

export function importiereOeffentlich(spkiBase64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("spki", ausBase64(spkiBase64), KURVE, true, []);
}

export function importierePrivat(pkcs8Base64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", ausBase64(pkcs8Base64), KURVE, false, ["deriveBits"]);
}

export function erzeugeSchluesselpaar(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(KURVE, true, ["deriveBits"]);
}

/** ECDH-ES: geteiltes Geheimnis → HKDF-SHA256 (Salt leer, Info fest) → AES-256-GCM-Schlüssel. */
async function kek(privat: CryptoKey, oeffentlich: CryptoKey): Promise<CryptoKey> {
  const geteilt = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: oeffentlich }, privat, 256));
  const basis = await crypto.subtle.importKey("raw", geteilt, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: INFO },
    basis, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export interface Umschlagzufall { ephemer: CryptoKeyPair; iv: Bytes }
/** Fester Zufall für einen hybriden Umschlag (Testvektoren): zusätzlich die 32 Byte der ML-KEM-Kapselung. */
export interface Hybridzufall extends Umschlagzufall { kem: Bytes }

/** Der öffentliche ML-KEM-768-Schlüssel (Kapselungsschlüssel, 1184 Byte) zu einem Seed. */
export function mlkemOeffentlichAusSeed(seed: Bytes): Bytes {
  return new Uint8Array(ml_kem768.keygen(mitLaenge(seed, MLKEM.seed, "ML-KEM-Seed")).publicKey);
}

/** Ein frischer ML-KEM-768-Seed. */
export function erzeugeMlkemSeed(): Bytes {
  return zufall(MLKEM.seed);
}

/** Der unkomprimierte P-256-Punkt (65 Byte) aus einem SPKI-DER des Suite-Schlüssels. */
export function punktAusSpki(spkiBase64: string): Bytes {
  const spki = mitLaenge(ausBase64(spkiBase64), SPKI_P256_BYTES, "SPKI");
  const punkt = spki.slice(SPKI_P256_BYTES - 65);
  if (punkt[0] !== 0x04) throw new Error("SPKI trägt keinen unkomprimierten Punkt");
  return punkt;
}

const verbinde = (...teile: Uint8Array[]): Bytes => {
  const out = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
  let i = 0;
  for (const t of teile) { out.set(t, i); i += t.length; }
  return out;
};

/**
 * Hybrider KEK (Umschlag v2): `HKDF-SHA256(ikm = ssMlkem ‖ ssEcdh, salt = leer,
 * info = "einsatzbuch/v2/umschlag" ‖ SHA-256(kem ‖ epk ‖ suitePunkt))`, 32 Byte. Bricht eines
 * der beiden Verfahren (P-256 durch einen Quantenrechner, ML-KEM durch einen Fehler im neuen
 * Verfahren), schützt das andere den KEK weiter. Kapsel, ephemerer Punkt und Suite-Punkt gehen
 * ein, damit der KEK an genau diesen Umschlag und diesen Empfänger gebunden ist (wie der
 * KEM-Kontext in HPKE). Gehasht, weil Node `info` auf 1024 Byte begrenzt und die Kapsel allein
 * 1088 Byte lang ist.
 */
async function kekHybrid(ssEcdh: Bytes, ssMlkem: Bytes, kem: Bytes, epk: Bytes, suitePunkt: Bytes): Promise<CryptoKey> {
  const basis = await crypto.subtle.importKey("raw", verbinde(ssMlkem, ssEcdh), "HKDF", false, ["deriveKey"]);
  const kontext = new Uint8Array(await crypto.subtle.digest("SHA-256", verbinde(kem, epk, suitePunkt)));
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: verbinde(utf8(INFO_V2), kontext) },
    basis, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

async function ecdhGeheimnis(privat: CryptoKey, oeffentlich: CryptoKey): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: oeffentlich }, privat, 256));
}

/**
 * Umschlag v2 (hybrid P-256 + ML-KEM-768): packt den CEK für beide öffentlichen Teile des
 * Suite-Schlüssels ein. Der Kopf ist AAD wie in v1. Im Betrieb versiegelt die Desktop-App in Rust;
 * diese Fassung erzeugt Testvektoren und Testdaten.
 */
export async function packeEinHybrid(
  cek: Bytes, kopf: Blockkopf, suiteOeffentlich: CryptoKey, mlkemOeffentlich: Bytes, z?: Hybridzufall,
): Promise<Umschlag> {
  const ephemer = z?.ephemer ?? (await erzeugeSchluesselpaar());
  const iv = mitLaenge(z?.iv ?? zufall(12), 12, "iv");
  const ek = mitLaenge(mlkemOeffentlich, MLKEM.oeffentlich, "ML-KEM-Schlüssel");
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(ek, z ? mitLaenge(z.kem, MLKEM.zufall, "ML-KEM-Zufall") : undefined);
  const kem = new Uint8Array(cipherText);
  const epk = new Uint8Array(await crypto.subtle.exportKey("raw", ephemer.publicKey));
  const suitePunkt = new Uint8Array(await crypto.subtle.exportKey("raw", suiteOeffentlich));
  const schluessel = await kekHybrid(await ecdhGeheimnis(ephemer.privateKey, suiteOeffentlich), new Uint8Array(sharedSecret), kem, epk, suitePunkt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(kanonisch(kopf)) }, schluessel, cek));
  return { epk: zuBase64(epk), kem: zuBase64(kem), iv: zuBase64(iv), ct: zuBase64(ct) };
}

/** Der private Teil der Suite zum Auspacken: P-256 immer, ML-KEM nur, wenn das Paar ihn hat. */
export interface Suiteprivat {
  ecdh: CryptoKey;
  /** SPKI-DER (Base64) des öffentlichen P-256-Teils; geht beim hybriden KEK mit ein. */
  spki: string;
  /** ML-KEM-768-Seed (64 Byte) oder `null`, solange das Paar keinen quantensicheren Teil hat. */
  mlkemSeed: Bytes | null;
}

/** Ein hybrider Umschlag, aber das Paar hat (noch) keinen ML-KEM-Teil. */
export class QuantenteilFehlt extends Error {
  constructor() {
    super("Der Umschlag ist quantensicher verpackt, der Suite-Schlüssel hat aber keinen ML-KEM-Teil");
  }
}

/** Packt den CEK eines Blocks für den öffentlichen Schlüssel der Suite ein. Der Kopf ist AAD. */
export async function packeEin(cek: Bytes, kopf: Blockkopf, suiteOeffentlich: CryptoKey, z?: Umschlagzufall): Promise<Umschlag> {
  const ephemer = z?.ephemer ?? (await erzeugeSchluesselpaar());
  const iv = mitLaenge(z?.iv ?? zufall(12), 12, "iv");
  const schluessel = await kek(ephemer.privateKey, suiteOeffentlich);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(kanonisch(kopf)) }, schluessel, cek));
  const epk = new Uint8Array(await crypto.subtle.exportKey("raw", ephemer.publicKey));
  return { epk: zuBase64(epk), iv: zuBase64(iv), ct: zuBase64(ct) };
}

/**
 * Gegenstück in der Suite, für beide Formen: v1 (`{epk, iv, ct}`) und v2 (`{epk, kem, iv, ct}`).
 * Wirft, wenn Umschlag und Kopf nicht zusammengehören oder die Längen nicht stimmen, und
 * `QuantenteilFehlt`, wenn ein v2-Umschlag auf ein Paar ohne ML-KEM-Teil trifft.
 */
export async function packeAus(umschlag: Umschlag, kopf: Blockkopf, suite: Suiteprivat | CryptoKey): Promise<Bytes> {
  const s: Suiteprivat = suite instanceof CryptoKey ? { ecdh: suite, spki: "", mlkemSeed: null } : suite;
  const epkBytes = mitLaenge(ausBase64(umschlag.epk), 65, "epk");
  if (epkBytes[0] !== 0x04) throw new Error("epk muss unkomprimiert sein");
  const iv = mitLaenge(ausBase64(umschlag.iv), 12, "iv");
  const ct = mitLaenge(ausBase64(umschlag.ct), 48, "ct");
  const epk = await crypto.subtle.importKey("raw", epkBytes, KURVE, false, []);
  let schluessel: CryptoKey;
  if (umschlag.kem === undefined) {
    schluessel = await kek(s.ecdh, epk);
  } else {
    const kem = mitLaenge(ausBase64(umschlag.kem), MLKEM.kapsel, "kem");
    if (!s.mlkemSeed) throw new QuantenteilFehlt();
    const dk = ml_kem768.keygen(mitLaenge(s.mlkemSeed, MLKEM.seed, "ML-KEM-Seed")).secretKey;
    try {
      const ssMlkem = new Uint8Array(ml_kem768.decapsulate(kem, dk));
      schluessel = await kekHybrid(await ecdhGeheimnis(s.ecdh, epk), ssMlkem, kem, epkBytes, punktAusSpki(s.spki));
    } finally {
      dk.fill(0);
    }
  }
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: utf8(kanonisch(kopf)) },
    schluessel, ct,
  ));
}
