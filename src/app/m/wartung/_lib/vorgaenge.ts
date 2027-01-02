/**
 * DIE SCHREIBVORGÄNGE DER GERÄTEWARTUNG MIT IHREN RECHTEPRÜFUNGEN — einmal, für zwei Eingänge: die Server Actions
 * der App (`_actions/`) und den MCP-Server der Suite (`_mcp/werkzeuge.ts`). Wer hier eine Prüfung ändert, ändert
 * sie für beide; so kann der MCP-Server nie mehr als die App.
 *
 * Jeder Vorgang bekommt die schon geprüfte Person samt Rechten (`requireAktion` bzw. `aktionFuer`) und prüft die
 * Gruppe des Geräts aus der Datenbank, nie aus der Eingabe (IDOR). Eine erwartbare Ablehnung wirft `Abgelehnt`;
 * `ausfuehren` macht daraus den Satz am Bildschirm und schreibt im Audit-Kontext der Person.
 *
 * Ohne `"use server"`: die Werte hier liest auch ein Route Handler (Falle 6).
 */
import { rm } from "node:fs/promises";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { auditActor, withAuditContext } from "@/core/audit/server";
import { pruefeUpload } from "@/core/av/upload";
import type { DirectoryResult } from "@/core/directory";
import { pruefSatz } from "@/core/formular/fehler";
import { bereitgestellteFahrzeuge } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { getDb } from "../_db/client";
import { geraet } from "../_db/schema";
import { ladeMangel } from "./daten";
import {
  anlassEingabe, entnahmeEingabe, erledigtEingabe, feldFehlerAus, geraetEingabe, geraetNeuEingabe, geraetPlanEingabe, gruppeEingabe, idSchema, inhaltEingabe, lagerbuchUebernahme, mangelEingabe,
  planEingabe, pruefartEingabe, pruefungEingabe, rueckgabeEingabe, stundenEingabe, unterlageTitel, verwalterEingabe,
} from "./eingabe";
import { entnehmen, zuruecklegen } from "./ausleihe";
import { verwalterEntfernen, verwalterHinzufuegen } from "./personen";
import { heute } from "./heute";
import {
  Abgelehnt, anlassVermerken, erledigtEintragen, geraetAendern, geraetAktiv, geraetAnlegen, geraetLoeschen, geraetPlanSpeichern, gruppeLoeschen,
  gruppeSpeichern, inhaltSpeichern, mangelBeheben, mangelMelden, neueId, planLoeschen, planSpeichern, pruefartLoeschen, pruefartSpeichern,
  pruefungAbschliessen, schonGesendet, stundenEintragen, unterlageAnlegen,
} from "./schreiben";
import { entferneUnterlage, entferneUnterlagen, legeUnterlageAusDateiAb } from "./unterlagen";
import { eingangAusBytes, schliesseEingang } from "./eingang";
import { MB, UNTERLAGE_MAX_BYTES } from "./unterlagenGrenzen";
import { mitFahrzeugbezug } from "./fahrzeugbezug";
import { bereitgestellteGeraete, hiorgIdAusWartung } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { uebernehmen } from "./lagerbuch";
import { lagerbuchAbgleichen } from "./lagerbuchLauf";
import type { Ergebnis } from "./typen";
import { anzeigename, nutzerAus, verwaltetGruppe, type Rechte, type Viewer } from "./zugang";

export interface Akteur { viewer: Viewer; rechte: Rechte }

export const UNGUELTIG = "Die Angaben sind unvollständig. Bitte die Seite neu laden.";
const NICHT_DEINE = "Dieses Gerät gehört zu einer Gruppe, die du nicht verwaltest.";

/** Schreibt im Audit-Kontext der Person; `Abgelehnt` wird zum Ergebnis, alles andere fliegt weiter. */
export async function ausfuehren(z: Akteur, arbeit: (z: Akteur) => Ergebnis | void | Promise<Ergebnis | void>): Promise<Ergebnis> {
  return withAuditContext({ actor: auditActor(z.viewer) }, async (): Promise<Ergebnis> => {
    let r: Ergebnis | void;
    try {
      r = await arbeit(z);
    } catch (e) {
      if (e instanceof UngueltigeEingabe) return { ok: false, fehler: e.message, feldFehler: e.felder };
      if (e instanceof Abgelehnt) return { ok: false, fehler: e.message, feldFehler: e.feld ? { [e.feld]: e.message } : undefined };
      throw e;
    }
    if (r?.ok !== false) {
      // IDA-477: Fristen der Geräte aus dem Lagerbuch gehen sofort zurück (MTK); wirft nie.
      lagerbuchAbgleichen();
      revalidatePath("/m/wartung", "layout");
    }
    return r ?? { ok: true };
  });
}

