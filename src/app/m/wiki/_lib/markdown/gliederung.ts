import { parseMarkdown, type Block } from "./parse";

export interface GliederungsPunkt { stufe: 1 | 2 | 3; titel: string; id: string }

/**
 * Das Inhaltsverzeichnis einer Seite: die Überschriften der obersten Ebene (nicht aus Zitaten oder Listen), mit
 * denselben Ankern wie in der Darstellung. Wer schon geparst hat, reicht die Blöcke statt des Texts.
 */
export function gliederung(textOderBloecke: string | readonly Block[]): GliederungsPunkt[] {
  const bloecke = typeof textOderBloecke === "string" ? parseMarkdown(textOderBloecke) : textOderBloecke;
  return bloecke.flatMap((b) => (b.t === "ueberschrift" ? [{ stufe: b.ebene, titel: b.text, id: b.id }] : []));
}
