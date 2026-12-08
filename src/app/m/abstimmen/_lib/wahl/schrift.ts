/**
 * DIE SCHRIFT DES ERGEBNISBILDS: Inter 4.0 (SIL OFL 1.1, `schrift/OFL.txt`), Regular und SemiBold, als Datei
 * im Modul — Latein samt Erweiterungen und Vietnamesisch, Griechisch, Kyrillisch. Ohne sie zeichnet `next/og`
 * mit seiner Geist, der viele echte Namen fehlen („Ștefan“, „Nguyễn“, „Анна“); fehlende Zeichen holt es dann
 * aus dem Netz, und ein Emoji ohne Netz bricht das ganze Bild.
 *
 * Gelesen über `process.cwd()` wie in der Doku von `ImageResponse`; im Standalone-Build liegt die Datei dort,
 * weil `next.config.ts` sie per `outputFileTracingIncludes` mitnimmt. Einmal je Prozess gelesen.
 *
 * `bildText` macht aus jedem Namen einen zeichenbaren: erst NFC, dann je Zeichen — in der Schrift → bleibt;
 * sonst der Grundbuchstabe aus NFKD, wenn die Schrift ihn hat; sonst ein sichtbarer Platzhalter. Nie leer.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SCHRIFT_ORDNER = join("src", "app", "m", "abstimmen", "_lib", "wahl", "schrift");
export const SCHRIFT_NAME = "Inter";
const PLATZHALTER = "?";

type Schrift = { regular: Buffer; semibold: Buffer; zeichen: Set<number> };
let geladen: Schrift | null = null;

/** Liest die Zeichentabelle (`cmap`, Formate 4 und 12) einer OpenType-Datei. */
export function zeichenVon(datei: Buffer): Set<number> {
  const zeichen = new Set<number>();
  const tabellen = datei.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tabellen; i++) {
    const r = 12 + i * 16;
    if (datei.toString("latin1", r, r + 4) === "cmap") cmap = datei.readUInt32BE(r + 8);
  }
  if (cmap < 0) return zeichen;
  const anzahl = datei.readUInt16BE(cmap + 2);
  for (let i = 0; i < anzahl; i++) {
    const versatz = cmap + datei.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = datei.readUInt16BE(versatz);
    if (format === 4) {
      const segmente = datei.readUInt16BE(versatz + 6) / 2;
      const enden = versatz + 14;
      const anfaenge = enden + segmente * 2 + 2;
      const deltas = anfaenge + segmente * 2;
      const versaetze = deltas + segmente * 2;
      for (let s = 0; s < segmente; s++) {
        const ende = datei.readUInt16BE(enden + s * 2);
        const anfang = datei.readUInt16BE(anfaenge + s * 2);
        const delta = datei.readInt16BE(deltas + s * 2);
        const rangeVersatz = datei.readUInt16BE(versaetze + s * 2);
        for (let c = anfang; c <= ende && c !== 0xffff; c++) {
          let glyphe: number;
          if (rangeVersatz === 0) glyphe = (c + delta) & 0xffff;
          else {
            const ort = versaetze + s * 2 + rangeVersatz + (c - anfang) * 2;
            glyphe = datei.readUInt16BE(ort);
            if (glyphe !== 0) glyphe = (glyphe + delta) & 0xffff;
          }
          if (glyphe !== 0) zeichen.add(c);
        }
      }
    } else if (format === 12) {
      const gruppen = datei.readUInt32BE(versatz + 12);
      for (let g = 0; g < gruppen; g++) {
        const o = versatz + 16 + g * 12;
        const anfang = datei.readUInt32BE(o);
        const ende = datei.readUInt32BE(o + 4);
        for (let c = anfang; c <= ende; c++) zeichen.add(c);
      }
    }
  }
  return zeichen;
}

function schrift(): Schrift {
  if (!geladen) {
    const ordner = join(process.cwd(), SCHRIFT_ORDNER);
    const regular = readFileSync(join(ordner, "Inter-Regular.otf"));
    const semibold = readFileSync(join(ordner, "Inter-SemiBold.otf"));
    const zeichen = zeichenVon(regular);
    const fett = zeichenVon(semibold);
    for (const c of [...zeichen]) if (!fett.has(c)) zeichen.delete(c);
    geladen = { regular, semibold, zeichen };
  }
  return geladen;
}

/** Für `ImageResponse({ fonts })`. */
export function bildSchriften() {
  const s = schrift();
  return [
    { name: SCHRIFT_NAME, data: s.regular, weight: 400 as const, style: "normal" as const },
    { name: SCHRIFT_NAME, data: s.semibold, weight: 600 as const, style: "normal" as const },
  ];
}

export function hatZeichen(c: string): boolean {
  return schrift().zeichen.has(c.codePointAt(0)!);
}

const KOMBINIEREND = /\p{M}/u;

/** Ein zeichenbarer Text — vollständig, wo die Schrift es kann, nie leer. */
export function bildText(text: string): string {
  const aus: string[] = [];
  for (const z of Array.from(text.normalize("NFC"))) {
    if (/\s/u.test(z)) { aus.push(" "); continue; }
    if (hatZeichen(z)) { aus.push(z); continue; }
    if (KOMBINIEREND.test(z)) continue; // ein loses Kombinationszeichen ohne Glyphe: der Buchstabe davor bleibt
    const basis = Array.from(z.normalize("NFKD")).filter((t) => !KOMBINIEREND.test(t));
    aus.push(basis.length > 0 && basis.every(hatZeichen) ? basis.join("") : PLATZHALTER);
  }
  const ergebnis = aus.join("").replace(/ +/g, " ").trim();
  return ergebnis || PLATZHALTER;
}
