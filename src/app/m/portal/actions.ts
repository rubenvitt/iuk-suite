"use server";
import { withAuditContext, auditActor, auditDenied } from "@/core/audit/server";
import { revalidatePath } from "next/cache";
import { requireModuleAdmin } from "@/core/auth/guards";
import { pruefFehler, type FeldFehler } from "@/core/formular/fehler";
import { deleteService, DienstEingabeFehler, dienstFelderAusFormular, legeDienstAn, updateService } from "@/app/m/portal/_lib/services";
import { OHNE_GRUPPE_FEHLER, sichtbarkeitAusFormular } from "@/app/m/portal/_lib/gruppen";
import { setzeAnsprechpartner, setzeWartungshinweis, setzeZeitzone } from "@/app/m/portal/_lib/einstellungen";
import { auth } from "@/core/auth";
import { launcherEintraege } from "@/core/shell/launcherEintraege";
import { istSchluessel, merkeAufruf, setzeAngeheftet } from "@/app/m/portal/_lib/vorlieben";
import { aboVon, beendeAbo, richteAboEin, setzeAuswahl, wechsleThema } from "@/app/m/portal/_lib/faelligkeiten/abos";
import { bereinigeAuswahl } from "@/app/m/portal/_lib/faelligkeiten/auswahl";
import { sendeZielFuer, versand } from "@/app/m/portal/_lib/faelligkeiten/konfiguration";
import { QUELLEN } from "@/app/m/portal/_lib/faelligkeiten/quellen";
import { sammle, sichtbareQuellen } from "@/app/m/portal/_lib/faelligkeiten/sammeln";
import { sichtSchluessel } from "@/core/faelligkeiten";
import { sendeAnNtfy } from "@/app/m/portal/_lib/faelligkeiten/senden";
import { faelligkeitenSeitenUrl, nachrichtFuerPerson } from "@/app/m/portal/_lib/faelligkeiten/takt";

const assertAdmin = () => requireModuleAdmin("portal");

/** Antwort der beiden Dienst-Formulare: eine abgelehnte Eingabe kommt als Text zurück, nicht als Wurf —
 *  ein geworfener Fehler erreichte im gebauten Stand nur als „An error occurred" das Formular. */
export type DienstErgebnis = { ok: true } | { ok: false; fehler: string; feldFehler?: FeldFehler };

/** Liest das Formular; jede Ablehnung hier liegt VOR dem Schreiben. */
function dienstAusFormular(formData: FormData) {
  try {
    return { ok: true as const, felder: { ...dienstFelderAusFormular(formData), ...sichtbarkeitAusFormular(formData) } };
  } catch (fehler) {
    if (fehler instanceof DienstEingabeFehler) return pruefFehler({ [fehler.feld]: fehler.message });
    if (fehler instanceof Error && fehler.message === OHNE_GRUPPE_FEHLER) return pruefFehler({ requiredGroups: fehler.message });
    throw fehler;
  }
}

/** Die Kennung vergibt `legeDienstAn` aus dem Namen (IDA-391) — ein Feld dafür gibt es nicht mehr. */
export async function createServiceAction(formData: FormData): Promise<DienstErgebnis> {
  const auditViewer = await assertAdmin();
  const eingabe = dienstAusFormular(formData);
  if (!eingabe.ok) return eingabe;
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await legeDienstAn(eingabe.felder);
    revalidatePath("/m/portal");
    return { ok: true as const };
  });
}

/** Alles, was die Kachel zeigt (IDA-391); die Kennung bleibt, wie sie beim Anlegen vergeben wurde. */
export async function bearbeiteServiceAction(formData: FormData): Promise<DienstErgebnis> {
  const auditViewer = await assertAdmin();
  const eingabe = dienstAusFormular(formData);
  if (!eingabe.ok) return eingabe;
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    const dienst = await updateService(String(formData.get("id") ?? ""), eingabe.felder);
    if (!dienst) return { ok: false as const, fehler: "Diesen Dienst gibt es nicht mehr. Lade die Seite neu." };
    revalidatePath("/m/portal");
    return { ok: true as const };
  });
}

