/**
 * Der Markdown-Baustein des Wikis. Ohne `"use client"` (Falle 6): Server Components, die Leseansicht und Route
 * Handler lesen ihn. Wer nur HTML-Text braucht (API), importiert `./html` direkt und zieht React nicht mit.
 */
export { parseMarkdown, klartext, type Block, type Inline, type ListenPunkt } from "./parse";
export { MarkdownInhalt } from "./react";
export { markdownAlsHtml, maskiere } from "./html";
export { gliederung, type GliederungsPunkt } from "./gliederung";
export { zeilenVergleich, vergleichsSumme, type VergleichsZeile, type VergleichsArt } from "./vergleich";
export { sichererLink, sicheresBild } from "./url";
export { anker } from "./anker";
export type { DarstellungsOptionen } from "./optionen";
