"use server";

import { z } from "zod";
import { auditActor, withAuditContext } from "@/core/audit/server";
import { getDirectory, type DirectoryResult } from "@/core/directory";
import { RateLimiter } from "@/core/ratelimit";
import { getDb } from "../_db/client";
import { entferneMitglied, ladeEin, mitgliederVon, SUCHE_MAX_TREFFER, SUCHE_MIN_ZEICHEN, teileInOrganisation, vorschlaege, type Mitglied, type PersonVorschlag, type TeilenErgebnis } from "../_lib/mitglieder";
import { rechteAn } from "../_lib/rechte";
import { bearbeiterAus, personAus, requireKommplanAktion } from "../_lib/zugang";

// Teilen in der Organisation und Einladen (`_lib/mitglieder.ts`): Plan und Recht (verwalten) werden dort gegen die
// Datenbank aufgelöst (IDOR). Das Personenverzeichnis ist die ganze Organisation, nicht nur das Modul: Suche und
// Einladung fragen es nur für Modul-Admins (IDA-513). `verwalten` am Plan genügt dafür nicht, das hat jede Person mit
// Zugang an einem selbst angelegten Plan. Eigentümer finden und laden ein, wen das Modul kennt (`kommplan_person`).

const ID = z.string().min(1).max(64);
const LEER: DirectoryResult = { status: "error", people: [] };
/** `core/directory` wirft nie; die Zeile überlebt einen Austausch gegen einen Client, der es doch tut. */
async function ohneAusfall(abruf: () => Promise<DirectoryResult>): Promise<DirectoryResult> {
  try { return await abruf(); } catch { return LEER; }
}
/** Je Person, nicht je Plan. Der Client fragt frühestens alle 200 ms; von Hand kommt niemand an die Grenze. */
const suchen = new RateLimiter({ windowMs: 60_000, max: 60 });

export async function teileInOrganisationAction(planId: unknown): Promise<TeilenErgebnis> {
  const viewer = await requireKommplanAktion();
  return withAuditContext({ actor: auditActor(viewer) }, async () => teileInOrganisation(getDb(), planId, personAus(viewer)));
}

export async function ladeEinAction(eingabe: unknown): Promise<TeilenErgebnis> {
  const viewer = await requireKommplanAktion();
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const person = personAus(viewer);
    const verzeichnis = person.admin ? await ohneAusfall(() => getDirectory().list()) : LEER;
    return ladeEin(getDb(), eingabe, bearbeiterAus(viewer), person, Date.now(), verzeichnis);
  });
}

export async function entferneMitgliedAction(eingabe: unknown): Promise<TeilenErgebnis> {
  const viewer = await requireKommplanAktion();
  return withAuditContext({ actor: auditActor(viewer) }, async () => entferneMitglied(getDb(), eingabe, personAus(viewer)));
}

/** Lesend: die Eingeladenen beim Öffnen von „Teilen" (ein zweiter Tab hat vielleicht eingeladen). */
export async function ladeMitgliederAction(planId: unknown): Promise<Mitglied[] | null> {
  const viewer = await requireKommplanAktion();
  const id = ID.safeParse(planId);
  return id.success && rechteAn(getDb(), id.data, personAus(viewer)).verwalten ? mitgliederVon(getDb(), id.data) : null;
}

/** Lesend: höchstens `SUCHE_MAX_TREFFER` Vorschläge ab `SUCHE_MIN_ZEICHEN` Zeichen, nur für wer den Plan verwaltet. `null`: zu viele Suchen. */
export async function suchePersonenAction(planId: unknown, begriff: unknown): Promise<PersonVorschlag[] | null> {
  const viewer = await requireKommplanAktion();
  const id = ID.safeParse(planId);
  const q = z.string().max(100).safeParse(begriff);
  if (!id.success || !q.success || q.data.trim().length < SUCHE_MIN_ZEICHEN) return [];
  const person = personAus(viewer);
  if (person.nutzer === null || !rechteAn(getDb(), id.data, person).verwalten) return [];
  if (!suchen.check(person.nutzer)) return null;
  const verzeichnis = person.admin ? await ohneAusfall(() => getDirectory().search(q.data.trim(), SUCHE_MAX_TREFFER)) : LEER;
  return vorschlaege(getDb(), id.data, q.data, verzeichnis);
}
