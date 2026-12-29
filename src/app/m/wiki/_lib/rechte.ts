/**
 * WER IM WIKI WAS DARF (Vorgabe `wiki-poc/SPEC.md`, Abschnitt „Rechte“) — reine Prädikate ohne Next-Kontext, damit
 * App, HTTP-API, MCP und Tests dieselbe Regel lesen:
 *
 * - Modulzugang: eine Zugangsgruppe (`SUITE_ACCESS_GROUP_WIKI`, Vorgabe `wiki-nutzer`) oder Modul-Admin
 *   (`SUITE_ADMIN_GROUP_WIKI`, Vorgabe `wiki-admin`; der Suite-Admin zählt nach `isModuleAdmin` mit).
 * - Gruppen je Bereich sind die eigenen Gruppen des Wikis (WIKI-3), keine Pocket-ID-Gruppen: `akteur.gruppen`
 *   trägt die Kennungen der Wiki-Gruppen, in denen die Person Mitglied ist (`gruppenVon` in `zugang.ts`).
 * - Lesen eines Bereichs: Modul-Admin, oder Modulzugang und (`lesenAlle` oder eine Gruppe in `lesen` oder
 *   Schreibrecht).
 * - Schreiben: Modul-Admin, oder Modulzugang und eine Gruppe in `schreiben`.
 * - Bereiche, Zugriff, Freigabelinks, API-Schlüssel: nur Modul-Admins (Personen, nie ein Schlüssel).
 * - API-Schlüssel: nur seine Bereiche, schreiben nur mit Recht `schreiben`.
 * - Freigabelink: genau sein Bereich, nur lesen.
 *
 * Die Gruppen des Bereichs UND die Mitgliedschaften der Person kommen immer aus der Datenbank, nie aus der Anfrage
 * (IDOR).
 */
import type { AuditActor } from "@/core/audit/types";
import { hasAnyGroup, isModuleAdmin } from "@/core/groups";
import { getModule, requiredGroupsFor } from "@/core/registry";
import type { Akteur } from "./typen";

type EnvLike = Record<string, string | undefined>;

/** Was die Rechteprüfung von einem Bereich braucht. */
export interface BereichRechte { id: string; lesenAlle: boolean; lesen: readonly string[]; schreiben: readonly string[] }

export function istWikiAdmin(groups: readonly string[] | null | undefined, env: EnvLike = process.env): boolean {
  return isModuleAdmin(getModule("wiki"), groups ? [...groups] : null, env);
}

export function hatWikiZugang(groups: readonly string[] | null | undefined, env: EnvLike = process.env): boolean {
  return hasAnyGroup(groups, requiredGroupsFor(getModule("wiki"), env)) || istWikiAdmin(groups, env);
}

/**
 * Die Person einer Sitzung (App) oder eines MCP-Tokens (`alsViewer`) als Akteur. Zugang und Admin aus den
 * Pocket-ID-Gruppen der Sitzung; `wikiGruppen` sind ihre Mitgliedschaften aus der Datenbank (ohne = keine).
 */
export function akteurAusViewer(
  viewer: { id?: string | null; name?: string | null; email?: string | null; groups?: readonly string[] | null },
  env: EnvLike = process.env,
  wikiGruppen: readonly string[] = [],
): Akteur {
  const pocket = [...(viewer.groups ?? [])];
  return {
    art: "person",
    sub: viewer.id ?? "",
    name: (viewer.name ?? viewer.email ?? "").trim() || "Unbekannt",
    gruppen: viewer.id ? [...wikiGruppen] : [],
    zugang: !!viewer.id && hatWikiZugang(pocket, env),
    admin: !!viewer.id && istWikiAdmin(pocket, env),
  };
}

export function istAdmin(a: Akteur): boolean {
  return a.art === "person" && a.admin;
}

export function darfSchreiben(a: Akteur, b: BereichRechte): boolean {
  switch (a.art) {
    case "person": return a.admin || (a.zugang && hasAnyGroup(a.gruppen, b.schreiben));
    case "schluessel": return a.recht === "schreiben" && a.bereichIds.includes(b.id);
    case "freigabe": return false;
  }
}

export function darfLesen(a: Akteur, b: BereichRechte): boolean {
  switch (a.art) {
    case "person": return a.admin || (a.zugang && (b.lesenAlle || hasAnyGroup(a.gruppen, b.lesen) || darfSchreiben(a, b)));
    case "schluessel": return a.bereichIds.includes(b.id);
    case "freigabe": return a.bereichId === b.id;
  }
}

/** Der Akteur für den Audit-Kontext: Personen mit `sub`, Schlüssel als gemeinsamer Zugang, Freigaben anonym. */
export function auditAkteur(a: Akteur): AuditActor {
  switch (a.art) {
    case "person": return a.sub ? { kind: "user", id: a.sub, name: a.name.slice(0, 256) } : { kind: "anonymous" };
    case "schluessel": return { kind: "access", id: `wiki:schluessel:${a.id}`, name: "API-Schlüssel" };
    case "freigabe": return { kind: "anonymous" };
  }
}
