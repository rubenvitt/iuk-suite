/**
 * IDA-538 — „RÜCKGÄNGIG" FÜR DIE FACHPFLEGE. Eine Änderung an Fächern und Inhalt fasst oft mehrere
 * Zeilen in mehreren Tabellen an (umbenennen zieht Soll, Geräte, Plomben und die Vorlage nach).
 * Statt je Aktion eine Umkehrung zu schreiben, merkt sich `mitRueckweg` jede Zeile, die sich
 * geändert hat, vorher und nachher; `macheRueckgaengig` schreibt genau diese Zeilen zurück.
 *
 * ⚠️ DIE ZEILEN BLEIBEN AUF DEM SERVER, der Browser bekommt nur eine Kennung. Ein mitgeschickter
 * Zeilenstand wäre ein Schreibweg an allen Prüfungen vorbei.
 *
 * ⚠️ HAT JEMAND EINE DER ZEILEN INZWISCHEN WEITER GEÄNDERT, WIRD NICHTS ZURÜCKGENOMMEN: die neuere
 * Änderung ginge sonst still verloren.
 *
 * ⚠️ VORHER/NACHHER LIEST DIE PFLEGETABELLEN GANZ. Das sind zusammen wenige tausend Zeilen und
 * bleibt im Bereich von Millisekunden; die großen Tabellen (Journal, Checks, Messungen) sind nicht
 * dabei und werden von der Fachpflege auch nie geschrieben.
 *
 * Gemerkt auf `globalThis`, weil Next dasselbe Modul je Bündel mehrfach lädt. Ein Neustart
 * vergisst alles; dann sagt „Rückgängig", dass es zu spät ist.
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  artikel, bzGeraete, fachplaene, fachVerfall, faecher, fahrzeugTemplates, geraete, lagerorte,
  lagerortVerfall, o2Flaschen, plomben, sollPositionen, templatePositionen,
} from "../../_db/schema";
import type { Tx } from "./abbuchung";
import { FachFehler } from "./fachFehler";
import { protokolliereFachVerfall } from "./fachVerfall";

const TABELLEN = [
  lagerorte, fachplaene, faecher, fahrzeugTemplates, artikel, templatePositionen, sollPositionen,
  geraete, bzGeraete, o2Flaschen, plomben, lagerortVerfall, fachVerfall,
] as const;

type Zeile = { id: string } & Record<string, unknown>;
type Aenderung = { tabelle: number; id: string; vorher: Zeile | null; nachher: Zeile | null };
type Eintrag = { person: string; bis: number; aenderungen: Aenderung[] };

const HALTBAR_MS = 30 * 60_000;
const HOECHSTENS = 200;
const ZU_SPAET = "Das lässt sich nicht mehr rückgängig machen.";

const speicher: Map<string, Eintrag> = (() => {
  const g = globalThis as typeof globalThis & { __lagerbuchRueckweg?: Map<string, Eintrag> };
  return (g.__lagerbuchRueckweg ??= new Map());
})();

/** Die Tabellen haben verschiedene Zeilentypen; hier zählt nur, dass jede eine `id` hat. */
type IrgendeineTabelle = typeof lagerorte;
const tabelleVon = (i: number) => TABELLEN[i] as unknown as IrgendeineTabelle;

function stand(tx: Tx): Map<string, Zeile>[] {
  return TABELLEN.map((_, i) =>
    new Map((tx.select().from(tabelleVon(i)).all() as unknown as Zeile[]).map((z) => [z.id, z])));
}
const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function unterschiede(vorher: Map<string, Zeile>[], nachher: Map<string, Zeile>[]): Aenderung[] {
  return TABELLEN.flatMap((_, tabelle) => {
    const ids = new Set([...vorher[tabelle]!.keys(), ...nachher[tabelle]!.keys()]);
    return [...ids].flatMap((id) => {
      const a = vorher[tabelle]!.get(id) ?? null;
      const b = nachher[tabelle]!.get(id) ?? null;
      return gleich(a, b) ? [] : [{ tabelle, id, vorher: a, nachher: b }];
    });
  });
}

