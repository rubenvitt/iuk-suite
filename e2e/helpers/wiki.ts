/**
 * Was `e2e/seed-wiki.ts` anlegt und die Wiki-Specs öffnen: ein freigegebener Bereich mit festem Link, ein
 * Bereich ohne Freigabe und zwei API-Schlüssel mit festem Klartext. Nur e2e (`.data/e2e`), nie am Boot.
 */
export const WIKI_HOST = "wiki.localtest.me";
/** 24 Zeichen base64url wie `neuerFreigabeToken` (`FREIGABE_TOKEN_MUSTER`). */
export const WIKI_E2E_TOKEN = "e2eFreigabeLinkWiki".padEnd(24, "0");
export const WIKI_E2E_BEREICH = { id: "8b0c1d2e-3f40-4152-8a63-748596a7b8c9", name: "e2e Freigabe", slug: "e2e-freigabe" };
export const WIKI_E2E_INTERN = { id: "9c1d2e3f-4051-4263-9b74-8596a7b8c9da", name: "e2e Intern", slug: "e2e-intern" };
/** Seiten im freigegebenen Bereich: Start (mit Suchwort) und eine Unterseite; im internen Bereich eine Seite. */
export const WIKI_E2E_SEITEN = {
  start: { id: "a1b2c3d4-e5f6-4789-8abc-def012345678", titel: "Funkkanäle", slug: "funkkanaele" },
  unter: { id: "b2c3d4e5-f6a7-4890-9bcd-ef0123456789", titel: "Akkus laden", slug: "akkus-laden" },
  dateien: { id: "d4e5f6a7-b8c9-4a12-9def-012345678901", titel: "Dateien", slug: "dateien" },
  intern: { id: "c3d4e5f6-a7b8-4901-8cde-f01234567890", titel: "Nur intern", slug: "nur-intern" },
};
/** `wk_` plus 43 Zeichen base64url (`schluessel.ts`, `MUSTER`). */
export const WIKI_E2E_SCHLUESSEL = {
  schreiben: `wk_${"e2eSchreibSchluesselWiki".padEnd(43, "0")}`,
  lesen: `wk_${"e2eLeseSchluesselWiki".padEnd(43, "1")}`,
};
/** Eine Wiki-Gruppe (WIKI-3) für beide Bereiche, mit einem Mitglied mit langem Namen (Überlauf am Telefon). */
export const WIKI_E2E_GRUPPE = { id: "f6a7b8c9-d0e1-4234-8f01-234567890123", name: "e2e Redaktion" };
export const WIKI_E2E_MITGLIED = { nutzer: "e2e-wiki-mitglied", name: "Wilhelmine Mustermann-Schnarrenberger-Lüdenscheidt" };
/** Bekannt, aber in keiner Gruppe: die Personensuche der Gruppenverwaltung findet sie (`personen`). */
export const WIKI_E2E_PERSON = { nutzer: "e2e-wiki-person", name: "e2e Wiki Person" };
