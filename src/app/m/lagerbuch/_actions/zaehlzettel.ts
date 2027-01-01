"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { artikel, newId, sollPositionen } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { KATEGORIE_MAX_LAENGE, kategorieNormalisieren } from "../_lib/kategorie";
import { sollMaxNorm } from "../_lib/domain/sollBereich";
import { naechsteSortierung } from "../_lib/reihenfolge";
import { findeFahrzeug } from "../_lib/schreibpfade/fahrzeug";
import { entferneSollPosition } from "../_lib/schreibpfade/sollPosition";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { pruefFehler } from "@/core/formular/fehler";

const ZAEHLUNG_PFAD = "/m/lagerbuch/verwaltung/zaehlung";
const FAHRZEUGE_PFAD = "/m/lagerbuch/verwaltung/fahrzeuge";
const ARTIKEL_PFAD = "/m/lagerbuch/verwaltung/artikel";
const VERFALL_PFAD = "/m/lagerbuch/verwaltung/verfall";

const Soll = z.number().int("Das Soll muss eine ganze Zahl sein.").min(1, "Das Soll muss mindestens 1 sein.").max(9999, "Das Soll darf höchstens 9999 sein.");
const FachLabel = z.string().trim().min(1, "Das Fach fehlt.").max(80, "Das Fach darf höchstens 80 Zeichen lang sein.");

const AenderungSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("soll"), sollPositionId: z.string().min(1), soll: Soll }),
  z.object({ art: z.literal("streichen"), sollPositionId: z.string().min(1) }),
  z.object({ art: z.literal("aufnehmen"), artikelId: z.string().min(1), fachLabel: FachLabel, soll: Soll }),
  z.object({
    art: z.literal("anlegen"),
    name: z.string().trim().min(1, "Der Name fehlt.").max(200, "Der Name darf höchstens 200 Zeichen lang sein."),
    einheit: z.string().trim().min(1, "Die Einheit fehlt.").max(40, "Die Einheit darf höchstens 40 Zeichen lang sein."),
    kategorie: z.union([z.string(), z.null()])
      .transform((w) => kategorieNormalisieren(w))
      .refine((w) => w == null || w.length <= KATEGORIE_MAX_LAENGE, `Die Kategorie darf höchstens ${KATEGORIE_MAX_LAENGE} Zeichen lang sein.`),
    fachLabel: FachLabel,
    soll: Soll,
  }),
]);

const SpeichernSchema = z.object({
  fahrzeugId: z.string().min(1),
  aenderungen: z.array(AenderungSchema).min(1).max(1000),
});

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

class Abgelehnt extends Error {}

/** Gleichnamig: ohne Groß-/Kleinschreibung und Rand, wie die Dublettenwarnung beim Anlegen. */
const schluessel = (text: string) => text.trim().toLocaleLowerCase("de");

/**
 * Ein Artikel kommt in ein Fach der Einheit. Liegt er dort schon (auch als Grabstein einer
 * Vorlage), wird nur das Soll gesetzt — so legt ein wiederholter Versuch keine zweite Zeile an.
 */
function nimmAuf(tx: Tx, fahrzeugId: string, artikelId: string, fachLabel: string, soll: number) {
  const anDerEinheit = tx.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, fahrzeugId)).all();
  const da = anDerEinheit.find((p) => p.artikelId === artikelId && schluessel(p.fachLabel) === schluessel(fachLabel));
  if (da) {
    tx.update(sollPositionen).set({
      soll, entfernt: false,
      ueberschrieben: da.templatePositionId ? true : da.ueberschrieben,
      sollMax: sollMaxNorm(soll, da.sollMax),
    }).where(eq(sollPositionen.id, da.id)).run();
    return;
  }
  tx.insert(sollPositionen).values({
    id: newId(),
    fahrzeugId,
    fachLabel,
    artikelId,
    soll,
    sort: naechsteSortierung(anDerEinheit.filter((p) => p.fachLabel === fachLabel).map((p) => p.sort)),
    immerZaehlen: false,
    sollMax: null,
  }).run();
}

