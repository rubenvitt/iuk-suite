import { isIPv4, isIPv6 } from "node:net";

/**
 * IP-Adressen lesen und auf ein Netz bringen, gehoben aus `files/_lib/ip.ts` (IDA-510): seitdem braucht es auch
 * der Absenderschlüssel der Bremsen (`clientIpAus`, `core/ratelimit.ts`). Eine zweite Lesart derselben Adresse
 * wäre ein zweiter Schlüssel für denselben Absender.
 */
export type Adresse = { art: "v4"; text: string } | { art: "v6"; gruppen: number[] };

const IPV6_GRUPPEN = 8;
const IPV4_MAPPED_MARKER = 0xffff;

/** `null`, wenn der Wert nicht vollständig als EINE Adresse verstanden wird, nie ein Teilergebnis. */
export function liesAdresse(roh: string | null): Adresse | null {
  const wert = roh?.trim();
  if (!wert) return null;
  if (isIPv4(wert)) return { art: "v4", text: wert };
  if (!isIPv6(wert)) return null;

  // Der Zone-Index (`fe80::1%eth0`) benennt die lokale Schnittstelle, nicht das Netz. `net.isIPv6` akzeptiert
  // die Form, der eigene Zerleger versteht sie nicht.
  const gruppen = zerlegeIPv6(wert.split("%")[0]);
  if (gruppen === null) return null;
  const eingebettet = eingebetteteIPv4(gruppen);
  return eingebettet !== null ? { art: "v4", text: eingebettet } : { art: "v6", gruppen };
}

/**
 * Schreibt ein IPv6-Netz kanonisch: nachlaufende Nullgruppen des Präfixes verschmelzen mit den Nullgruppen
 * dahinter zu `::`. Sonst gäbe es zwei Schreibweisen für dasselbe Netz (`0:0:0::` neben `::`).
 */
export function formatiereIPv6Netz(praefix: number[]): string {
  const gruppen = [...praefix];
  while (gruppen.length > 0 && gruppen[gruppen.length - 1] === 0) gruppen.pop();
  return `${gruppen.map((g) => g.toString(16)).join(":")}::`;
}

/**
 * Ein Dual-Stack-Socket meldet eine IPv4-Herkunft als `::ffff:1.2.3.4`. Bliebe sie IPv6, zählte derselbe
 * Absender je nach Socket-Familie zweimal. Geprüft wird auf GRUPPEN, nicht auf Text: die Hex-Schreibweise
 * `::ffff:0102:0304` läuft durch denselben Zweig.
 */
function eingebetteteIPv4(gruppen: number[]): string | null {
  const istMapped = gruppen.slice(0, 5).every((g) => g === 0) && gruppen[5] === IPV4_MAPPED_MARKER;
  if (!istMapped) return null;
  return [gruppen[6] >>> 8, gruppen[6] & 0xff, gruppen[7] >>> 8, gruppen[7] & 0xff].join(".");
}

/**
 * Zerlegt eine von `isIPv6` bestätigte Adresse in genau acht 16-Bit-Gruppen. Zweite Prüfung mit Absicht:
 * `isIPv6` ist die Vorprüfung, diese Funktion entscheidet.
 */
function zerlegeIPv6(text: string): number[] | null {
  const teile = text.split("::");
  if (teile.length > 2) return null;

  const links = gruppenAus(teile[0]);
  if (links === null) return null;
  if (teile.length === 1) return links.length === IPV6_GRUPPEN ? links : null;

  const rechts = gruppenAus(teile[1]);
  if (rechts === null) return null;
  const fehlend = IPV6_GRUPPEN - links.length - rechts.length;
  // `::` steht für mindestens EINE Nullgruppe (`1:2:3:4:5:6:7::`).
  if (fehlend < 1) return null;
  return [...links, ...new Array<number>(fehlend).fill(0), ...rechts];
}

/** `null`, sobald ein Abschnitt keine Hex-Gruppe und kein IPv4-Schwanz ist. */
function gruppenAus(abschnitt: string): number[] | null {
  if (abschnitt === "") return [];
  const gruppen: number[] = [];
  for (const teil of abschnitt.split(":")) {
    // Ein eingebetteter IPv4-Schwanz (`64:ff9b::1.2.3.4`) sind zwei Gruppen.
    if (teil.includes(".")) {
      if (!isIPv4(teil)) return null;
      const [a, b, c, d] = teil.split(".").map(Number);
      gruppen.push((a << 8) | b, (c << 8) | d);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(teil)) return null;
    gruppen.push(Number.parseInt(teil, 16));
  }
  return gruppen;
}
