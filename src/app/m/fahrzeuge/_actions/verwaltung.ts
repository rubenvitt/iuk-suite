"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditActor, withAuditContext } from "@/core/audit/server";
import { getDb } from "../_db/client";
import { type ActionErgebnis } from "../_lib/actionErgebnis";
import { listeFahrzeuge, loescheFahrzeug, NichtGefunden, NochImDienst, SchonVergeben, setzeAktiv, speichereFahrzeug, type FahrzeugDTO } from "../_lib/daten";
import { fahrzeugEingabe } from "../_lib/eingabe";
import { legeHallenlinkAn, setzeHallenlinkAnzeige, widerrufeHallenlink } from "../_lib/hallenlink";
import { anzeigeSchema } from "../_lib/halle/regeln";
import { legeMeldelinkAn, widerrufeMeldelink } from "../_lib/meldelink";
import { entscheidungenSchema, wendeErstimportAn, zugeordneteSchluessel, type Erstimportergebnis } from "../_lib/erstimport/anwenden";
import { planeErstimport } from "../_lib/erstimport/plan";
import { leseKandidaten } from "../_lib/erstimport/quellen";
import { anzeigeName, requireFahrzeugeVerwaltenAktion } from "../_lib/zugang";
import { pruefFehler } from "@/core/formular/fehler";

/** Nach jedem Schreiben: alle Seiten des Moduls mit neuem Bestand. */
function neuLaden(): void {
  revalidatePath("/m/fahrzeuge", "layout");
}

/** Die erwartbaren Fehler werden zum Satz am Feld bzw. oben im Formular; alles andere wirft weiter. */
function alsErgebnis<T>(schreiben: () => T): ActionErgebnis<T> {
  try {
    const wert = schreiben();
    neuLaden();
    return { ok: true, wert } as ActionErgebnis<T>;
  } catch (e) {
    if (e instanceof SchonVergeben) return { ok: false, fehler: e.message, feldFehler: { [e.feld]: e.message } };
    if (e instanceof NichtGefunden || e instanceof NochImDienst) return { ok: false, fehler: e.message };
    throw e;
  }
}

const idSchema = z.string().min(1).max(64);

/** Anlegen (`id === null`) oder ändern. */
export async function fahrzeugSpeichernAction(id: string | null, eingabe: unknown): Promise<ActionErgebnis<FahrzeugDTO>> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  if (id !== null && !idSchema.safeParse(id).success) return { ok: false, fehler: "Dieses Fahrzeug gibt es nicht mehr. Lad die Seite neu." };
  const e = fahrzeugEingabe.safeParse(eingabe);
  if (!e.success) return pruefFehler(e.error);
  return withAuditContext({ actor: auditActor(viewer) }, async () => alsErgebnis(() => speichereFahrzeug(getDb(), id, e.data)));
}

/** Aktivieren oder deaktivieren. */
export async function aktivSetzenAction(id: string, aktiv: boolean): Promise<ActionErgebnis> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  if (!idSchema.safeParse(id).success || typeof aktiv !== "boolean") return { ok: false, fehler: "Dieses Fahrzeug gibt es nicht mehr. Lad die Seite neu." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const r = alsErgebnis(() => setzeAktiv(getDb(), id, aktiv));
    return r.ok ? { ok: true } : r;
  });
}

/** Löscht ein Fahrzeug außer Dienst; ein Fahrzeug im Dienst lehnt die Action ab. */
export async function fahrzeugLoeschenAction(id: string): Promise<ActionErgebnis> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  if (!idSchema.safeParse(id).success) return { ok: false, fehler: "Dieses Fahrzeug gibt es nicht mehr. Lad die Seite neu." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const r = alsErgebnis(() => loescheFahrzeug(getDb(), id));
    return r.ok ? { ok: true } : r;
  });
}

/**
 * Wendet den Erstimport an. Der Plan wird hier NEU gebaut (die Apps können sich seit dem Seitenaufruf
 * geändert haben); die Entscheidungen beziehen sich auf die Schlüssel der Vorschläge.
 */
