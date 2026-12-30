/**
 * WER DARF DEN TECHNISCHEN CHECK ÖFFNEN UND SENDEN (IDA-490, Etappe 2). Zwei Wege:
 * - angemeldet mit Zugang zum Modul (`hatFahrzeugeZugang`): jedes Fahrzeug;
 * - die Sitzung aus dem Übergang (`sitzung.ts`): genau das eine Fahrzeug, an das sie gebunden ist, und nur solange
 *   die Lagerbuch-Karte dahinter nicht gesperrt ist (IDA-516, bei jedem Zugriff gefragt).
 * Seite und Routen fragen beide dasselbe. Dazu die Hilfen der multipart-Routen (Vorbild `wartung/_lib/koerper.ts`).
 * Kein `"use client"`.
 */
import type { Session } from "next-auth";
import type { AuditActor } from "@/core/audit/types";
import { auditActor } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { karteAktiv } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { getDb } from "../../_db/client";
import { istFahrzeugeHost } from "../host";
import { pruefeMeldelink } from "../meldelink";
import { darfFahrzeugeVerwalten, hatFahrzeugeZugang, vorbelegterName } from "../zugang";
import { leseSitzung, TECHNIK_COOKIE, type TechnikSitzung } from "./sitzung";
import type { CheckArt } from "./typen";

export type TechnikZugriff =
  | { art: "konto"; viewer: Session["user"] }
  | { art: "sitzung"; sitzung: TechnikSitzung };

/** Der Zugriff aus Anmeldung und Cookie; das Konto geht vor. `null` = weder noch. */
export async function technikZugriff(cookie: string | undefined): Promise<TechnikZugriff | null> {
  const viewer = (await auth())?.user ?? null;
  if (viewer && hatFahrzeugeZugang(viewer.groups)) return { art: "konto", viewer };
  const sitzung = await leseSitzung(cookie);
  if (!sitzung || (sitzung.karte && !karteAktiv(sitzung.karte))) return null;
  return { art: "sitzung", sitzung };
}

/** Darf dieser Zugriff an diesem Fahrzeug arbeiten? Die Sitzung nur an ihrem. */
export const darfFahrzeug = (z: TechnikZugriff, stammId: string): boolean => z.art === "konto" || z.sitzung.stammId === stammId;

/** Darf dieser Zugriff prüfen und sperren? Eine Sitzung mit Umfang `melden` nicht. */
export const darfPruefen = (z: TechnikZugriff): boolean => z.art === "konto" || z.sitzung.umfang === "check";

/** Der Fuhrparkcheck gehört dem Fuhrpark: nur mit Konto und Verwaltungsrecht, nie mit einer Sitzung aus dem Lagerbuch. */
export const darfArt = (z: TechnikZugriff, art: CheckArt): boolean =>
  darfPruefen(z) && (art === "technisch" || (z.art === "konto" && darfFahrzeugeVerwalten(z.viewer.groups)));

/* ---------- Mangel direkt melden (Etappe 3) ---------- */

export type MeldeZugriff = TechnikZugriff | { art: "link"; link: { id: string; bezeichnung: string } };

/**
 * Wer Mängel direkt melden darf: das Konto mit Zugang, sonst der Meldelink aus der Abfrage (`?k=`), sonst die
 * Sitzung aus dem Übergang. Der gerade gescannte Link geht vor eine Sitzung, die noch von vorhin gilt.
 */
export async function meldeZugriff(cookie: string | undefined, schluessel: unknown): Promise<MeldeZugriff | null> {
  const z = await technikZugriff(cookie);
  if (z?.art === "konto") return z;
  const link = pruefeMeldelink(getDb(), schluessel);
  return link ? { art: "link", link } : z;
}

/** Mit dem Meldelink jedes Fahrzeug im Dienst (das prüft `speichereDirektmeldung`), sonst wie beim Check. */
export const darfFahrzeugMelden = (z: MeldeZugriff, stammId: string): boolean => z.art === "link" || darfFahrzeug(z, stammId);

export function meldeAkteurAus(z: MeldeZugriff): AuditActor {
  return z.art === "link" ? { kind: "access", id: `fahrzeuge:meldelink:${z.link.id}`, name: `Meldelink ${z.link.bezeichnung}` } : akteurAus(z);
}

export function quelleAus(z: TechnikZugriff): { typ: "oidc" | "uebergang"; id: string | null } {
  return z.art === "konto" ? { typ: "oidc", id: z.viewer.id || null } : { typ: "uebergang", id: z.sitzung.quelle || null };
}

export function akteurAus(z: TechnikZugriff): AuditActor {
  if (z.art === "konto") return auditActor(z.viewer);
  return { kind: "access", id: `fahrzeuge:uebergang:${z.sitzung.stammId}`, name: "Übergang aus dem Lagerbuch" };
}

/** Der Name, mit dem das Namensfeld startet: aus der Anmeldung, sonst leer. */
export const namensVorschlag = (z: TechnikZugriff): string => (z.art === "konto" ? vorbelegterName(z.viewer) : "");

/** Das Cookie aus den Kopfzeilen einer Anfrage (Route Handler). */
export function cookieAus(req: Request): string | undefined {
  const kopf = req.headers.get("cookie") ?? "";
  for (const teil of kopf.split(";")) {
    const [name, ...rest] = teil.trim().split("=");
    if (name === TECHNIK_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/* ---------- multipart-Routen ---------- */

export type SendeAntwort =
  | { ok: true; checkId?: string; meldungId?: string }
  | { ok: false; fehler: string; feld?: string };

const KOPF = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } as const;

export function antwort(status: number, koerper: SendeAntwort): Response {
  return new Response(JSON.stringify(koerper), { status, headers: KOPF });
}

/** Für Route Handler, erste Anweisung: fremder Host → 404. */
export function hostAbweisung(req: Request): Response | null {
  return istFahrzeugeHost(new Headers(req.headers)) ? null : new Response("Not found", { status: 404 });
}

/** Eine fremde Seite darf hier nichts abschicken. */
export function fremdeHerkunft(req: Request): boolean {
  const herkunft = req.headers.get("origin");
  if (!herkunft) return false;
  try {
    return new URL(herkunft).host !== req.headers.get("host");
  } catch {
    return true;
  }
}

/** Den Körper lesen, aber nie mehr als `max` Bytes; gezählt wird beim Lesen. */
export async function formularGelesen(req: Request, max: number): Promise<FormData | "zu_gross" | null> {
  const angegeben = req.headers.get("content-length");
  if (angegeben !== null && (!/^\d+$/.test(angegeben) || Number(angegeben) > max)) return "zu_gross";
  const reader = req.body?.getReader();
  if (!reader) return null;
  let bytes = 0;
  const teile: Uint8Array[] = [];
  try {
    while (true) {
      const teil = await reader.read();
      if (teil.done) break;
      bytes += teil.value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        return "zu_gross";
      }
      teile.push(teil.value);
    }
    return await new Request(req.url, {
      method: "POST",
      headers: { "content-type": req.headers.get("content-type") ?? "" },
      body: new Uint8Array(Buffer.concat(teile)),
    }).formData();
  } catch {
    return null;
  }
}

export function datei(wert: FormDataEntryValue | null): File | null {
  return wert instanceof File && wert.size > 0 ? wert : null;
}