export async function deleteServiceAction(formData: FormData) {
  const auditViewer = await assertAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await deleteService(String(formData.get("id")));
    revalidatePath("/m/portal");
  });
}

/**
 * Ändert nur, wer die Kachel sieht (IDA-227) — kein allgemeines Bearbeiten.
 * Die Prüfung „nicht öffentlich braucht eine Gruppe" steht in
 * `sichtbarkeitAusFormular`, also VOR dem Schreiben.
 */
export async function setzeSichtbarkeitAction(formData: FormData) {
  const auditViewer = await assertAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await updateService(String(formData.get("id")), sichtbarkeitAusFormular(formData));
    revalidatePath("/m/portal");
  });
}

export async function setzeAnsprechpartnerAction(formData: FormData) {
  const auditViewer = await assertAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await setzeAnsprechpartner(String(formData.get("ansprechpartner") ?? "").trim());
    revalidatePath("/m/portal");
  });
}

/**
 * Die Anzeigezone der Suite (DRK-469). `revalidatePath("/", "layout")` statt nur
 * `/m/portal`: die Zone steht im Root-Layout (`<html data-zeitzone>`), und jede
 * Seite der Suite zeigt Zeiten.
 */
export async function setzeZeitzoneAction(formData: FormData) {
  const auditViewer = await assertAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await setzeZeitzone(String(formData.get("zeitzone") ?? "").trim());
    revalidatePath("/", "layout");
  });
}

/**
 * Der Wartungshinweis in allen Modulen (`core/wartungshinweis`). Wie die Zone im Root-Layout, daher
 * `revalidatePath("/", "layout")`.
 */
export async function setzeWartungshinweisAction(formData: FormData) {
  const auditViewer = await assertAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async () => {
    await setzeWartungshinweis({ an: formData.get("an") === "1", text: String(formData.get("text") ?? "") });
    revalidatePath("/", "layout");
  });
}

export type ProbeErgebnis = { ok: boolean; text: string };

const FAELLIG_PFAD = "/m/portal/faelligkeiten";

/**
 * Wer darf sein Abo für „Was steht an" pflegen (IDA-297)? Angemeldet, mindestens ein Modul, das die Seite
 * zeigt, und ein eingerichteter Versand — dieselbe Frage wie die Seite. Die Person ist IMMER die aus der
 * Sitzung, nie eine aus dem Formular (IDOR).
 */
async function faelligkeitenPerson() {
  const session = await auth();
  const personId = session?.user?.id;
  const gruppen = sichtSchluessel(session?.user);
  const v = versand();
  if (!personId || !v || sichtbareQuellen(gruppen).length === 0) {
    auditDenied("portal", auditActor(session?.user));
    throw new Error("Nicht erlaubt.");
  }
  return { actor: auditActor(session?.user), personId, gruppen, versand: v };
}

export async function richteFaelligkeitenAboEinAction(): Promise<void> {
  const p = await faelligkeitenPerson();
  return withAuditContext({ actor: p.actor }, async () => {
    richteAboEin(p.personId, p.versand.praefix, p.gruppen);
    revalidatePath(FAELLIG_PFAD);
  });
}

/** Push an/aus und die abgewählten Arten. Unbekannte Schlüssel fallen still heraus (`bereinigeAuswahl`). */
export async function speichereFaelligkeitenAuswahlAction(eingabe: { push: boolean; abgewaehlt: string[] }): Promise<void> {
  const p = await faelligkeitenPerson();
  return withAuditContext({ actor: p.actor }, async () => {
    setzeAuswahl(p.personId, { push: eingabe?.push === true, abgewaehlt: bereinigeAuswahl(eingabe?.abgewaehlt, QUELLEN) });
    revalidatePath(FAELLIG_PFAD);
  });
}

export async function wechsleFaelligkeitenThemaAction(): Promise<void> {
  const p = await faelligkeitenPerson();
  return withAuditContext({ actor: p.actor }, async () => {
    wechsleThema(p.personId, p.versand.praefix);
    revalidatePath(FAELLIG_PFAD);
  });
}

