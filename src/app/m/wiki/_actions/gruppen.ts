"use server";

/*
 * Die Gruppen des Wikis (WIKI-3) — nur Modul-Admins. Riegel, dann der Vorgang im Audit-Kontext der Person
 * (`_lib/vorgaenge.ts`); danach frischt `revalidatePath` das Layout auf (Gruppenwahl im Flyin, Bereiche).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withAuditContext } from "@/core/audit/server";
import { getDirectory, type DirectoryResult } from "@/core/directory";
import { getDb } from "../_db/client";
import { idSchema } from "../_lib/eingabe";
import { SUCHE_MAX_TREFFER, SUCHE_MIN_ZEICHEN, vorschlaege } from "../_lib/gruppen";
import { auditAkteur } from "../_lib/rechte";
import { alsErgebnis, type Ergebnis, type PersonVorschlag } from "../_lib/typen";
import {
  gruppeAnlegen, gruppeLoeschen, gruppenSortieren, gruppeUmbenennen, mitgliedEntfernen, mitgliedHinzufuegen,
} from "../_lib/vorgaenge";
import { requireWikiAktion, type PersonAkteur } from "../_lib/zugang";

async function verwalte<T>(arbeit: (akteur: PersonAkteur) => T | Promise<T>): Promise<Ergebnis<T>> {
  const r = await alsErgebnis(async () => {
    const akteur = await requireWikiAktion({ admin: true });
    return withAuditContext({ actor: auditAkteur(akteur) }, () => arbeit(akteur));
  });
  if (r.ok) revalidatePath("/m/wiki", "layout");
  return r;
}

const KEIN_VERZEICHNIS: DirectoryResult = { status: "error", people: [] };
/** `core/directory` wirft nie; die Zeile überlebt einen Austausch gegen einen Client, der es doch tut. */
async function verzeichnis(abruf: () => Promise<DirectoryResult>): Promise<DirectoryResult> {
  try { return await abruf(); } catch { return KEIN_VERZEICHNIS; }
}

export async function gruppeAnlegenAction(eingabe: unknown): Promise<Ergebnis<{ id: string }>> {
  return verwalte((a) => gruppeAnlegen(getDb(), a, eingabe));
}

export async function gruppeUmbenennenAction(gruppeId: string, eingabe: unknown): Promise<Ergebnis<null>> {
  return verwalte((a) => { gruppeUmbenennen(getDb(), a, gruppeId, eingabe); return null; });
}

export async function gruppeLoeschenAction(gruppeId: string): Promise<Ergebnis<null>> {
  return verwalte((a) => { gruppeLoeschen(getDb(), a, gruppeId); return null; });
}

export async function gruppenSortierenAction(ids: string[]): Promise<Ergebnis<null>> {
  return verwalte((a) => { gruppenSortieren(getDb(), a, Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []); return null; });
}

export async function mitgliedHinzufuegenAction(eingabe: unknown): Promise<Ergebnis<{ name: string }>> {
  // Erst das Recht (in `verwalte`), dann das Verzeichnis: dessen Antwort ist ein Ausschnitt der ganzen Organisation.
  return verwalte(async (a) => mitgliedHinzufuegen(getDb(), a, eingabe, await verzeichnis(() => getDirectory().list())));
}

export async function mitgliedEntfernenAction(eingabe: unknown): Promise<Ergebnis<null>> {
  return verwalte((a) => { mitgliedEntfernen(getDb(), a, eingabe); return null; });
}

/** Lesend: höchstens `SUCHE_MAX_TREFFER` Vorschläge ab `SUCHE_MIN_ZEICHEN` Zeichen. */
export async function suchePersonenAction(gruppeId: unknown, begriff: unknown): Promise<PersonVorschlag[]> {
  await requireWikiAktion({ admin: true });
  const id = idSchema.safeParse(gruppeId);
  const q = z.string().max(100).safeParse(begriff);
  if (!id.success || !q.success || q.data.trim().length < SUCHE_MIN_ZEICHEN) return [];
  const v = await verzeichnis(() => getDirectory().search(q.data.trim(), SUCHE_MAX_TREFFER));
  return vorschlaege(getDb(), id.data, q.data, v);
}
