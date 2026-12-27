/**
 * IDA-485 — WAS DIE SEITE „Zählung erfassen" BRAUCHT: alle aktiven Einheiten mit ihrem Soll und
 * ihren Fächern, dazu der aktive Artikelstamm. Einmal gelesen, damit der Wechsel zwischen den
 * Einheiten ohne Laden geht.
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7).
 */
import { eq } from "drizzle-orm";
import { artikel, lagerorte, sollPositionen } from "../../_db/schema";
import { kategorieOptionen } from "../kategorie";
import type { ZaehlzettelDaten, ZzPosition } from "../zaehlzettel";
import type { Leser } from "./bestand";
import { fachLabelsJeEinheit } from "./fachplaene";

export function zaehlzettelDaten(db: Leser): ZaehlzettelDaten {
  const positionen = new Map<string, ZzPosition[]>();
  for (const p of db.select().from(sollPositionen).all()) {
    if (p.entfernt) continue;
    const liste = positionen.get(p.fahrzeugId) ?? [];
    liste.push({ id: p.id, artikelId: p.artikelId, fachLabel: p.fachLabel, soll: p.soll });
    positionen.set(p.fahrzeugId, liste);
  }
  const faecher = fachLabelsJeEinheit(db);
  const fahrzeuge = db.select().from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all()
    .filter((f) => f.aktiv)
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }))
    .map((f) => ({
      id: f.id, name: f.name, kennung: f.kennung,
      positionen: positionen.get(f.id) ?? [],
      faecher: faecher.get(f.id) ?? [],
    }));
  const stamm = db.select().from(artikel).where(eq(artikel.aktiv, true)).all()
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
  return {
    fahrzeuge,
    artikel: stamm.map((a) => ({ id: a.id, name: a.name, einheit: a.einheit, kategorie: a.kategorie })),
    kategorien: kategorieOptionen(stamm.map((a) => a.kategorie)).map((k) => k.label),
  };
}
