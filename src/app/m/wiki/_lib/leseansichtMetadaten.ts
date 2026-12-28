import type { Metadata } from "next";

/**
 * Feste Metadaten jeder Seite der Leseansicht: kein Bereichs- oder Seitentitel im `<title>` (Verlauf, Lesezeichen,
 * Vorschaukarten in Messengern), `noindex` auch als Meta-Element, Referrer aus (der Token steht im Pfad). Kein
 * `generateMetadata` — das liefe parallel zum Riegel des Layouts (Vorbild `kommplan/_lib/tokenMetadaten.ts`).
 */
export const LESEANSICHT_METADATEN: Metadata = {
  title: { absolute: "Wiki" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};
