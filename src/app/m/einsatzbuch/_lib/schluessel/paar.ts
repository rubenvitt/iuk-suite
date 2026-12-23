/**
 * Das Schlüsselpaar der Suite (Spec §12; Plan Stufe 2, Entscheidung 4). Genau ein
 * echtes Paar (`art = "echt"`, `rechnerId = null`), daneben beliebig viele Test-Paare je
 * Test-Rechner. Der private Schlüssel liegt nie im Klartext in der Datenbank: gespeichert wird
 * `<iv base64>:<ct base64>`, AES-256-GCM mit dem KEK, AAD = `einsatzbuch/v1/privat/<schluesselId>`
 * — eine Zeile lässt sich damit nicht auf eine andere `schluesselId` umhängen.
 */
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { ausBase64, mitLaenge, utf8, zuBase64, zufall, type Bytes } from "../kern/bytes";
import {
  erzeugeMlkemSeed, erzeugeSchluesselpaar, importierePrivat, importiereOeffentlich, MLKEM, mlkemOeffentlichAusSeed,
  schluesselIdVon, type Suiteprivat,
} from "../kern/umschlag";
import { schluesselpaar } from "../../_db/schema";
import type { Db } from "../stammdaten/daten";

export class PrivatUnlesbar extends Error {
  constructor() {
    super("Privater Schlüssel lässt sich mit diesem KEK nicht lesen");
  }
}

const aad = (schluesselId: string) => utf8(`einsatzbuch/v1/privat/${schluesselId}`);
const aadMlkem = (schluesselId: string) => utf8(`einsatzbuch/v2/mlkem/${schluesselId}`);
const kekSchluessel = (kek: Bytes) => crypto.subtle.importKey("raw", mitLaenge(kek, 32, "KEK"), "AES-GCM", false, ["encrypt", "decrypt"]);

async function verschluessele(klar: Bytes, zusatz: Bytes, kek: Bytes): Promise<string> {
  const iv = zufall(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: zusatz }, await kekSchluessel(kek), klar));
  return `${zuBase64(iv)}:${zuBase64(ct)}`;
}

async function entschluessele(gespeichert: string, zusatz: Bytes, kek: Bytes): Promise<Bytes> {
  try {
    const [iv, ct] = gespeichert.split(":");
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: mitLaenge(ausBase64(iv), 12, "iv"), additionalData: zusatz },
        await kekSchluessel(kek),
        ausBase64(ct),
      ),
    );
  } catch {
    throw new PrivatUnlesbar();
  }
}

export const verschluesselePrivat = (pkcs8: Bytes, schluesselId: string, kek: Bytes) => verschluessele(pkcs8, aad(schluesselId), kek);

/** Wirft `PrivatUnlesbar`, wenn KEK, `schluesselId` oder das gespeicherte Format nicht passen. */
export const entschluesselePrivat = (gespeichert: string, schluesselId: string, kek: Bytes) => entschluessele(gespeichert, aad(schluesselId), kek);

/** Der ML-KEM-Seed (64 Byte), verschlüsselt wie der private P-256-Schlüssel, eigene AAD. */
export const verschluesseleMlkem = (seed: Bytes, schluesselId: string, kek: Bytes) =>
  verschluessele(mitLaenge(seed, MLKEM.seed, "ML-KEM-Seed"), aadMlkem(schluesselId), kek);

/** Wirft `PrivatUnlesbar` wie `entschluesselePrivat`, auch bei falscher Seed-Länge. */
export async function entschluesseleMlkem(gespeichert: string, schluesselId: string, kek: Bytes): Promise<Bytes> {
  const seed = await entschluessele(gespeichert, aadMlkem(schluesselId), kek);
  if (seed.length !== MLKEM.seed) throw new PrivatUnlesbar();
  return seed;
}

/**
 * Öffnet beide privaten Teile einer Zeile für `packeAus`. Wirft `PrivatUnlesbar`. Passt der
 * gespeicherte ML-KEM-Seed nicht zum gespeicherten öffentlichen Teil, gilt er als unlesbar: sonst
 * gäbe die App für einen Schlüssel aus, den die Suite nicht öffnen kann.
 */
