import { eq, inArray } from "drizzle-orm";
import type { DB } from "../../_db/client";
import {
  auditOutbox, buchungen, bzGeraete, chargen, checks, fachVerfall, geraete, lagerortVerfall,
  lagerorte, newId, o2Flaschen, o2Messungen, plomben, sollPositionen, tokens,
} from "../../_db/schema";
import { ENTNAHMEBOX_ID, HANDLAGER_ID } from "../konstanten";
import { restJeChargeAnOrt } from "../lesepfade/bestand";
import { handlagerSchraenke } from "../lesepfade/orte";
import { ziehFreienCode } from "../schreibpfade/ortCodes";

export type DemoTeam = { fahrzeugId: string; name: string; code: string };
export type DemoOrt = { art: "handlager" | "schrank" | "entnahmebox"; ortId: string; name: string; code: string };
export type DemoErgebnis = { original: { id: string; name: string }; teams: DemoTeam[]; orte: DemoOrt[] };

export const DEMO_ANFANG_REFERENZ = "demo:anfang";

const AUSSTELLER = "demo";

/**
 * Macht aus einer KOPIE der echten Datenbank die Übungsdatenbank für einen Dienstabend:
 * alte Codes sperren, das Fahrzeug je Name klonen, Übungscodes anlegen, Original stilllegen.
 * Alles in einer Transaktion — ein Abbruch schreibt nichts.
 *
 * `fahrzeug`: `lagerorte.id`, `kennung` oder exakter `name`. Wirft `Error` mit deutscher Meldung.
 */
