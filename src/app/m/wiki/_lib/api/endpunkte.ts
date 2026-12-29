/**
 * DIE ENDPUNKTE DER HTTP-API `/api/v1` — die eine Liste, aus der die Route verteilt (`anfrage.ts`) und die Seite
 * „Schnittstellen“ ihre Übersicht baut. Ohne Node-Importe und ohne `"use client"` (Falle 6).
 */

export type Verb = "GET" | "POST" | "PUT" | "DELETE";

export type EndpunktName =
  | "bereiche" | "seiten_des_bereichs" | "seite" | "suche" | "seite_anlegen" | "seite_aendern" | "seite_loeschen" | "datei_hochladen" | "datei_ersetzen";

export interface Endpunkt {
  name: EndpunktName;
  verb: Verb;
  /** Mit Platzhaltern in geschweiften Klammern, relativ zu `/api/v1`. */
  pfad: string;
  zweck: string;
  schreibt: boolean;
}

export const API_BASIS = "/api/v1";

export const ENDPUNKTE: readonly Endpunkt[] = [
  { name: "bereiche", verb: "GET", pfad: "/bereiche", zweck: "Bereiche des Schlüssels", schreibt: false },
  { name: "seiten_des_bereichs", verb: "GET", pfad: "/bereiche/{bereich}/seiten", zweck: "Seitenbaum eines Bereichs", schreibt: false },
  { name: "seite", verb: "GET", pfad: "/seiten/{id}", zweck: "Seite als Markdown, mit ?format=html gerendert", schreibt: false },
  { name: "suche", verb: "GET", pfad: "/suche?q=", zweck: "Volltextsuche", schreibt: false },
  { name: "seite_anlegen", verb: "POST", pfad: "/bereiche/{bereich}/seiten", zweck: "Seite anlegen", schreibt: true },
  { name: "seite_aendern", verb: "PUT", pfad: "/seiten/{id}", zweck: "Seite ändern, mit If-Match: Revision", schreibt: true },
  { name: "seite_loeschen", verb: "DELETE", pfad: "/seiten/{id}", zweck: "Seite in den Papierkorb", schreibt: true },
  { name: "datei_hochladen", verb: "POST", pfad: "/seiten/{id}/dateien", zweck: "Bild oder PDF anhängen (multipart, Feld datei)", schreibt: true },
  { name: "datei_ersetzen", verb: "PUT", pfad: "/dateien/{id}", zweck: "Neue Version unter derselben Adresse (multipart, Feld datei)", schreibt: true },
];

/** Ordnet einen Pfad (Teile nach `/api/v1`) einem Endpunkt zu; `null` = gibt es nicht, `verben` = gibt es, aber anders. */
export function finde(verb: string, teile: readonly string[]): { endpunkt: Endpunkt; werte: Record<string, string> } | { verben: Verb[] } | null {
  const passend = ENDPUNKTE.flatMap((e) => {
    const muster = e.pfad.split("?")[0].split("/").filter(Boolean);
    if (muster.length !== teile.length) return [];
    const werte: Record<string, string> = {};
    for (let i = 0; i < muster.length; i++) {
      const m = /^\{(\w+)\}$/.exec(muster[i]);
      if (m) {
        if (!teile[i]) return [];
        werte[m[1]] = teile[i];
      } else if (muster[i] !== teile[i]) return [];
    }
    return [{ endpunkt: e, werte }];
  });
  if (passend.length === 0) return null;
  return passend.find((p) => p.endpunkt.verb === verb) ?? { verben: [...new Set(passend.map((p) => p.endpunkt.verb))] };
}