/** Prüft die Eingabe; ungültig wird `Abgelehnt` mit den Meldungen je Feld (über `ausfuehren` zum Ergebnis). */
function geprueft<T>(schema: z.ZodType<T>, eingabe: unknown): T {
  const r = schema.safeParse(eingabe);
  if (r.success) return r.data;
  throw new UngueltigeEingabe(feldFehlerAus(r.error));
}

/** Wie `Abgelehnt`, aber mit allen Feldmeldungen — `ausfuehren` reicht sie unverändert durch. */
class UngueltigeEingabe extends Abgelehnt {
  constructor(readonly felder: Record<string, string>) { super(pruefSatz(felder)); }
}

function pruefeId(id: unknown): asserts id is string {
  if (!idSchema.safeParse(id).success) throw new Abgelehnt(UNGUELTIG);
}

function gruppeDesGeraets(id: string): string | null {
  return getDb().select({ g: geraet.gruppeId }).from(geraet).where(eq(geraet.id, id)).get()?.g ?? null;
}

function eigenesGeraet(rechte: Rechte, id: string): void {
  const g = gruppeDesGeraets(id);
  if (!g) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
  if (!verwaltetGruppe(rechte, g)) throw new Abgelehnt(NICHT_DEINE);
}

function kontext(viewer: Viewer) {
  return { jetzt: Date.now(), heute: heute(), wer: anzeigename(viewer), nutzer: nutzerAus(viewer) ?? "" };
}

// ---------------------------------------------------------------- Stufe „zugang“

/** Ablesen darf jeder mit Modulzugang; nach unten korrigieren (IDA-381) nur, wer die Gruppe des Geräts verwaltet. */
export const stundenEintragenVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ viewer, rechte }) => {
  const e = stundenEingabe.safeParse(eingabe);
  if (!idSchema.safeParse(geraetId).success || !e.success) {
    return { ok: false, fehler: "Bitte ganze Betriebsstunden eingeben.", feldFehler: { stunden: "Bitte ganze Betriebsstunden eingeben." } };
  }
  if (e.data.korrektur) eigenesGeraet(rechte, geraetId as string);
  stundenEintragen(getDb(), geraetId as string, e.data.stunden, kontext(viewer), e.data.sendung, e.data.korrektur);
});

/** Etwas aus einer Kiste mitnehmen (IDA-372) — jeder mit Modulzugang. Wer, steht aus der Anmeldung da. */
export const entnehmenVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ viewer }) => {
  pruefeId(geraetId);
  entnehmen(getDb(), geraetId, geprueft(entnahmeEingabe, eingabe), kontext(viewer));
});

/** Zurücklegen — auch fremde Entnahmen, damit eine Kiste nicht an einer Person hängen bleibt. */
export const zuruecklegenVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ viewer }) => {
  pruefeId(geraetId);
  const { weiter } = zuruecklegen(getDb(), geraetId, geprueft(rueckgabeEingabe, eingabe), kontext(viewer));
  return { ok: true, ...(weiter ? { weiter } : {}) };
});

/** „Wird eingesetzt“ bzw. „Zurück“ (IDA-369): macht die Schritte mit diesem Anlass fällig. */
export const anlassVermerkenVorgang = (z: Akteur, geraetId: unknown, anlass: unknown) => ausfuehren(z, ({ viewer }) => {
  pruefeId(geraetId);
  const a = anlassEingabe.safeParse(anlass);
  if (!a.success) throw new Abgelehnt(UNGUELTIG);
  anlassVermerken(getDb(), geraetId, a.data, kontext(viewer));
});

/**
 * Die Prüfung am Gerät ohne Fotos — für den MCP-Server; das Telefon geht über `g/[id]/pruefung/senden`, weil Fotos
 * mitkommen. Dieselben Prüfungen: Stufe „zugang“, Sendungs-ID gegen doppeltes Ankommen, die Schritte und das
 * Ergebnis prüft `pruefungAbschliessen`.
 */
export const pruefungOhneFotosVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ viewer }) => {
  pruefeId(geraetId);
  const p = geprueft(pruefungEingabe, eingabe);
  const db = getDb();
  const schon = schonGesendet(db, "pruefung", p.sendung, geraetId);
  if (schon === "fremd") throw new Abgelehnt(UNGUELTIG);
  if (schon) return { ok: true, id: p.sendung };
  pruefungAbschliessen(db, geraetId, p, new Map(), kontext(viewer));
  return { ok: true, id: p.sendung };
});