export async function erstimportAction(eingabe: unknown): Promise<ActionErgebnis<Erstimportergebnis>> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  const e = entscheidungenSchema.safeParse(eingabe);
  if (!e.success) return { ok: false, fehler: "Die Auswahl ist unvollständig. Bitte die Seite neu laden." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const { kandidaten, fehler } = leseKandidaten();
    if (fehler.length > 0) return { ok: false, fehler: `Nicht lesbar: ${fehler.join(", ")}. Bitte später noch einmal versuchen.` };
    const db = getDb();
    return alsErgebnis(() => wendeErstimportAn(db, planeErstimport(kandidaten, listeFahrzeuge(db), zugeordneteSchluessel(db)), e.data, anzeigeName(viewer)));
  });
}

const hallenlinkBezeichnung = z.string().trim().min(1, "Bitte eine Bezeichnung angeben, etwa „Bildschirm Halle“.").max(60, "Die Bezeichnung darf höchstens 60 Zeichen lang sein.");

/** Legt einen Hallenlink an (IDA-409). Den Schlüssel gibt es nur in dieser Antwort; den Link baut der Browser. */
export async function hallenlinkAnlegenAction(bezeichnung: unknown): Promise<ActionErgebnis<{ schluessel: string }>> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  const b = hallenlinkBezeichnung.safeParse(bezeichnung);
  if (!b.success) return { ok: false, fehler: b.error.issues[0].message, feldFehler: { bezeichnung: b.error.issues[0].message } };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const { schluessel } = legeHallenlinkAn(getDb(), b.data, anzeigeName(viewer));
    neuLaden();
    return { ok: true, wert: { schluessel } };
  });
}

/** Was der Bildschirm mit diesem Link zeigt (IDA-502); er übernimmt es mit dem nächsten Takt. */
export async function hallenlinkAnzeigeAction(id: unknown, anzeige: unknown): Promise<ActionErgebnis> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  const a = anzeigeSchema.safeParse(anzeige);
  if (!idSchema.safeParse(id).success || !a.success) return { ok: false, fehler: "Wähl mindestens eine Ansicht." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    if (!setzeHallenlinkAnzeige(getDb(), id as string, a.data)) return { ok: false, fehler: "Diesen Link gibt es nicht mehr." };
    neuLaden();
    return { ok: true };
  });
}

export async function hallenlinkWiderrufenAction(id: unknown): Promise<ActionErgebnis> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  if (!idSchema.safeParse(id).success) return { ok: false, fehler: "Diesen Link gibt es nicht mehr. Lad die Seite neu." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    if (!widerrufeHallenlink(getDb(), id as string)) return { ok: false, fehler: "Diesen Link gibt es nicht mehr." };
    neuLaden();
    return { ok: true };
  });
}

const meldelinkBezeichnung = z.string().trim().min(1, "Bitte eine Bezeichnung angeben, etwa „Aushang Halle“.").max(60, "Die Bezeichnung darf höchstens 60 Zeichen lang sein.");

/** Legt einen Meldelink an (IDA-490). Den Schlüssel gibt es nur in dieser Antwort; Link und QR-Code baut der Browser. */
export async function meldelinkAnlegenAction(bezeichnung: unknown): Promise<ActionErgebnis<{ schluessel: string }>> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  const b = meldelinkBezeichnung.safeParse(bezeichnung);
  if (!b.success) return { ok: false, fehler: b.error.issues[0].message, feldFehler: { bezeichnung: b.error.issues[0].message } };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    const { schluessel } = legeMeldelinkAn(getDb(), b.data, anzeigeName(viewer));
    neuLaden();
    return { ok: true, wert: { schluessel } };
  });
}

export async function meldelinkWiderrufenAction(id: unknown): Promise<ActionErgebnis> {
  const viewer = await requireFahrzeugeVerwaltenAktion();
  if (!idSchema.safeParse(id).success) return { ok: false, fehler: "Diesen Link gibt es nicht mehr. Lad die Seite neu." };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    if (!widerrufeMeldelink(getDb(), id as string)) return { ok: false, fehler: "Diesen Link gibt es nicht mehr." };
    neuLaden();
    return { ok: true };
  });
}
