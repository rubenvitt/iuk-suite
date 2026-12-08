import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auditActor, auditDenied } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { hasAnyGroup, isModuleAdmin } from "@/core/groups";
import { getModule, requiredGroupsFor } from "@/core/registry";
import { istAbstimmenHost } from "./host";

export type Viewer = Session["user"];
type EnvLike = Record<string, string | undefined>;

/** Wer in einer Server Action handelt. `istAdmin` ist Modul-Admin (`isModuleAdmin`), nicht der suiteweite Schalter. */
export type Akteur = { sub: string; name: string | null; istAdmin: boolean };

/**
 * Zugang zur Verwaltung über die Zugangsgruppen (`SUITE_ACCESS_GROUP_ABSTIMMEN`, Vorgabe `abstimmen-nutzer`
 * und `abstimmen-admin`). Das Modul ist `requiresAuth: false` (öffentliche Teilpfade), also gatet die
 * Middleware die Verwaltung nicht — dieser Riegel ist die Grenze.
 */
export function hatAbstimmenZugang(groups: readonly string[] | null | undefined, env: EnvLike = process.env): boolean {
  return hasAnyGroup(groups, requiredGroupsFor(getModule("abstimmen"), env));
}

/** Sehen und verwalten dürfen Besitzer:in und Modul-Admins. */
export function darfVerwalten(akteur: Akteur, besitzerSub: string): boolean {
  return akteur.sub === besitzerSub || akteur.istAdmin;
}

/** Riegel für Layout UND jede Seite. Ohne Sitzung → Login, ohne Gruppe → 404; beides mit Audit-Zeile. */
export async function requireAbstimmenZugang(): Promise<Viewer> {
  const viewer = (await auth())?.user;
  if (!viewer) {
    redirect(`/login?callbackUrl=${encodeURIComponent("/m/abstimmen")}`);
  }
  if (!hatAbstimmenZugang(viewer.groups)) {
    auditDenied("abstimmen", auditActor(viewer));
    notFound();
  }
  return viewer;
}

/** Die angemeldete Person als `Akteur` — dasselbe Prädikat für Seiten und Actions (`isModuleAdmin`). */
export function akteurAus(viewer: Viewer): Akteur {
  return {
    sub: viewer.id,
    name: viewer.name?.trim() || null,
    istAdmin: isModuleAdmin(getModule("abstimmen"), viewer.groups ? [...viewer.groups] : null),
  };
}

/** Riegel für Server Actions: Host, Sitzung, Zugang. Wurf statt Umleitung. */
export async function requireAbstimmenAktion(): Promise<Akteur> {
  const kopf = await headers();
  const viewer = (await auth())?.user;
  if (!istAbstimmenHost(kopf)) { auditDenied("abstimmen", auditActor(viewer)); throw new Error("Forbidden"); }
  if (!viewer) throw new Error("Forbidden");
  if (!hatAbstimmenZugang(viewer.groups)) { auditDenied("abstimmen", auditActor(viewer)); throw new Error("Forbidden"); }
  return akteurAus(viewer);
}
