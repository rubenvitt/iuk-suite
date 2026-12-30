/**
 * Wohin `[[Titel]]` im Markdown führt und was aus internen Links in der Leseansicht wird. Rein, ohne Node und ohne
 * `"use client"` (Falle 6): Seiten, API, Leseansicht und die Vorschau im Editor lösen gleich auf.
 */
import { anker as slugAus } from "./markdown/anker";
import { dateiIdAusPfad, freigabeDateiPfad, freigabePfad, freigabeSeitePfad } from "./pfade";
import { slugsAusPfad } from "./baum";

export interface Verweisziel {
  titel: string;
  slug: string;
  pfad: string;
  /** Liegt im selben Bereich wie die Seite, auf der der Link steht. */
  hier: boolean;
  bereich: string;
}

const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/**
 * Löst den Text aus `[[…]]` auf: erst Seiten im selben Bereich, dann in den anderen, je nach Titel und dann nach Slug.
 * Der Slug bleibt beim Umbenennen stehen, ein Link auf den alten Titel trägt also weiter.
 */
export function verweisAufloeser(ziele: readonly Verweisziel[]): (ziel: string) => string | null {
  const stufen = [true, false].flatMap((hier) => {
    const titel = new Map<string, string>();
    const slugs = new Map<string, string>();
    for (const z of ziele) {
      if (z.hier !== hier) continue;
      const t = norm(z.titel);
      if (!titel.has(t)) titel.set(t, z.pfad);
      if (!slugs.has(z.slug)) slugs.set(z.slug, z.pfad);
    }
    return [{ karte: titel, form: norm }, { karte: slugs, form: slugAus }];
  });
  return (ziel) => {
    for (const { karte, form } of stufen) {
      const pfad = karte.get(form(ziel));
      if (pfad) return pfad;
    }
    return null;
  };
}

/** Der Schnipsel für einen Link auf diese Seite: `[[Titel]]`, wo das eindeutig ankommt, sonst über Slug oder Adresse. */
export function verweisSchnipsel(z: Verweisziel, text: string, loese: (ziel: string) => string | null): { vor: string; nach: string } {
  const titel = z.titel.replace(/[[\]|\n]/g, " ").trim();
  for (const ziel of [z.titel, z.slug]) {
    if (/[[\]|\n]/.test(ziel) || loese(ziel) !== z.pfad) continue;
    if (text) return { vor: `[[${ziel}|`, nach: "]]" };
    return { vor: ziel === z.titel ? `[[${ziel}]]` : `[[${ziel}|${titel}]]`, nach: "" };
  }
  return text ? { vor: "[", nach: `](${z.pfad})` } : { vor: `[${titel}](${z.pfad})`, nach: "" };
}

/**
 * Interne Links in der Leseansicht `/o/<token>`: Seiten des freigegebenen Bereichs bekommen ihre öffentliche Adresse,
 * auch wenn jemand die ganze Adresse der App eingefügt hat (`host`). Alles andere in der App führte nur zur Anmeldung
 * und wird Text. Fremde Adressen, `mailto:`, Anker und relative Links bleiben.
 */
export function linkInFreigabe(token: string, bereichSlugs: readonly string[], host: string): (href: string) => string | null {
  return (href) => {
    let pfad = href;
    if (/^https?:/i.test(href)) {
      const url = URL.canParse(href) ? new URL(href) : null;
      if (!url || !host || url.host.toLowerCase() !== host.toLowerCase()) return href;
      pfad = `${url.pathname}${url.search}${url.hash}`;
    }
    if (!pfad.startsWith("/") || pfad.startsWith("/o/")) return href;
    const anker = /#.*$/.exec(pfad)?.[0] ?? "";
    const innen = pfad.replace(/[?#].*$/, "").replace(/\/$/, "");
    const datei = dateiIdAusPfad(innen);
    if (datei) return freigabeDateiPfad(token, datei);
    const { bereich, seite } = slugsAusPfad(innen);
    if (!bereich || !bereichSlugs.includes(bereich) || innen.split("/").length > (innen.startsWith("/m/") ? 6 : 4)) return null;
    return seite ? `${freigabeSeitePfad(token, seite)}${anker}` : freigabePfad(token);
  };
}