export async function oeffnePaar(
  zeile: Pick<typeof schluesselpaar.$inferSelect, "schluesselId" | "oeffentlich" | "privatVerschluesselt" | "mlkemOeffentlich" | "mlkemVerschluesselt">,
  kek: Bytes,
): Promise<Suiteprivat> {
  const pkcs8 = await entschluesselePrivat(zeile.privatVerschluesselt, zeile.schluesselId, kek);
  let ecdh: CryptoKey;
  try {
    ecdh = await importierePrivat(zuBase64(pkcs8));
  } catch {
    throw new PrivatUnlesbar();
  }
  let mlkemSeed: Bytes | null = null;
  if (zeile.mlkemVerschluesselt !== null && zeile.mlkemOeffentlich !== null) {
    mlkemSeed = await entschluesseleMlkem(zeile.mlkemVerschluesselt, zeile.schluesselId, kek);
    if (zuBase64(mlkemOeffentlichAusSeed(mlkemSeed)) !== zeile.mlkemOeffentlich) throw new PrivatUnlesbar();
  }
  return { ecdh, spki: zeile.oeffentlich, mlkemSeed };
}

export interface NeuesPaar {
  id: string;
  schluesselId: string;
  oeffentlich: string;
  pkcs8: Bytes;
  /** ML-KEM-768-Seed; `null` nur bei einem übergebenen Paar ohne quantensicheren Teil. */
  mlkemSeed: Bytes | null;
}

/** Schlüsselmaterial eines Paars. `mlkemSeed` fehlt oder ist `null` nur bei Paaren von vor IDA-481. */
export interface Paarmaterial { pkcs8: Bytes; oeffentlich: string; mlkemSeed?: Bytes | null }

async function schluesselmaterial(paar?: Paarmaterial): Promise<Required<Paarmaterial>> {
  if (paar) return { ...paar, mlkemSeed: paar.mlkemSeed ?? null };
  const p = await erzeugeSchluesselpaar();
  return {
    pkcs8: new Uint8Array(await crypto.subtle.exportKey("pkcs8", p.privateKey)),
    oeffentlich: zuBase64(new Uint8Array(await crypto.subtle.exportKey("spki", p.publicKey))),
    mlkemSeed: erzeugeMlkemSeed(),
  };
}

/**
 * Baut eine vollständige `schluesselpaar`-Zeile, fügt sie aber NICHT ein. Ohne `paar` erzeugt sie
 * ein frisches Schlüsselpaar, immer mit quantensicherem Teil. Für Aufrufer, die das (asynchrone) Schlüsselmaterial vor einer
 * synchronen better-sqlite3-Transaktion brauchen (`richteEin` in `anbindung/rechner.ts`).
 */
export async function bereitePaarVor(
  o: { art: "echt" | "test"; rechnerId: string | null; kek: Bytes; jetzt: Date; paar?: Paarmaterial },
): Promise<typeof schluesselpaar.$inferSelect> {
  const { pkcs8, oeffentlich, mlkemSeed } = await schluesselmaterial(o.paar);
  const schluesselId = await schluesselIdVon(await importiereOeffentlich(oeffentlich));
  return {
    id: nanoid(),
    art: o.art,
    rechnerId: o.rechnerId,
    schluesselId,
    oeffentlich,
    privatVerschluesselt: await verschluesselePrivat(pkcs8, schluesselId, o.kek),
    mlkemOeffentlich: mlkemSeed ? zuBase64(mlkemOeffentlichAusSeed(mlkemSeed)) : null,
    mlkemVerschluesselt: mlkemSeed ? await verschluesseleMlkem(mlkemSeed, schluesselId, o.kek) : null,
    erzeugtAm: o.jetzt,
  };
}

/** Legt eine neue `schluesselpaar`-Zeile an. Ohne `paar` erzeugt sie ein frisches Schlüsselpaar. */
export async function legePaarAn(
  db: Db,
  o: { art: "echt" | "test"; rechnerId: string | null; kek: Bytes; jetzt: Date; paar?: Paarmaterial },
): Promise<NeuesPaar> {
  const material = await schluesselmaterial(o.paar);
  const zeile = await bereitePaarVor({ ...o, paar: material });
  db.insert(schluesselpaar).values(zeile).run();
  return { id: zeile.id, schluesselId: zeile.schluesselId, oeffentlich: zeile.oeffentlich, pkcs8: material.pkcs8, mlkemSeed: material.mlkemSeed };
}

export const paarZuId = (db: Db, schluesselId: string) =>
  db.select().from(schluesselpaar).where(eq(schluesselpaar.schluesselId, schluesselId)).get();

export const echtesPaar = (db: Db) => db.select().from(schluesselpaar).where(eq(schluesselpaar.art, "echt")).get();
