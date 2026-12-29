"use server";

/**
 * Server Actions der Seite „Schnittstellen“: API-Schlüssel anlegen und widerrufen (nur Modul-Admins). Riegel
 * `requireWikiAktion({ admin: true })`, Arbeit in den Vorgängen (`_lib/vorgaenge.ts`, prüfen Admin noch einmal),
 * geschrieben im Audit-Kontext der Person. Der Klartext eines neuen Schlüssels geht genau einmal an die Oberfläche.
 */
import { revalidatePath } from "next/cache";
import { withAuditContext } from "@/core/audit/server";
import { getDb } from "../_db/client";
import { auditAkteur } from "../_lib/rechte";
import { alsErgebnis, type Ergebnis, type SchluesselDTO } from "../_lib/typen";
import { schluesselAnlegen, schluesselWiderrufen } from "../_lib/vorgaenge";
import { requireWikiAktion, type PersonAkteur } from "../_lib/zugang";

async function verwalte<T>(arbeit: (akteur: PersonAkteur) => T): Promise<Ergebnis<T>> {
  const r = await alsErgebnis(async () => {
    const akteur = await requireWikiAktion({ admin: true });
    return withAuditContext({ actor: auditAkteur(akteur) }, () => arbeit(akteur));
  });
  if (r.ok) revalidatePath("/m/wiki", "layout");
  return r;
}

export async function schluesselAnlegenAktion(eingabe: unknown): Promise<Ergebnis<{ schluessel: SchluesselDTO; klartext: string }>> {
  return verwalte((akteur) => schluesselAnlegen(getDb(), akteur, eingabe));
}

export async function schluesselWiderrufenAktion(schluesselId: string): Promise<Ergebnis<null>> {
  return verwalte((akteur) => {
    schluesselWiderrufen(getDb(), akteur, schluesselId);
    return null;
  });
}