export function bereiteDemoVor(
  db: DB,
  eingabe: { fahrzeug: string; namen: string[]; jetzt?: Date },
): DemoErgebnis {
  const { fahrzeug, jetzt = new Date() } = eingabe;
  const namen = eingabe.namen.map((n) => n.trim());
  if (namen.length === 0 || namen.some((n) => !n) || new Set(namen).size !== namen.length) {
    throw new Error("Jede Kopie braucht einen eigenen Namen.");
  }
  return db.transaction((tx) => {
    if (tx.select({ id: buchungen.id }).from(buchungen).where(eq(buchungen.referenz, DEMO_ANFANG_REFERENZ)).get()) {
      throw new Error("Diese Datenbank ist schon für den Dienstabend vorbereitet.");
    }
    const alle = tx.select().from(lagerorte).all();
    const treffer = alle.filter((o) =>
      o.typ === "fahrzeug" && (o.id === fahrzeug || o.kennung === fahrzeug || o.name === fahrzeug));
    if (treffer.length === 0) throw new Error(`Fahrzeug „${fahrzeug}“ nicht gefunden.`);
    if (treffer.length > 1) {
      throw new Error(
        `„${fahrzeug}“ ist mehrdeutig: ${treffer.map((o) => `${o.name} (${o.id})`).join(", ")}. Bitte die ID angeben.`,
      );
    }
    const original = treffer[0];
    // Das Fahrzeug samt Unterorten, Eltern vor Kindern (der Fremdschlüssel `parent_id` verlangt es).
    const alteOrte = [original];
    for (const ort of alteOrte) alteOrte.push(...alle.filter((o) => o.parentId === ort.id));
    const alteIds = alteOrte.map((o) => o.id);

    tx.update(tokens).set({ aktiv: false }).run();
    tx.delete(auditOutbox).run();

    const code = (): string => {
      const c = ziehFreienCode(tx as unknown as DB);
      if (!c) throw new Error("Es ließ sich kein freier Code ziehen.");
      return c;
    };
    const artikelJeCharge = new Map(tx.select().from(chargen).all().map((c) => [c.id, c.artikelId]));
    const soll = tx.select().from(sollPositionen).where(inArray(sollPositionen.fahrzeugId, alteIds)).all();
    const flaschen = tx.select().from(o2Flaschen).where(inArray(o2Flaschen.lagerortId, alteIds)).all();
    const quelle = { quelleTyp: "system", quelleId: AUSSTELLER } as const;

    const teams: DemoTeam[] = [];
    // Trägt ein echtes Fahrzeug schon den Namen einer Kopie, weicht es ihr: Die Kopie übernimmt sein
    // Kennzeichen, es selbst wird unten stillgelegt.
    const namensvetter = (n: string) => alle.find((o) => o.typ === "fahrzeug" && o.einheitenart !== "tasche" && o.name === n);
    for (const name of namen) {
      const neu = new Map(alteIds.map((id) => [id, newId()]));
      const ort = (alt: string) => neu.get(alt)!;
      for (const o of alteOrte) {
        const wurzel = o.id === original.id;
        tx.insert(lagerorte).values({
          ...o, id: ort(o.id), stammId: null,
          name: wurzel ? name : o.name,
          kennung: wurzel ? namensvetter(name)?.kennung ?? o.kennung : o.kennung,
          aktiv: wurzel ? true : o.aktiv,
          parentId: o.parentId && neu.has(o.parentId) ? ort(o.parentId) : o.parentId,
        }).run();
      }

      const neueSollId = new Map(soll.map((s) => [s.id, newId()]));
      for (const s of soll) {
        tx.insert(sollPositionen).values({ ...s, id: neueSollId.get(s.id)!, fahrzeugId: ort(s.fahrzeugId) }).run();
      }
      if (soll.length > 0) {
        for (const f of tx.select().from(fachVerfall).where(inArray(fachVerfall.sollPositionId, soll.map((s) => s.id))).all()) {
          tx.insert(fachVerfall).values({ ...f, id: newId(), sollPositionId: neueSollId.get(f.sollPositionId)! }).run();
        }
      }
      for (const p of tx.select().from(plomben).where(inArray(plomben.lagerortId, alteIds)).all()) {
        tx.insert(plomben).values({ ...p, id: newId(), lagerortId: ort(p.lagerortId) }).run();
      }
      // `barcode` ist eindeutig und bleibt in der Kopie leer.
      for (const g of tx.select().from(geraete).where(inArray(geraete.lagerortId, alteIds)).all()) {
        tx.insert(geraete).values({ ...g, id: newId(), barcode: null, lagerortId: ort(g.lagerortId) }).run();
      }
      for (const g of tx.select().from(bzGeraete).where(inArray(bzGeraete.lagerortId, alteIds)).all()) {
        tx.insert(bzGeraete).values({ ...g, id: newId(), barcode: null, lagerortId: ort(g.lagerortId) }).run();
      }
      for (const v of tx.select().from(lagerortVerfall).where(inArray(lagerortVerfall.lagerortId, alteIds)).all()) {
        tx.insert(lagerortVerfall).values({ ...v, id: newId(), lagerortId: ort(v.lagerortId) }).run();
      }
      for (const f of flaschen) {
        const flascheId = newId();
        tx.insert(o2Flaschen).values({ ...f, id: flascheId, lagerortId: ort(f.lagerortId) }).run();
        for (const m of tx.select().from(o2Messungen).where(eq(o2Messungen.flascheId, f.id)).all()) {
          tx.insert(o2Messungen).values({ ...m, id: newId(), flascheId }).run();
        }
      }
      for (const c of tx.select().from(checks).where(inArray(checks.fahrzeugId, alteIds)).all()) {
        tx.insert(checks).values({ ...c, id: newId(), fahrzeugId: ort(c.fahrzeugId) }).run();
      }
      // Bestand: je Charge EINE Anfangsbuchung in Höhe der Summe am Original (append-only, nur INSERT).
      for (const alt of alteIds) {
        for (const [chargeId, menge] of restJeChargeAnOrt(tx, alt)) {
          if (menge === 0) continue;
          tx.insert(buchungen).values({
            id: newId(), ts: jetzt, typ: "korrektur", artikelId: artikelJeCharge.get(chargeId)!, chargeId,
            lagerortId: ort(alt), menge, ...quelle, referenz: DEMO_ANFANG_REFERENZ,
            kommentar: "Anfangsbestand für den Dienstabend",
          }).run();
        }
      }

      const teamCode = code();
      tx.insert(tokens).values({
        id: newId(), code: teamCode, label: name, zielTyp: "fahrzeug", zielId: ort(original.id),
        aktiv: true, createdAt: jetzt, createdBy: AUSSTELLER,
      }).run();
      teams.push({ fahrzeugId: ort(original.id), name, code: teamCode });
    }

    const ortsnamen = new Map(alle.map((o) => [o.id, o.name]));
    const orte: DemoOrt[] = [
      { art: "handlager" as const, ortId: HANDLAGER_ID, name: ortsnamen.get(HANDLAGER_ID)! },
      ...handlagerSchraenke(tx, true).map((s) => ({ art: "schrank" as const, ortId: s.id, name: s.name })),
      { art: "entnahmebox" as const, ortId: ENTNAHMEBOX_ID, name: ortsnamen.get(ENTNAHMEBOX_ID)! },
    ].map((o) => {
      const ortCode = code();
      tx.insert(tokens).values({
        id: newId(), code: ortCode, label: `Dienstabend ${o.name}`, ortId: o.ortId,
        aktiv: true, createdAt: jetzt, createdBy: AUSSTELLER,
      }).run();
      return { ...o, code: ortCode };
    });

    const weichen = [original.id, ...namen.flatMap((n) => namensvetter(n)?.id ?? [])];
    tx.update(lagerorte).set({ aktiv: false }).where(inArray(lagerorte.id, weichen)).run();
    return { original: { id: original.id, name: original.name }, teams, orte };
  });
}