/** Zwei Schritte als einer: das Vorher des ersten, das Nachher des zweiten. */
function verbinde(erst: Aenderung[], dann: Aenderung[]): Aenderung[] {
  const aus = new Map(erst.map((a) => [`${a.tabelle}|${a.id}`, a]));
  for (const b of dann) {
    const k = `${b.tabelle}|${b.id}`;
    const a = aus.get(k);
    aus.set(k, a ? { ...b, vorher: a.vorher } : b);
  }
  return [...aus.values()].filter((a) => !gleich(a.vorher, a.nachher));
}

/**
 * Führt `aktion` aus und merkt sich, was sie geändert hat. Die Kennung ist `null`, wenn sich nichts
 * geändert hat. Mit `nach` hängt sich der Schritt an einen früheren an: „Für alle" gehört zur
 * Änderung davor, und ein „Rückgängig" nimmt dann beides zurück.
 */
export function mitRueckweg<T>(
  tx: Tx, person: string, aktion: () => T, nach?: string,
): { wert: T; merken: () => string | null } {
  const vorher = stand(tx);
  const wert = aktion();
  let aenderungen = unterschiede(vorher, stand(tx));
  const davor = nach ? speicher.get(nach) : undefined;
  if (davor && davor.person === person) aenderungen = verbinde(davor.aenderungen, aenderungen);
  return {
    wert,
    // Erst nach dem Commit gemerkt: eine zurückgerollte Transaktion hinterlässt keine Kennung.
    merken: () => {
      if (aenderungen.length === 0) return null;
      const jetzt = Date.now();
      for (const [k, e] of speicher) if (e.bis < jetzt || speicher.size >= HOECHSTENS) speicher.delete(k);
      const kennung = randomUUID();
      speicher.set(kennung, { person, bis: jetzt + HALTBAR_MS, aenderungen });
      return kennung;
    },
  };
}

/** Schreibt die Zeilen einer Kennung zurück. Einmal verwendbar. */
export function macheRueckgaengig(tx: Tx, person: string, kennung: string): void {
  const eintrag = speicher.get(kennung);
  if (!eintrag || eintrag.person !== person || eintrag.bis < Date.now()) throw new FachFehler(ZU_SPAET);
  const jetzt = stand(tx);
  for (const a of eintrag.aenderungen) {
    if (!gleich(jetzt[a.tabelle]!.get(a.id) ?? null, a.nachher)) {
      throw new FachFehler("Hier hat sich inzwischen etwas geändert. Das lässt sich nicht mehr rückgängig machen.");
    }
  }
  // Die Fremdschlüssel gelten wieder am Ende der Transaktion; dazwischen darf die Folge beliebig sein.
  tx.run(sql`PRAGMA defer_foreign_keys = ON`);
  const je = (wahl: (a: Aenderung) => boolean, tu: (a: Aenderung, t: IrgendeineTabelle) => void) => {
    for (const a of eintrag.aenderungen) if (wahl(a)) tu(a, tabelleVon(a.tabelle));
  };
  const werte = (z: Zeile) => z as unknown as typeof lagerorte.$inferInsert;
  je((a) => !a.vorher, (a, t) => tx.delete(t).where(eq(t.id, a.id)).run());
  je((a) => !!a.vorher && !!a.nachher, (a, t) => tx.update(t).set(werte(a.vorher!)).where(eq(t.id, a.id)).run());
  je((a) => !a.nachher, (a, t) => tx.insert(t).values(werte(a.vorher!)).run());

  // `fach_verfaelle` hat keinen Trigger (Begründung in `fachVerfall.ts`).
  const fachdaten = eintrag.aenderungen.filter((a) => TABELLEN[a.tabelle] === fachVerfall);
  if (fachdaten.length > 0) {
    const soll = new Map(tx.select({ id: sollPositionen.id, ort: sollPositionen.fahrzeugId }).from(sollPositionen).all()
      .map((z) => [z.id, z.ort]));
    const orte = fachdaten.flatMap((a) => soll.get(String((a.vorher ?? a.nachher)!.sollPositionId)) ?? []);
    protokolliereFachVerfall(tx, "update", orte);
  }
}

/** Nach dem Commit: die Kennung ist verbraucht. */
export function vergissRueckweg(kennung: string): void {
  speicher.delete(kennung);
}
