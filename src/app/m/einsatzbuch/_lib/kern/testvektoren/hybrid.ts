import { versiegele } from "../block";
import { ausBase64, zuBase64, zufall } from "../bytes";
import { GENESIS, type Block, type Einsatz } from "../format";
import { MLKEM, mlkemOeffentlichAusSeed, schluesselIdVon } from "../umschlag";
import type { Testschluessel } from "./erzeuge";

/**
 * TESTVEKTOREN UMSCHLAG v2 (hybrid P-256 + ML-KEM-768, IDA-481) — der Format-Vertrag mit der
 * Rust-Seite für den quantensicheren Umschlag. Eigene Dateien (`eingaben-v2.json`,
 * `erwartet-v2.json`), damit die v1-Vektoren und ihr Stolperdraht unberührt bleiben.
 * Neu erzeugen: `pnpm exec tsx scripts/einsatzbuch-testvektoren.ts --v2` (mit `--neu` auch neuer Zufall).
 *
 * Für Rust:
 * - ML-KEM-768 nach FIPS 203; der private Teil ist der 64-Byte-Seed `d ‖ z`
 *   (ML-KEM.KeyGen_internal), `kem` die Kapsel (1088 Byte) aus ML-KEM.Encaps_internal mit den
 *   32 Byte `umschlag.kem` als Zufall `m`.
 * - `ssEcdh` ist wie in v1 die x-Koordinate (32 Byte), `ssMlkem` das gemeinsame Geheimnis (32 Byte).
 * - KEK = HKDF-SHA256(ikm = ssMlkem ‖ ssEcdh, salt = leer,
 *   info = UTF-8("einsatzbuch/v2/umschlag") ‖ SHA-256(kem ‖ epk ‖ suitePunkt)), 32 Byte;
 *   `epk` und `suitePunkt` je unkomprimiert (65 Byte), `suitePunkt` aus dem SPKI des Suite-Schlüssels.
 * - Der Umschlag ist `{epk, kem, iv, ct}`; der Blockhash geht wie immer über JCS des ganzen Blocks.
 * - Die Kette mischt bewusst: Block 1 ist v1, Blöcke 2 und 3 sind v2, so wie es bei einem Rechner
 *   aussieht, der mitten in seiner Kette auf v2 wechselt.
 */
export interface Hybrideingaben {
  suite: Testschluessel & { mlkemSeed: string };
  einsaetze: Einsatz[];
  bloecke: { versiegelt: string; cek: string; iv: string; umschlag: { ephemer: JsonWebKey; iv: string; kem?: string } }[];
}

export interface Hybriderwartung { schluesselId: string; mlkemOeffentlich: string; bloecke: Block[] }

const KURVE = { name: "ECDH", namedCurve: "P-256" } as const;

async function paarAusJwk(privat: JsonWebKey): Promise<CryptoKeyPair> {
  const { kty, crv, x, y } = privat;
  return {
    privateKey: await crypto.subtle.importKey("jwk", privat, KURVE, true, ["deriveBits"]),
    publicKey: await crypto.subtle.importKey("jwk", { kty, crv, x, y }, KURVE, true, []),
  };
}

export async function erzeugeHybriderwartung(e: Hybrideingaben): Promise<Hybriderwartung> {
  const suite = await paarAusJwk(e.suite.privat);
  const schluesselId = await schluesselIdVon(suite.publicKey);
  const ek = mlkemOeffentlichAusSeed(ausBase64(e.suite.mlkemSeed));
  const bloecke: Block[] = [];
  for (let i = 0; i < e.einsaetze.length; i++) {
    const z = e.bloecke[i];
    const kopf = { v: 1 as const, block: i + 1, prev: bloecke[i - 1]?.hash ?? GENESIS, versiegelt: z.versiegelt, schluesselId, umgebung: "echt" as const };
    const ephemer = await paarAusJwk(z.umschlag.ephemer);
    const umschlag = z.umschlag.kem === undefined
      ? { ephemer, iv: ausBase64(z.umschlag.iv) }
      : { ephemer, iv: ausBase64(z.umschlag.iv), kem: ausBase64(z.umschlag.kem) };
    bloecke.push(await versiegele(e.einsaetze[i], kopf, suite.publicKey, { cek: ausBase64(z.cek), iv: ausBase64(z.iv), umschlag }, z.umschlag.kem === undefined ? undefined : ek));
  }
  return { schluesselId, mlkemOeffentlich: zuBase64(ek), bloecke };
}

async function neuesPaar(): Promise<JsonWebKey> {
  const p = await crypto.subtle.generateKey(KURVE, true, ["deriveBits"]);
  return crypto.subtle.exportKey("jwk", p.privateKey);
}

/** Neuer Zufall um feste Einsätze; der P-256-Suite-Schlüssel ist der der v1-Vektoren. */
export async function neueHybrideingaben(suite: Testschluessel, einsaetze: Einsatz[], versiegelt: string[]): Promise<Hybrideingaben> {
  const bloecke = [];
  for (let i = 0; i < einsaetze.length; i++) {
    const umschlag = { ephemer: await neuesPaar(), iv: zuBase64(zufall(12)), ...(i === 0 ? {} : { kem: zuBase64(zufall(MLKEM.zufall)) }) };
    bloecke.push({ versiegelt: versiegelt[i], cek: zuBase64(zufall(32)), iv: zuBase64(zufall(12)), umschlag });
  }
  return { suite: { ...suite, mlkemSeed: zuBase64(zufall(MLKEM.seed)) }, einsaetze, bloecke };
}