/**
 * Einen Mangel melden, angemeldet und ohne Foto — für den MCP-Server; das Telefon geht über
 * `g/[id]/mangel/senden` (Foto, Meldung ohne Anmeldung hinter der Bremse). Wer meldet, steht aus der Anmeldung da.
 */
export const mangelMeldenVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown, sendung?: unknown) =>
  ausfuehren(z, ({ viewer }) => {
    pruefeId(geraetId);
    const m = geprueft(mangelEingabe, eingabe);
    const id = sendung === undefined ? neueId() : sendung;
    pruefeId(id);
    const schon = schonGesendet(getDb(), "mangel", id, geraetId);
    if (schon === "fremd") throw new Abgelehnt(UNGUELTIG);
    if (schon) return { ok: true, id };
    mangelMelden(getDb(), geraetId, { id, text: m.text, foto: false, einsatzbereit: m.einsatzbereit }, kontext(viewer));
    return { ok: true, id };
  });

// ---------------------------------------------------------------- Stufe „verwalter“: Geräte

export const geraetAnlegenVorgang = (z: Akteur, eingabe: unknown) => ausfuehren(z, ({ rechte }) => {
  const e = geprueft(geraetNeuEingabe, eingabe);
  if (!verwaltetGruppe(rechte, e.gruppeId)) throw new Abgelehnt("Diese Gruppe verwaltest du nicht.", "gruppeId");
  return { ok: true, id: geraetAnlegen(getDb(), mitFahrzeugbezug(e, bereitgestellteFahrzeuge().fahrzeuge), { jetzt: Date.now(), heute: heute() }) };
});

export const geraetAendernVorgang = (z: Akteur, id: unknown, eingabe: unknown) => ausfuehren(z, ({ rechte }) => {
  pruefeId(id);
  const e = geprueft(geraetEingabe, eingabe);
  const alt = getDb().select({ gruppeId: geraet.gruppeId, fahrzeugId: geraet.fahrzeugId }).from(geraet).where(eq(geraet.id, id)).get();
  if (!alt) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
  if (!verwaltetGruppe(rechte, alt.gruppeId)) throw new Abgelehnt(NICHT_DEINE);
  if (!verwaltetGruppe(rechte, e.gruppeId)) throw new Abgelehnt("Diese Gruppe verwaltest du nicht.", "gruppeId");
  geraetAendern(getDb(), id, mitFahrzeugbezug(e, bereitgestellteFahrzeuge().fahrzeuge, alt.fahrzeugId), { jetzt: Date.now(), heute: heute() });
});

/** Ausmustern (aktiv = false) und zurückholen. */
export const geraetAktivVorgang = (z: Akteur, id: unknown, aktiv: unknown) => ausfuehren(z, ({ rechte }) => {
  pruefeId(id);
  if (typeof aktiv !== "boolean") throw new Abgelehnt(UNGUELTIG);
  eigenesGeraet(rechte, id);
  geraetAktiv(getDb(), id, aktiv, { jetzt: Date.now(), heute: heute() });
});

/**
 * Eine ausgemusterte Akte ohne Verlauf endgültig löschen. Erst die Datenbank, dann die Dateien: bricht es dazwischen,
 * bleibt höchstens eine Datei ohne Verweis liegen. Die Pfade entstehen aus den IDs der Datenbank.
 */
export const geraetLoeschenVorgang = (z: Akteur, id: unknown) => ausfuehren(z, async ({ rechte }) => {
  pruefeId(id);
  eigenesGeraet(rechte, id);
  const { unterlagen } = geraetLoeschen(getDb(), id);
  await entferneUnterlagen(unterlagen);
});

/**
 * Geräte aus dem Lagerbuch bestätigen (IDA-477, IDA-559) — in eine Gruppe, die man verwaltet. Die HiOrg-ID führt das
 * Lagerbuch: sie wird dort nachgetragen, und scheitert das, entsteht auch keine Akte. Der Abgleich holt sie herüber.
 */
export const lagerbuchUebernehmenVorgang = (z: Akteur, eingabe: unknown) => ausfuehren(z, ({ rechte }) => {
  const e = geprueft(lagerbuchUebernahme, eingabe);
  if (!verwaltetGruppe(rechte, e.gruppeId)) throw new Abgelehnt("Diese Gruppe verwaltest du nicht.", "gruppeId");
  const { ids, hiorgId, ...ziel } = e;
  const akten = getDb().transaction(() => {
    const neu = uebernehmen(getDb(), ids, ziel, bereitgestellteGeraete(), bereitgestellteFahrzeuge().fahrzeuge, Date.now());
    if (hiorgId) hiorgIdAusWartung(ids[0], hiorgId);
    return neu;
  });
  return { ok: true, ...(akten.length === 1 ? { id: akten[0] } : {}) };
});

