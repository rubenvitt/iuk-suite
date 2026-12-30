/**
 * Beginnt die Datei wie ein Foto, das `sharp` lesen kann? (IDA-508) Nur ein billiger Vorfilter: was kein Bild ist, soll
 * keinen Platz am Virenscanner belegen. Die Entscheidung über den Inhalt trifft weiter der Dekoder nach dem Scan.
 */
const latin1 = (b: Uint8Array, von: number, bis: number) => Buffer.from(b.subarray(von, bis)).toString("latin1");
const AVIF_MARKEN = new Set(["avif", "avis", "mif1", "msf1"]);

export function hatBildkopf(b: Uint8Array): boolean {
  const kopf = latin1(b, 0, 12);
  return kopf.startsWith("\xff\xd8\xff") // JPEG
    || kopf.startsWith("\x89PNG\r\n\x1a\n")
    || kopf.startsWith("GIF87a") || kopf.startsWith("GIF89a")
    || (kopf.startsWith("RIFF") && kopf.slice(8) === "WEBP")
    || kopf.startsWith("II*\0") || kopf.startsWith("MM\0*") // TIFF
    || (kopf.slice(4, 8) === "ftyp" && AVIF_MARKEN.has(kopf.slice(8)));
}
