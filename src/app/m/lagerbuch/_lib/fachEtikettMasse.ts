/**
 * DAS FACHETIKETT (IDA-555): nur der Name des Fachs, 62 × 29 mm quer. Passt im Brother QL-800 auf die 62-mm-Endlosrolle
 * (DK-22205) und auf die vorgestanzten DK-11209. Ränder und der Millimeter Luft wie bei der Ortskarte
 * (`ROLLE_KARTE_HOEHE_MM` in `ortEtikettMasse.ts`). Kein "use client": auch der CSS-Test liest die Werte.
 */
export const FACH_SEITENNAME = "fachetikett";
export const FACH_BREITE_MM = 62;
export const FACH_HOEHE_MM = 29;
export const FACH_RAND_MM = 3;
export const FACH_KARTE_BREITE_MM = 56;
export const FACH_KARTE_HOEHE_MM = 22;

/** Der Name steht so groß, wie er passt; unter der kleinsten Schrift wird er sichtbar gekürzt. */
export const FACH_MAX_PT = 48;
export const FACH_MIN_PT = 9;
