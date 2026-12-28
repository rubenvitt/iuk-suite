import { LinkUngueltig } from "../../_ui/leseansicht/Leseansicht";

/**
 * Not-Found-Grenze des Segments `o` — sie fängt das `notFound()` aus `o/[token]/layout.tsx` und jeder Seite darunter.
 * Ohne sie fiele die Antwort auf die Suite-404 mit Weg zur Anmeldung, und die verriete, dass hier ein Wiki wohnt.
 */
export default function FreigabeNichtGefunden() {
  return <LinkUngueltig />;
}
