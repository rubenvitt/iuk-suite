import type { AuditActor, AuditModule } from "./types";

export type AuditEntscheid = "einzeln" | "gedrosselt" | "still";

/**
 * Obergrenze für Audit-Zeilen wiederholter Ablehnungen. Zentral hinter `auditDenied`
 * (`ablehnungEntscheiden` unten); lagemonitor, helfer und veranstaltungen setzen für ihre
 * wiederkehrenden Abholer davor noch eine engere eigene.
 *
 * Je Fenster höchstens `max` einzelne Zeilen, danach EINE Markierung (`gedrosselt`,
 * geschrieben als `access_throttled`) und bis zum nächsten Fenster nichts mehr. Die Markierung
 * ist die Spur eines Scans — ganz verwerfen hieße, genau den Angriff unsichtbar zu machen.
 *
 * `buendelMs` (optional): eine Ablehnung so kurz nach der letzten EINZELN geschriebenen ist
 * derselbe Seitenaufruf (Layout- und Seitenriegel, parallele Abrufe eines Tabs) und bleibt
 * still, ohne das Budget zu belasten.
 *
 * Festes Fenster: für die Markierung zählt, ob sie in DIESEM Fenster schon geschrieben ist.
 * Prozessspeicher — nach einem Neustart beginnt ein frisches Fenster.
 */
export class AblehnungsDrossel {
  private fensterStart = -Infinity;
  private geschrieben = 0;
  private markiert = false;
  private letzteZeile = -Infinity;
  constructor(private readonly opts: { max: number; windowMs: number; buendelMs?: number; now?: () => number }) {}
  /** Was soll für DIESE Ablehnung ins Audit? Bucht zugleich. */
  entscheiden(): AuditEntscheid {
    const t = (this.opts.now ?? Date.now)();
    if (t - this.fensterStart >= this.opts.windowMs) { this.fensterStart = t; this.geschrieben = 0; this.markiert = false; }
    if (this.opts.buendelMs && t - this.letzteZeile < this.opts.buendelMs) return "still";
    if (this.geschrieben < this.opts.max) { this.geschrieben++; this.letzteZeile = t; return "einzeln"; }
    if (!this.markiert) { this.markiert = true; return "gedrosselt"; }
    return "still";
  }
}

/** Je Modul und Stunde höchstens so viele einzelne Ablehnungen ohne Person, dann eine Markierung. */
export const AUDIT_ABLEHNUNGEN_ANONYM_PRO_STUNDE = 30;
/** Dasselbe je bestätigter Kennung (Person oder Zugangscode) und Modul. */
export const AUDIT_ABLEHNUNGEN_JE_KENNUNG_PRO_STUNDE = 30;
/** Obergrenze für gemerkte Fenster; darüber fällt das älteste heraus. */
const MAX_FENSTER = 5_000;

/** Auf `globalThis`, nicht als Modulkonstante: Next bündelt `proxy.ts` und die Routen getrennt, jedes Bündel hätte sonst eigene Zähler. */
const root = globalThis as typeof globalThis & { __suiteAuditAblehnungen?: Map<string, AblehnungsDrossel> };

/**
 * Die zentrale Grenze hinter `auditDenied` (IDA-506): ohne sie füllt, wer nur den Host erreicht, `audit.db` und
 * damit das Volume aller Moduldatenbanken. Anonyme Ablehnungen teilen sich ein Fenster je Modul, bewusst nicht je
 * Adresse, denn Adressen sind beliebig viele zu haben.
 */
export function ablehnungEntscheiden(module: AuditModule, actor: AuditActor): AuditEntscheid {
  const fenster = (root.__suiteAuditAblehnungen ??= new Map());
  const id = "id" in actor ? actor.id : undefined;
  const key = JSON.stringify([module, actor.kind, id]);
  let drossel = fenster.get(key);
  if (!drossel) {
    if (fenster.size >= MAX_FENSTER) fenster.delete(fenster.keys().next().value!);
    drossel = new AblehnungsDrossel({ max: id === undefined ? AUDIT_ABLEHNUNGEN_ANONYM_PRO_STUNDE : AUDIT_ABLEHNUNGEN_JE_KENNUNG_PRO_STUNDE, windowMs: 60 * 60_000 });
    fenster.set(key, drossel);
  }
  return drossel.entscheiden();
}

/** Nur für Tests: alle Fenster vergessen. */
export function ablehnungenZuruecksetzen(): void {
  root.__suiteAuditAblehnungen?.clear();
}