/** Beenden geht IMMER, auch ohne Modulrechte und ohne Versand (IDA-516): es betrifft nur das eigene Abo. */
export async function beendeFaelligkeitenAboAction(): Promise<void> {
  const session = await auth();
  const personId = session?.user?.id;
  if (!personId) {
    auditDenied("portal", auditActor(session?.user));
    throw new Error("Nicht erlaubt.");
  }
  return withAuditContext({ actor: auditActor(session?.user) }, async () => {
    beendeAbo(personId);
    revalidatePath(FAELLIG_PFAD);
  });
}

/**
 * Eine Probe an das EIGENE Thema — nach dem Abonnieren nicht bis Montag warten. Vermerkt KEINE Woche:
 * der Montagslauf kommt trotzdem. Inhalt wie montags (eigene Module, eigene Auswahl); ist nichts
 * fällig, kommt ein kurzer Satz, damit man sieht, dass der Weg trägt.
 */
export async function sendeFaelligkeitenProbeAction(): Promise<ProbeErgebnis> {
  const p = await faelligkeitenPerson();
  return withAuditContext({ actor: p.actor }, async () => {
    try {
      const abo = aboVon(p.personId);
      if (!abo) return { ok: false, text: "Richte die Mitteilungen zuerst ein." };
      const seite = faelligkeitenSeitenUrl();
      const alle = sammle(sichtbareQuellen(p.gruppen), new Date());
      const nachricht = nachrichtFuerPerson(abo, p.gruppen, alle, QUELLEN, seite) ?? {
        title: "Was steht an", message: "Gerade steht nichts an, das du ausgewählt hast. Diese Probe zeigt, dass die Mitteilung ankommt.",
        priority: 3 as const, tags: ["date"], ...(seite ? { click: seite } : {}),
      };
      await sendeAnNtfy(sendeZielFuer(p.versand, abo.thema), nachricht);
      return { ok: true, text: "Gesendet. Die Mitteilung sollte gleich auf deinem Telefon sein." };
    } catch (fehler) {
      console.error("Was steht an: Probe gescheitert —", fehler);
      return { ok: false, text: "Senden hat nicht geklappt. Versuch es später noch einmal." };
    }
  });
}

/**
 * ANHEFTEN IM LAUNCHER (IDA-338). Die Person kommt aus der Sitzung, nie aus dem Aufruf; angeheftet
 * wird nur, was sie gerade sehen darf — ein ausgedachter Schlüssel landet so nicht in ihrer Zeile.
 * Lösen geht immer, auch für einen Eintrag, dessen Recht inzwischen weg ist.
 *
 * Kein Audit-Kontext: eine Bedienvorliebe der Person, kein fachlicher Datensatz
 * (`coverage-manifest.json`).
 */
export async function setzeAngeheftetAction(key: unknown, an: unknown): Promise<string[] | null> {
  const session = await auth();
  const personId = session?.user?.id;
  if (!personId || !istSchluessel(key) || typeof an !== "boolean") return null;
  if (an) {
    const sichtbar = await launcherEintraege(session?.user?.groups ?? null);
    if (!sichtbar.some((e) => e.key === key)) return null;
  }
  const angeheftet = setzeAngeheftet(personId, key, an).angeheftet;
  // Der Umschalter in der Kopfzeile derselben Seite liest die Auswahl auf dem Server.
  revalidatePath("/m/portal");
  return angeheftet;
}

/**
 * Merkt den Aufruf eines externen Dienstes für „Zuletzt“. Suite-Module merkt die Kopfzeile selbst
 * (`launcherAuswahl` in `core/shell/launcherEintraege.ts`); ein Dienst verlässt die Suite, deshalb
 * meldet ihn die Startseite beim Klick.
 */
export async function merkeDienstAufrufAction(key: unknown): Promise<void> {
  const session = await auth();
  const personId = session?.user?.id;
  // Ein Dienst ist ein `dienst:`-Eintrag, egal ob er im neuen Tab öffnet (`extern` folgt `openInNewTab`).
  if (!personId || !istSchluessel(key) || !key.startsWith("dienst:")) return;
  const sichtbar = await launcherEintraege(session?.user?.groups ?? null);
  if (!sichtbar.some((e) => e.key === key)) return;
  merkeAufruf(personId, key);
}