/**
 * IDA-485 — DIE ENTSCHEIDUNGEN AUS EINEM ZÄHLZETTEL, IN EINEM SCHRITT. Entweder alle Änderungen
 * oder keine: eine Position einer anderen Einheit, ein unbekannter oder stillgelegter Artikel
 * lehnt das Ganze ab.
 *
 * Eine geänderte Vorlagen-Position gilt wie im Soll-Editor als überschrieben, damit der nächste
 * Vorlagen-Abgleich sie nicht zurücksetzt. Ein neuer Artikel bekommt im Lager kein Fach und
 * Mindestbestand 0; gibt es den Namen schon, wird der vorhandene Artikel genommen.
 */
export async function zaehlzettelSpeichern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ geaendert: number }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ geaendert: number }>> => {
    const geparst = SpeichernSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return pruefFehler(feldFehler);
    }
    const v = geparst.data;

    try {
      db.transaction((tx) => {
        const fz = findeFahrzeug(tx, v.fahrzeugId);
        if (!fz || !fz.aktiv) throw new Abgelehnt("Diese Einheit gibt es nicht mehr.");

        const position = (id: string) => {
          const p = tx.select().from(sollPositionen).where(eq(sollPositionen.id, id)).get();
          if (!p || p.fahrzeugId !== v.fahrzeugId || p.entfernt) {
            throw new Abgelehnt("Das Soll hat sich inzwischen geändert. Lade die Seite neu.");
          }
          return p;
        };

        for (const a of v.aenderungen) {
          switch (a.art) {
            case "soll": {
              const p = position(a.sollPositionId);
              tx.update(sollPositionen).set({
                soll: a.soll,
                ueberschrieben: p.templatePositionId ? true : p.ueberschrieben,
                sollMax: sollMaxNorm(a.soll, p.sollMax),
              }).where(eq(sollPositionen.id, p.id)).run();
              break;
            }
            case "streichen": {
              position(a.sollPositionId);
              entferneSollPosition(tx, a.sollPositionId);
              break;
            }
            case "aufnehmen": {
              const art = tx.select().from(artikel).where(eq(artikel.id, a.artikelId)).get();
              if (!art || !art.aktiv) throw new Abgelehnt("Einen der Artikel gibt es nicht mehr.");
              nimmAuf(tx, v.fahrzeugId, art.id, a.fachLabel, a.soll);
              break;
            }
            case "anlegen": {
              const gleich = tx.select().from(artikel).all().filter((x) => schluessel(x.name) === schluessel(a.name));
              const vorhanden = gleich.find((x) => x.aktiv) ?? gleich[0];
              let artikelId: string;
              if (vorhanden) {
                artikelId = vorhanden.id;
                if (!vorhanden.aktiv) tx.update(artikel).set({ aktiv: true }).where(eq(artikel.id, vorhanden.id)).run();
              } else {
                artikelId = newId();
                tx.insert(artikel).values({
                  id: artikelId,
                  name: a.name,
                  einheit: a.einheit,
                  fach: "",
                  mindestbestand: 0,
                  kategorie: a.kategorie ?? null,
                  aktiv: true,
                  createdAt: new Date(),
                }).run();
              }
              nimmAuf(tx, v.fahrzeugId, artikelId, a.fachLabel, a.soll);
              break;
            }
          }
        }
      });
    } catch (e) {
      if (e instanceof Abgelehnt) return { ok: false, fehler: e.message };
      return { ok: false, fehler: "Die Änderungen konnten nicht gespeichert werden. Versuch es bitte noch einmal." };
    }

    revalidatePath(ZAEHLUNG_PFAD);
    revalidatePath(FAHRZEUGE_PFAD);
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.fahrzeugId));
    revalidatePath(VERFALL_PFAD);
    if (v.aenderungen.some((a) => a.art === "anlegen")) revalidatePath(ARTIKEL_PFAD);
    return { ok: true, wert: { geaendert: v.aenderungen.length } };
  });
}
