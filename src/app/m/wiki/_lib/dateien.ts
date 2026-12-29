/**
 * DIE ABLAGE DER DATEIEN AN SEITEN — unter `DATA_DIR/wiki/dateien/<id>` (ohne Endung; der Typ steht in der
 * Tabelle `dateien`). Ein Pfad entsteht nur aus einer geprüften UUID.
 *
 * Angenommen werden Bilder (PNG, JPEG, WebP, GIF) und PDF, erkannt an den ersten Bytes. Ein Bild schreibt `sharp`
 * neu (Metadaten weg, längste Kante begrenzt, GIF wird PNG); gespeichert wird nur dieses Ergebnis. Ein PDF geht
 * unverändert in die Ablage und wird als Anhang ausgeliefert (`Content-Disposition: attachment`). Vorher
 * geht jede Datei durch ClamAV (`dateiSpeichern` in `vorgaenge.ts`).
 *
 * `DATA_DIR` wird bei jedem Aufruf gelesen, nicht beim Import (Tests setzen es um). Nur serverseitig.
 */
import { randomUUID } from "node:crypto";
import { renameSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DATEI_MAX_BYTES, type DateiMime } from "./dateiGrenzen";
import { istUuid } from "./pfade";

const KANTE = 2400;
const MAX_PIXEL = 60_000_000;

export function dateiWurzel(): string {
  return resolve(process.env.DATA_DIR ?? "./.data", "wiki", "dateien");
}

export function dateiAblagePfad(id: string): string {
  if (!istUuid(id)) throw new Error(`[wiki][dateien] id "${id}" kann kein Pfad werden`);
  return join(dateiWurzel(), id);
}

type Erkannt = "png" | "jpeg" | "webp" | "gif" | "pdf" | null;

export function erkenneTyp(b: Uint8Array): Erkannt {
  const kopf = (n: number) => Buffer.from(b.subarray(0, n));
  if (b.byteLength >= 8 && kopf(8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.byteLength >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.byteLength >= 12 && kopf(4).toString("latin1") === "RIFF" && Buffer.from(b.subarray(8, 12)).toString("latin1") === "WEBP") return "webp";
  if (b.byteLength >= 6 && /^GIF8[79]a$/.test(kopf(6).toString("latin1"))) return "gif";
  if (b.byteLength >= 5 && kopf(5).toString("latin1") === "%PDF-") return "pdf";
  return null;
}

/** Was abgelegt wird; `null` = zu groß, leer, unbekannter Typ oder ein Bild, das `sharp` nicht lesen kann. */
export async function pruefeDatei(bytes: Uint8Array): Promise<{ mime: DateiMime; art: "bild" | "anhang"; inhalt: Buffer } | "zu_gross" | "dateityp"> {
  if (bytes.byteLength > DATEI_MAX_BYTES) return "zu_gross";
  const typ = bytes.byteLength === 0 ? null : erkenneTyp(bytes);
  if (!typ) return "dateityp";
  if (typ === "pdf") return { mime: "application/pdf", art: "anhang", inhalt: Buffer.from(bytes) };
  const { default: sharp } = await import("sharp");
  try {
    const bild = sharp(bytes, { limitInputPixels: MAX_PIXEL, failOn: "error" }).rotate().resize(KANTE, KANTE, { fit: "inside", withoutEnlargement: true });
    if (typ === "jpeg") return { mime: "image/jpeg", art: "bild", inhalt: await bild.jpeg({ quality: 85 }).toBuffer() };
    if (typ === "webp") return { mime: "image/webp", art: "bild", inhalt: await bild.webp({ quality: 85 }).toBuffer() };
    return { mime: "image/png", art: "bild", inhalt: await bild.png().toBuffer() };
  } catch {
    return "dateityp";
  }
}

export async function legeDateiAb(id: string, inhalt: Buffer): Promise<void> {
  await mkdir(dateiWurzel(), { recursive: true });
  await writeFile(dateiAblagePfad(id), inhalt);
}

/**
 * Legt eine neue Fassung neben die alte und gibt zwei Griffe zurück: `einsetzen` tauscht sie in einem Zug gegen den
 * Inhalt unter `id` (Umbenennen, nie ein halb geschriebener Stand), `verwerfen` räumt sie weg.
 */
export async function legeFassungBereit(id: string, inhalt: Buffer): Promise<{ einsetzen: () => void; verwerfen: () => Promise<void> }> {
  const ziel = dateiAblagePfad(id);
  const neu = randomUUID();
  await legeDateiAb(neu, inhalt);
  return { einsetzen: () => renameSync(dateiAblagePfad(neu), ziel), verwerfen: () => entferneDatei(neu) };
}

export async function entferneDatei(id: string): Promise<void> {
  await rm(dateiAblagePfad(id), { force: true });
}

/** Ein Dateiname zum Anzeigen und Herunterladen: ohne Pfad, ohne Steuerzeichen, gedeckelt. */
export function dateinameAus(roh: string, mime: DateiMime): string {
  const basis = roh.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"<>:|?*]+/g, "").trim().slice(0, 120);
  const endung = mime === "application/pdf" ? "pdf" : mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
  const ohneEndung = basis.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "datei";
  return `${ohneEndung}.${endung}`;
}
