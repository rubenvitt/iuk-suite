/**
 * DER BACKSTOP-RIEGEL DES WIKIS. Das Modul steht mit `requiresAuth: false` in der Registry (die Leseansicht über den
 * Freigabelink, `/o/<token>`, geht ohne Anmeldung), deshalb gatet die Middleware hier nichts. Jede Seite außer der
 * Leseansicht ruft `requireWikiZugang` — im Layout UND in der Seite (eine Route Group ist keine Sicherheitsgrenze);
 * Server Actions rufen `requireWikiAktion`. Was der Akteur danach je Bereich darf, prüfen die Vorgänge
 * (`vorgaenge.ts`) mit `rechte.ts`.
 */
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auditDenied } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { getModule, prodHostsFor } from "@/core/registry";
import { resolveHost } from "@/core/routing";
import { getDb, type WikiDb } from "../_db/client";
import { gruppenVon, merkePerson } from "./gruppen";
import { istWikiHost } from "./host";
import { akteurAusViewer, auditAkteur } from "./rechte";
import { WikiFehler, type Akteur } from "./typen";

export type Viewer = Session["user"];
export type PersonAkteur = Extract<Akteur, { art: "person" }>;

/**
 * Wohin nach der Anmeldung: absolut auf den Wiki-Host (Vorbild `wartung/_lib/zugang.ts`, `loginZiel`). Ein
 * relatives Ziel löste Auth.js gegen den Portal-Host auf, und dort gibt es diesen Pfad nicht.
 */
export function loginZiel(kopf: Headers, pfad: string): string {
  const angefragt = resolveHost(kopf);
  const host = prodHostsFor(getModule("wiki"))[0] ?? (istWikiHost(kopf) ? angefragt.split(":")[0] : undefined);
  if (!host) return `/m/wiki${pfad === "/" ? "" : pfad}`;
  const proto = kopf.get("x-forwarded-proto")?.split(",")[0].trim() || "http";
  const port = angefragt.split(":")[1];
  return `${proto}://${host}${port ? `:${port}` : ""}${pfad}`;
}

/**
 * Riegel für Layout und Seiten der App: Host, Sitzung, Modulzugang. Ohne Sitzung → Login und zurück nach `pfad`;
 * ohne Zugang → 404 mit Audit-Zeile. `admin: true` verlangt zusätzlich Modul-Admin (Schnittstellen, Bereiche).
 */
export async function requireWikiZugang(pfad = "/", optionen: { admin?: boolean } = {}): Promise<{ viewer: Viewer; akteur: PersonAkteur }> {
  const kopf = await headers();
  if (!istWikiHost(kopf)) notFound();
  const viewer = (await auth())?.user;
  if (!viewer) {
    redirect(`/login?callbackUrl=${encodeURIComponent(loginZiel(kopf, pfad))}`);
  }
  const ohne = akteurAusViewer(viewer) as PersonAkteur;
  if (!ohne.zugang || (optionen.admin && !ohne.admin)) {
    auditDenied("wiki", auditAkteur(ohne));
    notFound();
  }
  const db = getDb();
  merkePerson(db, viewer.id, viewer.name);
  return { viewer, akteur: mitGruppen(db, viewer) };
}

/** Der Akteur mit seinen Wiki-Gruppen aus der Datenbank (WIKI-3) — erst nach der Zugangsprüfung. */
export function mitGruppen(db: WikiDb, viewer: Viewer): PersonAkteur {
  return akteurAusViewer(viewer, process.env, gruppenVon(db, viewer.id)) as PersonAkteur;
}

/**
 * Der Kern von `requireWikiAktion` ohne Host und Sitzung — für den MCP-Server mit der Person aus dem Token
 * (`alsViewer`). Wurf `Forbidden` statt Umleitung; jede Ablehnung schreibt eine Audit-Zeile.
 */
export function wikiAktionFuer(viewer: Viewer | null | undefined, optionen: { admin?: boolean } = {}, db?: WikiDb): PersonAkteur {
  if (!viewer) throw new Error("Forbidden");
  const ohne = akteurAusViewer(viewer) as PersonAkteur;
  if (!ohne.zugang || (optionen.admin && !ohne.admin)) {
    auditDenied("wiki", auditAkteur(ohne));
    throw new Error("Forbidden");
  }
  return mitGruppen(db ?? getDb(), viewer);
}

/** Riegel für Server Actions: Host, Sitzung, Modulzugang (`admin` zusätzlich Modul-Admin). Wurf statt Umleitung;
 * eine fehlende Sitzung ist ein `WikiFehler`, damit die Oberfläche es sagt statt mit HTTP 500 abzubrechen. */
export async function requireWikiAktion(optionen: { admin?: boolean } = {}): Promise<PersonAkteur> {
  const kopf = await headers();
  const viewer = (await auth())?.user;
  if (!istWikiHost(kopf)) {
    if (viewer) auditDenied("wiki", auditAkteur(akteurAusViewer(viewer)));
    throw new Error("Forbidden");
  }
  if (!viewer) throw new WikiFehler("verboten", "Deine Anmeldung ist abgelaufen. Lade die Seite neu und melde dich an.");
  return wikiAktionFuer(viewer, optionen);
}