export const erledigtEintragenVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ viewer, rechte }) => {
  pruefeId(geraetId);
  const e = geprueft(erledigtEingabe, eingabe);
  eigenesGeraet(rechte, geraetId);
  erledigtEintragen(getDb(), geraetId, e, kontext(viewer));
});

/** Wo ein Gerät von seinem Wartungsplan abweicht (IDA-520): Schritte und Prüfungen abwählen, eigene dazu, eigenes Intervall. */
export const geraetPlanSpeichernVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown) => ausfuehren(z, ({ rechte }) => {
  pruefeId(geraetId);
  const e = geprueft(geraetPlanEingabe, eingabe);
  eigenesGeraet(rechte, geraetId);
  geraetPlanSpeichern(getDb(), geraetId, e, heute());
});

/** Die Inhaltsliste einer Materialkiste (IDA-335) — Verwalter ihrer Gruppe, auch am Telefon in der Halle. */
export const inhaltSpeichernVorgang = (z: Akteur, geraetId: unknown, eingabe: unknown, stand: unknown) => ausfuehren(z, ({ rechte }) => {
  pruefeId(geraetId);
  if (typeof stand !== "string") throw new Abgelehnt(UNGUELTIG);
  const e = geprueft(inhaltEingabe, eingabe);
  eigenesGeraet(rechte, geraetId);
  inhaltSpeichern(getDb(), geraetId, e, stand);
});

export const mangelBehebenVorgang = (z: Akteur, id: unknown) => ausfuehren(z, ({ viewer, rechte }) => {
  pruefeId(id);
  const m = ladeMangel(getDb(), id);
  if (!m) throw new Abgelehnt("Diesen Mangel gibt es nicht mehr.");
  if (!verwaltetGruppe(rechte, m.gruppeId)) throw new Abgelehnt(NICHT_DEINE);
  mangelBeheben(getDb(), id, kontext(viewer));
});

/**
 * Eine Unterlage (PDF oder Bild) an ein Gerät der eigenen Gruppe hängen — für die Route der App und das
 * MCP-Werkzeug. Die Datei liegt erst, dann der Eintrag; scheitert der Eintrag, verschwindet die Datei wieder.
 */
export const UNTERLAGE_ZU_GROSS = `Die Datei ist zu groß (höchstens ${UNTERLAGE_MAX_BYTES / MB} MB).`;
const KEIN_PDF_ODER_BILD = "Bitte ein PDF oder ein Bild wählen.";
/** So lange darf der Virenscan dauern: 200 MB brauchen, und Cloudflare wartet höchstens 100 s auf die Antwort. */
const UNTERLAGE_SCAN_MS = 90_000;
const UNVOLLSTAENDIG = "Die Datei kam nicht vollständig an. Bitte noch einmal senden.";

/**
 * Hängt eine Unterlage an. Die Datei kommt entweder ganz (`Uint8Array`, MCP-Werkzeug) oder als fertiger Eingang
 * aus der App (`{ eingang }`, in Stücken hochgeladen, `_lib/eingang.ts`); auf Viren geprüft und abgelegt wird
 * beides von der Platte.
 * Bei einem falschen Titel bleibt der Eingang liegen: die App schickt ihn mit dem korrigierten Titel noch einmal.
 */
