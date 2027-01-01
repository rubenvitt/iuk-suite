/**
 * IDA-538 — die Karten der Übersichten „Fahrzeuge", „Taschen" und „Vorlagen": Grundriss, Name und
 * was zu tun ist. Kein "use client" (Falle 6).
 */
import { eq } from "drizzle-orm";
import { fahrzeugTemplates, lagerorte } from "../../_db/schema";
import type { Umriss } from "../domain/grundriss";
import { amFahrzeug } from "../domain/taschen";
import { einheitenartLabel, type Einheitenart } from "../konstanten";
import { verwaltungDetailPfad } from "../verwaltungPfad";
import { fmtTs } from "../zeit";
import type { Leser } from "./bestand";
import { abweichungen, fachBlatt, geteilt, type Abweichung, type BlattFach } from "./fachblatt";
import { fahrzeugUebersicht } from "./fahrzeuge";

export type Karte = {
  id: string; name: string; href: string; aktiv: boolean;
  umriss: Umriss;
  faecher: Pick<BlattFach, "name" | "kasten" | "hinweis">[];
  zeilen: { text: string; rot: boolean }[];
  /** Worin die Suche außer dem Namen sucht. */
  suche: string;
  /** Je höher, desto weiter oben. */
  rang: number;
};

const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
const faecherVon = (b: NonNullable<ReturnType<typeof fachBlatt>>): Karte["faecher"] =>
  b.faecher.filter(amFahrzeug).map(({ name, kasten, hinweis, ganz }) => ({ name, kasten, hinweis: ganz?.hinweis ?? hinweis }));
const nachRang = (a: Karte, b: Karte) => b.rang - a.rang || a.name.localeCompare(b.name, "de", { numeric: true });

/** Einheiten ohne Art stehen bei den Fahrzeugen, damit sie niemand übersieht. */
export function einheitKarten(db: Leser, art: Einheitenart, jetzt: Date = new Date()): Karte[] {
  const g = geteilt(db, jetzt);
  return fahrzeugUebersicht(db, jetzt).filter((z) => (z.einheitenart ?? "fahrzeug") === art).flatMap((z) => {
    const b = fachBlatt(db, { art: "einheit", id: z.id }, jetzt, [], g);
    if (!b) return [];
    const geraete = b.dinge.filter((d) => d.hinweis?.rot).length;
    const ohneFach = b.dinge.filter((d) => d.fach === null).length + b.plomben.filter((p) => p.aktiv && p.fach === null).length;
    const rot = [
      z.artikelUnterSoll ? `${z.artikelUnterSoll} unter Soll` : "",
      z.verfallAbgelaufen ? `${z.verfallAbgelaufen} abgelaufen` : "",
      geraete ? mal(geraete, "Gerät fällig", "Geräte fällig") : "",
    ].filter(Boolean);
    const offen = z.verfallSollArtikel - z.verfallErfasst;
    const zeilen: Karte["zeilen"] = [
      ...(rot.length ? [{ text: rot.join(", "), rot: true }] : [{ text: z.positionen === 0 ? "Noch ohne Material" : "Vollständig", rot: false }]),
      ...(z.verfallWarnend ? [{ text: `${z.verfallWarnend} ${z.verfallWarnend === 1 ? "läuft" : "laufen"} bald ab`, rot: false }] : []),
      // Nur unter „Vollständig": ohne diese Zeile läse es sich als Entwarnung, obwohl niemand nach dem Verfall gesehen hat (DRK-298).
      ...(offen > 0 && rot.length === 0 && z.positionen > 0 ? [{ text: `Verfall fehlt bei ${offen} von ${z.verfallSollArtikel}`, rot: false }] : []),
      ...(ohneFach ? [{ text: `${ohneFach} ohne Fach`, rot: false }] : []),
      ...(z.einheitenart === null ? [{ text: "Fahrzeug oder Tasche?", rot: false }] : []),
      { text: z.letzterCheck ? `geprüft ${fmtTs(z.letzterCheck)}` : "noch nie geprüft", rot: false },
    ];
    return [{
      id: z.id, name: z.name, href: verwaltungDetailPfad("fahrzeuge", z.id), aktiv: z.aktiv,
      umriss: b.umriss, faecher: faecherVon(b), zeilen,
      suche: [z.kennung, einheitenartLabel(z.einheitenart), z.templateName, ...zeilen.map((t) => t.text)].filter(Boolean).join(" "),
      rang: z.verfallAbgelaufen * 1_000_000 + (z.artikelUnterSoll + geraete) * 1_000 + z.verfallWarnend,
    }];
  }).sort(nachRang);
}

export function vorlagenKarten(db: Leser, jetzt: Date = new Date()): Karte[] {
  const einheiten = db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all()
    .filter((e) => e.aktiv).sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
  return db.select().from(fahrzeugTemplates).all().flatMap((v) => {
    const b = fachBlatt(db, { art: "vorlage", id: v.id }, jetzt);
    if (!b) return [];
    const dran = einheiten.filter((e) => e.templateId === v.id);
    const anders = dran.filter((e) => abweichungen(db, e.id).length > 0).length;
    const zeilen: Karte["zeilen"] = [
      { text: dran.length ? dran.map((e) => e.name).join(", ") : "Noch kein Fahrzeug", rot: false },
      ...(anders ? [{ text: mal(anders, "weicht ab", "weichen ab"), rot: false }] : []),
    ];
    return [{
      id: v.id, name: v.name, href: verwaltungDetailPfad("vorlagen", v.id), aktiv: v.aktiv,
      umriss: b.umriss, faecher: faecherVon(b), zeilen, suche: zeilen.map((z) => z.text).join(" "), rang: 0,
    }];
  }).sort(nachRang);
}

/** Die Einheiten einer Vorlage mit ihren Abweichungen und die übrigen, die man dazunehmen kann. */
export type Verbunden = {
  einheiten: { id: string; name: string; href: string; aktiv: boolean; anders: Abweichung[] }[];
  weitere: { id: string; name: string; bisher: string | null }[];
};

export function verbundenMit(db: Leser, templateId: string): Verbunden {
  const namen = new Map(db.select().from(fahrzeugTemplates).all().map((v) => [v.id, v.name]));
  const alle = db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all()
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name, "de", { numeric: true }));
  return {
    einheiten: alle.filter((e) => e.templateId === templateId)
      .map((e) => ({ id: e.id, name: e.name, href: verwaltungDetailPfad("fahrzeuge", e.id), aktiv: e.aktiv, anders: abweichungen(db, e.id) })),
    weitere: alle.filter((e) => e.aktiv && e.templateId !== templateId)
      .map((e) => ({ id: e.id, name: e.name, bisher: e.templateId ? namen.get(e.templateId) ?? null : null })),
  };
}
