/**
 * DIE GRUPPEN DES WIKIS (WIKI-3). Pocket ID kennt nur `wiki-nutzer` und `wiki-admin` (Modulzugang); wer welchen
 * Bereich lesen und schreiben darf, ordnen die Modul-Admins hier im Modul zu (Vorbild `wartung/_lib/personen.ts`,
 * IDA-337). Gespeichert wird die Kennung (`sub`), der Name nur zum Anzeigen.
 *
 * Zuordnen lässt sich nur, wen das Wiki (`personen`) oder das Personenverzeichnis kennt — eine frei getippte
 * Kennung würde nie greifen. Rechte prüfen die Vorgänge davor (`vorgaenge.ts`, `mussAdmin`). Mitglieder und
 * Personen gehen nie an API oder MCP.
 */
import { asc, eq } from "drizzle-orm";
import type { DirectoryResult } from "@/core/directory";
import type { WikiDb } from "../_db/client";
import { bereiche, gruppen, gruppenMitglieder, personen } from "../_db/schema";
import type { GruppeDTO, GruppeKurzDTO, PersonVorschlag } from "./typen";

type Leser = Pick<WikiDb, "select">;

/** Wie `wartung`: ab zwei Zeichen, höchstens zwanzig Treffer. */
export const SUCHE_MIN_ZEICHEN = 2;
export const SUCHE_MAX_TREFFER = 20;

/** Wer das Wiki öffnet, steht danach in `personen`. Geschrieben wird nur bei neuem oder geändertem Namen. */
export function merkePerson(db: WikiDb, nutzer: string | null | undefined, name: string | null | undefined): void {
  const n = name?.trim() ?? "";
  if (!nutzer || n === "") return;
  const da = db.select({ name: personen.name }).from(personen).where(eq(personen.nutzer, nutzer)).get();
  if (da?.name === n) return;
  db.insert(personen).values({ nutzer, name: n }).onConflictDoUpdate({ target: personen.nutzer, set: { name: n } }).run();
}

/** Die Kennungen der Gruppen, in denen die Person Mitglied ist — immer aus der Datenbank. */
export function gruppenVon(db: Leser, nutzer: string | null | undefined): string[] {
  if (!nutzer) return [];
  return db.select({ id: gruppenMitglieder.gruppeId }).from(gruppenMitglieder).where(eq(gruppenMitglieder.nutzer, nutzer)).all().map((g) => g.id);
}

export function gruppenKurz(db: Leser): GruppeKurzDTO[] {
  return db.select({ id: gruppen.id, name: gruppen.name }).from(gruppen).orderBy(asc(gruppen.sortierung), asc(gruppen.name)).all();
}

/** Alle Gruppen mit Mitgliedern (nach Namen) und der Zahl der Bereiche, die sie nennen. */
export function gruppenMitMitgliedern(db: Leser): GruppeDTO[] {
  const mitglieder = new Map<string, GruppeDTO["mitglieder"]>();
  for (const m of db.select().from(gruppenMitglieder).orderBy(asc(gruppenMitglieder.name), asc(gruppenMitglieder.nutzer)).all()) {
    mitglieder.set(m.gruppeId, [...(mitglieder.get(m.gruppeId) ?? []), { nutzer: m.nutzer, name: m.name }]);
  }
  const genutzt = new Map<string, number>();
  for (const b of db.select({ lesen: bereiche.lesen, schreiben: bereiche.schreiben }).from(bereiche).all()) {
    for (const id of new Set([...b.lesen, ...b.schreiben])) genutzt.set(id, (genutzt.get(id) ?? 0) + 1);
  }
  return db.select().from(gruppen).orderBy(asc(gruppen.sortierung), asc(gruppen.name)).all().map((g) => ({
    id: g.id, name: g.name, mitglieder: mitglieder.get(g.id) ?? [], bereiche: genutzt.get(g.id) ?? 0,
  }));
}

/** Vorschläge der Suche: Verzeichnis und bekannte Personen, nach Kennung vereint, ohne schon Zugeordnete. */
export function vorschlaege(db: Leser, gruppeId: string, begriff: string, verzeichnis: DirectoryResult): PersonVorschlag[] {
  const q = begriff.trim().toLowerCase();
  if (q.length < SUCHE_MIN_ZEICHEN) return [];
  const weg = new Set(db.select({ nutzer: gruppenMitglieder.nutzer }).from(gruppenMitglieder).where(eq(gruppenMitglieder.gruppeId, gruppeId)).all().map((m) => m.nutzer));
  const aus = new Map<string, PersonVorschlag>();
  for (const v of verzeichnis.people) {
    if (v.name && !weg.has(v.userId)) aus.set(v.userId, { nutzer: v.userId, name: v.name, email: v.email });
  }
  for (const b of db.select().from(personen).all()) {
    if (!weg.has(b.nutzer) && !aus.has(b.nutzer) && b.name.toLowerCase().includes(q)) aus.set(b.nutzer, { nutzer: b.nutzer, name: b.name, email: null });
  }
  const rang = (v: PersonVorschlag) => (v.name.toLowerCase().startsWith(q) || (v.email ?? "").toLowerCase().startsWith(q) ? 0 : 1);
  return [...aus.values()].sort((a, b) => rang(a) - rang(b) || a.name.localeCompare(b.name, "de")).slice(0, SUCHE_MAX_TREFFER);
}

/** Der Anzeigename einer Kennung: erst die bekannten Personen, dann das Verzeichnis; `null` = unbekannt. */
export function nameZu(db: Leser, nutzer: string, verzeichnis: DirectoryResult): string | null {
  const b = db.select({ name: personen.name }).from(personen).where(eq(personen.nutzer, nutzer)).get();
  return b?.name ?? verzeichnis.people.find((v) => v.userId === nutzer)?.name ?? null;
}

