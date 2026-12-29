/**
 * DIE FOTOS ZU MELDUNGEN UND ERGÄNZUNGEN (IDA-490) — neu gerechnet, dann abgelegt unter
 * `DATA_DIR/fahrzeuge/meldungen/<meldungId>-<n>.jpg` bzw. `DATA_DIR/fahrzeuge/ergaenzungen/<ergaenzungId>-<n>.jpg`.
 * Dasselbe Verfahren wie `lagerbuch/_lib/maengel/fotos.ts` (Modul-Interna sind kein API, deshalb hier eigen):
 * gespeichert wird nie der Upload, nur das von `sharp` neu geschriebene JPEG ohne Metadaten. Ein Pfad entsteht
 * nur aus einer geprüften Kennung (nanoid) und einer Zahl, nie aus einem Dateinamen des Uploads.
 *
 * `DATA_DIR` wird bei jedem Aufruf gelesen, nicht beim Import (Tests setzen es um). Nur serverseitig.
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MAX_FOTOS_JE_MANGEL } from "./grenzen";

/** Höchstens so viele Bilder je Mangel bzw. Ergänzung. */
export const MAX_FOTOS = MAX_FOTOS_JE_MANGEL;
/** Grenze je Bild VOR dem Neurechnen; das Telefon verkleinert vorher. */
export const FOTO_MAX_BYTES = 12 * 1024 * 1024;
/** Längste Kante des gespeicherten Bilds. */
export const KANTE = 1600;
const MAX_PIXEL = 40_000_000;
const ID_MUSTER = /^[A-Za-z0-9_-]{21}$/;

export type FotoArt = "meldungen" | "ergaenzungen";

function wurzel(art: FotoArt): string {
  return resolve(process.env.DATA_DIR ?? "./.data", "fahrzeuge", art);
}

export const istFotoId = (id: string): boolean => ID_MUSTER.test(id);

export function fotoPfad(art: FotoArt, id: string, nummer: number): string {
  if (art !== "meldungen" && art !== "ergaenzungen") throw new Error(`[fahrzeuge][fotos] Art "${String(art)}" unbekannt`);
  if (!ID_MUSTER.test(id)) throw new Error(`[fahrzeuge][fotos] id "${id}" kann kein Pfad werden`);
  if (!Number.isInteger(nummer) || nummer < 0 || nummer >= MAX_FOTOS) {
    throw new Error(`[fahrzeuge][fotos] Fotonummer ${nummer} liegt außerhalb 0..${MAX_FOTOS - 1}`);
  }
  return join(wurzel(art), `${id}-${nummer}.jpg`);
}

/** `null`: kein lesbares Bild (oder zu groß). */
export async function rechneFotoNeu(bytes: Uint8Array): Promise<Buffer | null> {
  if (bytes.byteLength === 0 || bytes.byteLength > FOTO_MAX_BYTES) return null;
  const { default: sharp } = await import("sharp");
  try {
    return await sharp(bytes, { limitInputPixels: MAX_PIXEL, failOn: "error" })
      .rotate()
      .resize(KANTE, KANTE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Erst eine Zwischendatei, dann umbenennen: ein halb geschriebenes Bild gibt es nie. */
export async function legeFotoAb(art: FotoArt, id: string, nummer: number, jpeg: Buffer): Promise<void> {
  const ziel = fotoPfad(art, id, nummer);
  await mkdir(wurzel(art), { recursive: true });
  const zwischen = `${ziel}.${process.pid}.tmp`;
  await writeFile(zwischen, jpeg);
  await rename(zwischen, ziel);
}

/** `null`: Datei fehlt. */
export async function leseFoto(art: FotoArt, id: string, nummer: number): Promise<Buffer | null> {
  try {
    return await readFile(fotoPfad(art, id, nummer));
  } catch (fehler) {
    if ((fehler as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw fehler;
  }
}

/** Abgelegte Bilder wieder weg, wenn ihr Eintrag nicht zustande kam; ein fehlendes ist kein Fehler. */
export async function entferneFotos(liste: Iterable<{ art: FotoArt; id: string; nummer: number }>): Promise<void> {
  await Promise.all([...liste].map((f) => rm(fotoPfad(f.art, f.id, f.nummer), { force: true })));
}