export const unterlageHochladenVorgang = (z: Akteur, geraetId: unknown, titel: unknown, quelle: Uint8Array | { eingang: string }, scanMs = UNTERLAGE_SCAN_MS) =>
  ausfuehren(z, async ({ viewer, rechte }): Promise<Ergebnis> => {
    pruefeId(geraetId);
    eigenesGeraet(rechte, geraetId);
    const t = unterlageTitel.safeParse(typeof titel === "string" ? titel : "");
    if (!t.success) {
      const text = t.error.issues[0]?.message ?? "Bitte die Unterlage benennen.";
      return { ok: false, fehler: text, feldFehler: { titel: text } };
    }
    let pfad: string | null;
    if (quelle instanceof Uint8Array) {
      if (quelle.byteLength > UNTERLAGE_MAX_BYTES) return { ok: false, fehler: UNTERLAGE_ZU_GROSS, feldFehler: { datei: UNTERLAGE_ZU_GROSS } };
      if (quelle.byteLength === 0) return { ok: false, fehler: KEIN_PDF_ODER_BILD, feldFehler: { datei: KEIN_PDF_ODER_BILD } };
      pfad = await eingangAusBytes(quelle);
    } else {
      pfad = await schliesseEingang(quelle.eingang, { geraetId, sub: nutzerAus(viewer) ?? "" });
      if (!pfad) return { ok: false, fehler: UNVOLLSTAENDIG, feldFehler: { datei: UNVOLLSTAENDIG } };
    }
    const ablehnung = await pruefeUpload({ pfad }, "wartung", { timeoutMs: scanMs });
    if (ablehnung) {
      await rm(pfad, { force: true });
      return { ok: false, fehler: ablehnung.fehler, feldFehler: { datei: ablehnung.fehler } };
    }
    const id = neueId();
    const abgelegt = await legeUnterlageAusDateiAb(id, pfad);
    if (!abgelegt) return { ok: false, fehler: KEIN_PDF_ODER_BILD, feldFehler: { datei: KEIN_PDF_ODER_BILD } };
    try {
      unterlageAnlegen(getDb(), geraetId, { id, titel: t.data, typ: abgelegt.typ, bytes: abgelegt.bytes }, kontext(viewer));
    } catch (e) {
      await entferneUnterlage(id, abgelegt.typ);
      throw e;
    }
    return { ok: true, id };
  });

// ---------------------------------------------------------------- Stufe „verwalter“: Wartungspläne (gemeinsam, IDA-520)

/** `stand`: siehe `planSpeichern` — `null` legt neu an, `undefined` (nur MCP) prüft nicht auf fremde Änderungen. */
export const planSpeichernVorgang = (z: Akteur, id: unknown, eingabe: unknown, stand: unknown) => ausfuehren(z, () => {
  pruefeId(id);
  if (stand !== undefined && stand !== null && typeof stand !== "number") throw new Abgelehnt(UNGUELTIG);
  const e = geprueft(planEingabe, eingabe);
  return { ok: true, id, stand: planSpeichern(getDb(), id, e, stand, { jetzt: Date.now(), heute: heute() }) };
});

export const planLoeschenVorgang = (z: Akteur, id: unknown) => ausfuehren(z, () => {
  pruefeId(id);
  planLoeschen(getDb(), id);
});

// ---------------------------------------------------------------- Stufe „verwalter“: Prüfungen, die jemand anderes macht (nur MCP; in der App am Wartungsplan)

export const pruefartSpeichernVorgang = (z: Akteur, id: unknown, eingabe: unknown) => ausfuehren(z, () => {
  if (id !== null) pruefeId(id);
  const e = geprueft(pruefartEingabe, eingabe);
  return { ok: true, id: pruefartSpeichern(getDb(), id as string | null, e) };
});

export const pruefartLoeschenVorgang = (z: Akteur, id: unknown) => ausfuehren(z, () => {
  pruefeId(id);
  pruefartLoeschen(getDb(), id);
});

// ---------------------------------------------------------------- Stufe „admin“: Gruppen und ihre Verwalter (IDA-337)

export const gruppeSpeichernVorgang = (z: Akteur, id: unknown, eingabe: unknown) => ausfuehren(z, () => {
  if (id !== null) pruefeId(id);
  const e = geprueft(gruppeEingabe, eingabe);
  return { ok: true, id: gruppeSpeichern(getDb(), id as string | null, e, Date.now()) };
});

export const gruppeLoeschenVorgang = (z: Akteur, id: unknown) => ausfuehren(z, () => {
  pruefeId(id);
  gruppeLoeschen(getDb(), id);
});

/** `verzeichnis` holt der Aufrufer erst nach der Rechteprüfung: die Antwort ist ein Ausschnitt der Organisation. */
export const verwalterHinzufuegenVorgang = (z: Akteur, eingabe: unknown, verzeichnis: () => Promise<DirectoryResult>) =>
  ausfuehren(z, async () => {
    const e = verwalterEingabe.safeParse(eingabe);
    if (!e.success) throw new Abgelehnt(UNGUELTIG);
    verwalterHinzufuegen(getDb(), e.data.gruppeId, e.data.nutzer, Date.now(), await verzeichnis());
  });

export const verwalterEntfernenVorgang = (z: Akteur, eingabe: unknown) => ausfuehren(z, () => {
  const e = verwalterEingabe.safeParse(eingabe);
  if (!e.success) throw new Abgelehnt(UNGUELTIG);
  verwalterEntfernen(getDb(), e.data.gruppeId, e.data.nutzer);
});
