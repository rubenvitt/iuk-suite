/**
 * DIE DATEIEN DER UNTERLAGEN AM GERÄT (IDA-300) — abgelegt unter `DATA_DIR/wartung/unterlagen/<id>.<pdf|jpg>`.
 *
 * Angenommen werden PDF und Bilder. Ein PDF wird an seinen ersten Bytes erkannt (`%PDF-`), nie am Dateinamen oder
 * am Typ, den der Browser mitschickt; ein Bild wird wie das Mangelfoto (`fotos.ts`) von `sharp` neu geschrieben,
 * gespeichert wird nur dieses JPEG ohne Metadaten. Ein Pfad entsteht nur aus einer geprüften UUID.
 *
 * `DATA_DIR` wird bei jedem Aufruf gelesen, nicht beim Import (Tests setzen es um). Nur serverseitig.
 */
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { UNTERLAGE_MAX_BYTES } from "./unterlagenGrenzen";

export { UNTERLAGE_MAX_BYTES } from "./unterlagenGrenzen";
/** Längste Kante eines gespeicherten Bilds — größer als beim Mangelfoto, damit Schrift auf einem Aushang lesbar bleibt. */
const KANTE = 2400;
const MAX_PIXEL = 60_000_000;
const ID_MUSTER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type UnterlagenTyp = "pdf" | "bild";

export function wurzel(): string {
  return resolve(process.env.DATA_DIR ?? "./.data", "wartung", "unterlagen");
}

export function unterlagePfad(id: string, typ: UnterlagenTyp): string {
  if (!ID_MUSTER.test(id)) throw new Error(`[wartung][unterlagen] id "${id}" kann kein Pfad werden`);
  return join(wurzel(), `${id}.${typ === "pdf" ? "pdf" : "jpg"}`);
}

export function istPdf(bytes: Uint8Array): boolean {
  return bytes.byteLength > 5 && Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";
}

async function bildNeu(quelle: string | Uint8Array): Promise<Buffer | null> {
  const { default: sharp } = await import("sharp");
  try {
    return await sharp(quelle, { limitInputPixels: MAX_PIXEL, failOn: "error" })
      .rotate()
      .resize(KANTE, KANTE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Was abgelegt wird, oder `null`: weder PDF noch lesbares Bild (oder zu groß). */
export async function pruefeUnterlage(bytes: Uint8Array): Promise<{ typ: UnterlagenTyp; inhalt: Buffer } | null> {
  if (bytes.byteLength === 0 || bytes.byteLength > UNTERLAGE_MAX_BYTES) return null;
  if (istPdf(bytes)) return { typ: "pdf", inhalt: Buffer.from(bytes) };
  const inhalt = await bildNeu(bytes);
  return inhalt ? { typ: "bild", inhalt } : null;
}

/**
 * Prüft die Datei unter `quelle` (ein fertiger Eingang, `_lib/eingang.ts`) und legt sie als Unterlage `id` ab,
 * ohne sie ganz in den Speicher zu lesen: ein PDF wird nur umbenannt, ein Bild liest `sharp` von der Platte.
 * Die Quelle ist danach immer weg, auch wenn sie abgelehnt wurde. `null`: weder PDF noch Bild, leer oder zu groß.
 */
export async function legeUnterlageAusDateiAb(id: string, quelle: string): Promise<{ typ: UnterlagenTyp; bytes: number } | null> {
  try {
    const groesse = (await stat(quelle)).size;
    if (groesse === 0 || groesse > UNTERLAGE_MAX_BYTES) return null;
    const kopf = Buffer.alloc(5);
    const datei = await open(quelle, "r");
    try {
      await datei.read(kopf, 0, 5, 0);
    } finally {
      await datei.close();
    }
    if (kopf.toString("latin1") === "%PDF-") {
      const ziel = unterlagePfad(id, "pdf");
      await mkdir(wurzel(), { recursive: true });
      await rename(quelle, ziel);
      return { typ: "pdf", bytes: groesse };
    }
    const inhalt = await bildNeu(quelle);
    if (!inhalt) return null;
    await legeUnterlageAb(id, "bild", inhalt);
    return { typ: "bild", bytes: inhalt.byteLength };
  } finally {
    await rm(quelle, { force: true });
  }
}

/** Erst eine Zwischendatei, dann umbenennen: eine halb geschriebene Datei gibt es nie. */
export async function legeUnterlageAb(id: string, typ: UnterlagenTyp, inhalt: Buffer): Promise<void> {
  const ziel = unterlagePfad(id, typ);
  await mkdir(wurzel(), { recursive: true });
  const zwischen = `${ziel}.${process.pid}.tmp`;
  await writeFile(zwischen, inhalt);
  await rename(zwischen, ziel);
}

export async function leseUnterlage(id: string, typ: UnterlagenTyp): Promise<Buffer | null> {
  try {
    return await readFile(unterlagePfad(id, typ));
  } catch (fehler) {
    if ((fehler as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw fehler;
  }
}

/** Zum Ausliefern: die Datei als Strom, ohne sie ganz in den Speicher zu lesen; `null`, wenn sie fehlt. */
export async function unterlageStrom(id: string, typ: UnterlagenTyp): Promise<{ strom: ReadableStream<Uint8Array>; bytes: number } | null> {
  const pfad = unterlagePfad(id, typ);
  try {
    const { size } = await stat(pfad);
    return { strom: Readable.toWeb(createReadStream(pfad)) as ReadableStream<Uint8Array>, bytes: size };
  } catch (fehler) {
    if ((fehler as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw fehler;
  }
}

/** Eine fehlende Datei ist kein Fehler. */
export async function entferneUnterlage(id: string, typ: UnterlagenTyp): Promise<void> {
  await rm(unterlagePfad(id, typ), { force: true });
}

/**
 * Räumt die Dateien einer schon gelöschten Akte weg. Ein Fehler hier darf das Löschen nicht als gescheitert melden
 * (der Eintrag ist weg); er wird nur geloggt, die Datei bleibt dann verwaist liegen.
 */
export async function entferneUnterlagen(
  liste: readonly { id: string; typ: UnterlagenTyp }[], entferne: typeof entferneUnterlage = entferneUnterlage,
): Promise<void> {
  const r = await Promise.allSettled(liste.map((u) => entferne(u.id, u.typ)));
  r.forEach((x, i) => {
    if (x.status === "rejected") console.error(`[wartung] Unterlage ${liste[i].id} ließ sich nicht entfernen`, x.reason);
  });
}

/** Der Name, unter dem der Browser die Datei speichert — aus dem Titel, ohne Zeichen, die ein Dateisystem stören. */
export function dateiname(titel: string, typ: UnterlagenTyp): string {
  const stamm = titel.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "Unterlage";
  return `${stamm}.${typ === "pdf" ? "pdf" : "jpg"}`;
}

/** `Content-Disposition` mit UTF-8-Namen (RFC 6266/5987) und einem ASCII-Ersatz. */
export function anzeigeKopf(titel: string, typ: UnterlagenTyp): string {
  const name = dateiname(titel, typ);
  const ascii = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || "Unterlage";
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
