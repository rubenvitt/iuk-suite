import { dateiIdAusPfad } from "../pfade";

/** Wie die Darstellung Markdown ausgibt — dieselben Optionen für React und HTML. */
export interface DarstellungsOptionen {
  /**
   * Um wie viele Stufen Überschriften tiefer gesetzt werden. Vorgabe 1: `#` wird `<h2>`, weil der Seitentitel das
   * `<h1>` ist. 0 für eine Darstellung ohne eigenen Titel.
   */
  ebeneVersatz?: 0 | 1 | 2 | 3;
  /**
   * Bildet die Dateipfade aus dem Markdown (`/dateien/<id>`) auf die Adresse ab, unter der der Leser sie abrufen
   * darf — in der Leseansicht `freigabeDateiPfad(token, id)`. Ohne: der Pfad bleibt.
   */
  dateiUrl?: (dateiId: string) => string;
  /**
   * Bildet interne Links ab (alles außer Dateien): die Adresse, unter der dieser Leser das Ziel erreicht, oder `null`,
   * wenn es für ihn keins ist; dann bleibt der Linktext als Text stehen. Ohne: der Link bleibt.
   */
  linkZiel?: (href: string) => string | null;
  /** Die Adresse der Seite hinter `[[ziel]]`, `null` = gibt es (hier) nicht. Ohne: der Text ohne Link. */
  seitenLink?: (ziel: string) => string | null;
  /** Hebt diesen Begriff (Suche) in Textteilen hervor (`<mark>`), ohne Groß-/Kleinschreibung. */
  hervorheben?: string;
}

export function bildAdresse(src: string, o: DarstellungsOptionen): string {
  const id = dateiIdAusPfad(src);
  return id && o.dateiUrl ? o.dateiUrl(id) : src;
}

/** `null` = kein Link, nur der Text. */
export function linkAdresse(href: string, o: DarstellungsOptionen): string | null {
  const id = dateiIdAusPfad(href);
  if (id && o.dateiUrl) return o.dateiUrl(id);
  return o.linkZiel ? o.linkZiel(href) : href;
}

export function ueberschriftTag(ebene: 1 | 2 | 3, o: DarstellungsOptionen): "h1" | "h2" | "h3" | "h4" | "h5" | "h6" {
  return `h${Math.min(ebene + (o.ebeneVersatz ?? 1), 6)}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
}

/** Zerlegt Text an den Stellen des Suchbegriffs: gerade Indizes normal, ungerade Treffer. */
export function teileNachTreffer(text: string, begriff: string | undefined): string[] {
  const q = begriff?.trim().toLocaleLowerCase("de");
  if (!q) return [text];
  const klein = text.toLocaleLowerCase("de");
  if (klein.length !== text.length) return [text];
  const raus: string[] = [];
  let p = 0;
  for (let k = klein.indexOf(q); k >= 0; k = klein.indexOf(q, p)) {
    raus.push(text.slice(p, k), text.slice(k, k + q.length));
    p = k + q.length;
  }
  raus.push(text.slice(p));
  return raus;
}
