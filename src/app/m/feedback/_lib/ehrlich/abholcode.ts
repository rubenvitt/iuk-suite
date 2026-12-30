import { createHash, randomInt } from "node:crypto";
import { gruppiereZugangscode, ZUGANG_ALPHABET } from "@/core/helferlink/code";

/**
 * DER ABHOLCODE (IDA-309): wer anonym eine Antwort möchte, bekommt nach dem Absenden einen Code und liest
 * darunter später die Antwort. Seit IDA-512 sind es 16 Zeichen Crockford-Base32 in vier Gruppen, 80 bit:
 * der Coderaum trägt allein, gegen verteiltes Raten wie gegen jemanden mit der Datenbank in der Hand.
 *
 * Gespeichert wird nur der SHA-256 des genormten Codes (`code_hash`). Die Verwaltung sieht ihn nie im Klartext.
 *
 * DIE ALTE FORM `WORT-0000-WORT` (14,4 Mio. Codes) bleibt für schon ausgegebene Codes gültig: die Person ist
 * anonym, niemand kann ihr einen neuen Code geben. Erzeugt wird sie nicht mehr, und Fehlversuche in dieser Form
 * bremst zusätzlich ein Zähler für das ganze Modul (`aktionen.ts`). Mit der Löschfrist verschwindet sie von selbst.
 */
const ALTE_WOERTER: ReadonlySet<string> = new Set([
  "AHORN", "BIRKE", "BUCHE", "DACHS", "ELCH", "ERLE", "ESCHE", "FALKE", "FICHTE", "FUCHS",
  "HAFEN", "HASE", "IGEL", "KIEFER", "KRANICH", "LERCHE", "LINDE", "LUCHS", "MARDER", "MEISE",
  "MOEWE", "OTTER", "PAPPEL", "REIHER", "SPECHT", "STORCH", "TANNE", "ULME", "WEIDE", "WIESEL",
  "AMSEL", "BIBER", "DOHLE", "EULE", "FINK", "GEMSE", "HIRSCH", "KAUZ", "RABE", "WOLF",
]);

export const ABHOLCODE_ZEICHEN = 16;

export function neuerAbholcode(zufall: (max: number) => number = randomInt): string {
  let zeichen = "";
  for (let i = 0; i < ABHOLCODE_ZEICHEN; i += 1) zeichen += ZUGANG_ALPHABET[zufall(ZUGANG_ALPHABET.length)];
  return gruppiereZugangscode(zeichen);
}

/** Ist der GENORMTE Code einer in der alten, ratbaren Form? */
export function istAlterAbholcode(code: string): boolean {
  const teile = /^([A-Z]+)-[1-9]\d{3}-([A-Z]+)$/.exec(code);
  return teile !== null && ALTE_WOERTER.has(teile[1]) && ALTE_WOERTER.has(teile[2]);
}

/**
 * Groß/klein egal, beliebige Trenner. Neue Form: Trenner dürfen fehlen, O zählt als 0 und I/L als 1 (das
 * Alphabet kennt sie nicht). Alte Form: Umlaute wie gedruckt (Ö → OE).
 */
export function normiereAbholcode(roh: string): string {
  const code = roh
    .toUpperCase()
    .replace(/Ä/g, "AE")
    .replace(/Ö/g, "OE")
    .replace(/Ü/g, "UE")
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (istAlterAbholcode(code)) return code;
  const nur = code.replace(/-/g, "");
  return nur.length === ABHOLCODE_ZEICHEN ? gruppiereZugangscode(nur.replace(/[IL]/g, "1").replace(/O/g, "0")) : code;
}

export function abholcodeHash(code: string): string {
  return createHash("sha256").update(`ehrlich-gesagt:${normiereAbholcode(code)}`).digest("hex");
}
