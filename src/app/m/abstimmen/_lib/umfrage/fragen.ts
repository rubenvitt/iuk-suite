import { z } from "zod";

export const FRAGE_ARTEN = [
  "einfach",
  "mehrfach",
  "liste",
  "janein",
  "skala",
  "kurztext",
  "langtext",
  "zahl",
  "datum",
  "abschnitt",
] as const;

export type FrageArt = (typeof FRAGE_ARTEN)[number];

/** Die Arten mit Optionen — Schema, Bereitschaftsprüfung und Baukasten lesen dieselbe Menge. */
export const ARTEN_MIT_OPTIONEN: ReadonlySet<FrageArt> = new Set<FrageArt>(["einfach", "mehrfach", "liste"]);

export type Frage = {
  id: string;
  art: FrageArt;
  titel: string;
  hilfe?: string;
  pflicht: boolean;
  optionen?: { id: string; text: string }[];
  sonstiges?: boolean;
  min?: number;
  max?: number;
  skala?: { bis: 5 | 10; links?: string; rechts?: string };
};

/** Der Baukasten nennt dazu die Nummer der Frage. */
export const MIN_UEBER_MAX = "Bei einer Frage ist der kleinste Wert größer als der größte.";
export const MAX_FRAGEN = 100;
export const MAX_OPTIONEN = 50;
export const MAX_TEXT = 500;

const text = z.string().max(MAX_TEXT, `Ein Text bei den Fragen ist zu lang. Höchstens ${MAX_TEXT} Zeichen sind möglich.`);
const RESERVIERT = new Set(["__proto__", "constructor", "prototype"]);
const kennung = z.string().min(1).max(64);

export const frageSchema = z.object({
  id: kennung,
  art: z.enum(FRAGE_ARTEN),
  titel: text,
  hilfe: text.optional(),
  pflicht: z.boolean(),
  optionen: z
    .array(z.object({ id: kennung, text }))
    .max(MAX_OPTIONEN)
    .optional(),
  sonstiges: z.boolean().optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  skala: z
    .object({
      bis: z.union([z.literal(5), z.literal(10)]),
      links: text.optional(),
      rechts: text.optional(),
    })
    .optional(),
});

export const fragenSchema = z
  .array(frageSchema)
  .max(MAX_FRAGEN, `Eine Umfrage kann höchstens ${MAX_FRAGEN} Fragen haben.`)
  .superRefine((fragen, ctx) => {
    const ids = new Set<string>();
    fragen.forEach((f, i) => {
      if (ids.has(f.id)) {
        ctx.addIssue({ code: "custom", message: "Doppelte Frage-ID", path: [i, "id"] });
      }
      ids.add(f.id);
      if (RESERVIERT.has(f.id)) {
        ctx.addIssue({ code: "custom", message: "Reservierte Frage-ID", path: [i, "id"] });
      }
      const optIds = new Set<string>();
      for (const [j, o] of (f.optionen ?? []).entries()) {
        if (optIds.has(o.id)) {
          ctx.addIssue({ code: "custom", message: "Doppelte Options-ID", path: [i, "optionen", j, "id"] });
        }
        optIds.add(o.id);
        if (RESERVIERT.has(o.id) || o.id === "sonstiges") {
          ctx.addIssue({ code: "custom", message: "Reservierte Options-ID", path: [i, "optionen", j, "id"] });
        }
      }
      const braucht = ARTEN_MIT_OPTIONEN.has(f.art);
      if (braucht && (f.optionen?.length ?? 0) === 0) {
        ctx.addIssue({ code: "custom", message: "Bei einer Frage fehlen die Optionen zur Auswahl.", path: [i, "optionen"] });
      }
      if (f.art === "skala" && !f.skala) {
        ctx.addIssue({ code: "custom", message: "Bei einer Frage fehlt die Skala.", path: [i, "skala"] });
      }
      if (f.min !== undefined && f.max !== undefined && f.min > f.max) {
        ctx.addIssue({ code: "custom", message: MIN_UEBER_MAX, path: [i, "min"] });
      }
    });
  });

/** FNV-1a (32 Bit) mit wählbarem Startwert. */
function hash(s: string, start: number): number {
  let h = start;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Struktur-Signatur der Fragen: `id`, `art`, Options-IDs, `skala.bis`, `min`,
 * `max`, `sonstiges` — nicht die Texte. Unabhängig von der Reihenfolge (Fragen nach `id`, Options-IDs alphabetisch). Gleich bei reiner Textänderung,
 * anders bei jeder Änderung, die vorhandene Antworten entwerten würde.
 * `pflicht` gehört BEWUSST NICHT dazu: eine Pflichtfrage nachträglich freiwillig zu machen (oder umgekehrt)
 * entwertet keine vorhandene Antwort — eine fehlende Antwort zählt in der Auswertung schlicht nicht mit.
 * Zwei FNV-Läufe mit verschiedenem Startwert → 16 Hexzeichen.
 */
export function strukturSignatur(fragen: Frage[]): string {
  const kanon = JSON.stringify(
    [...fragen]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((f) => [
      f.id,
      f.art,
      (f.optionen ?? []).map((o) => o.id).sort(),
      f.skala?.bis ?? null,
      f.min ?? null,
      f.max ?? null,
      f.sonstiges ?? false,
    ]),
  );
  return (
    hash(kanon, 0x811c9dc5).toString(16).padStart(8, "0") +
    hash(kanon, 0x9747b28c).toString(16).padStart(8, "0")
  );
}
