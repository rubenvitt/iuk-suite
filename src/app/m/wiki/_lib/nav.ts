import type { SuiteNavItem } from "@/core/shell/types";

/**
 * Die Navigation des Wikis in der Suite-Leiste. Bereiche und Seiten stehen nicht hier, sondern in der eigenen
 * Seitenleiste des Wikis (`_ui/WikiRahmen.tsx`); hier nur die Wege daneben. Dieselben Prädikate riegeln die Seiten:
 * der Papierkorb für alle, die irgendwo schreiben, Bereiche, Gruppen und Schnittstellen nur für Modul-Admins
 * (`requireWikiZugang(…, { admin: true })`).
 *
 * „Schnittstellen“ (`/schnittstellen`) liefert die Seite für MCP, HTTP-API und API-Schlüssel.
 */
export function wikiNav(r: { admin: boolean; schreibt: boolean }): SuiteNavItem[] {
  return [
    { key: "seiten", title: "Seiten", href: "/", ikon: "reader", auffang: true },
    ...(r.schreibt || r.admin ? [{ key: "papierkorb", title: "Papierkorb", href: "/papierkorb", ikon: "archiv" as const }] : []),
    ...(r.admin
      ? [
          { key: "bereiche", title: "Bereiche", href: "/bereiche", ikon: "einstellungen" as const, abschnitt: "Verwaltung" },
          { key: "gruppen", title: "Gruppen", href: "/gruppen", ikon: "teilnehmer" as const, abschnitt: "Verwaltung" },
          { key: "schnittstellen", title: "Schnittstellen", href: "/schnittstellen", ikon: "rechte" as const, abschnitt: "Verwaltung" },
        ]
      : []),
  ];
}
