/**
 * DIE FÄLLIGKEITEN DER FAHRZEUGAKTE FÜR „WAS STEHT AN“ IM PORTAL (IDA-299). Das Portal liest weder diese
 * Datenbank noch ihr Schema, nur was hier herausgegeben wird (Muster `wartung/_lib/faelligkeiten.ts`).
 *
 * HIER WIRD NICHTS NEU GERECHNET: die Stände kommen aus `akte/regeln.ts`, derselbe Weg wie Tafel und Akte.
 *
 * Was herausgegeben wird, je aktivem Fahrzeug:
 *   * jede Prüfung, die überfällig ist oder bald ansteht (30 Tage bzw. 1.000 km); endet der Termin heute,
 *     ist sie „fällig“ (IDA-402). „Nicht erfasst“ steht nicht hier — das zeigt die Tafel des Moduls;
 *   * die Reifen, bis zu zwei Einträge: der Wechsel zur Saison und das Alter des aufgezogenen Satzes.
 *   * der Fuhrparkcheck (IDA-490), überfällig oder in den nächsten 30 Tagen.
 * Kein `sichtbarFuer`: die Quelle geht ohnehin nur an die Admin-Gruppen des Moduls.
 */
import { adminGroupsFor } from "@/core/groups";
import { getModule } from "@/core/registry";
import { and, gte, inArray, isNull, ne } from "drizzle-orm";
import type { Faelligkeit, Sofortmeldung } from "@/core/faelligkeiten";
import { getDb, type FahrzeugeDb } from "../_db/client";
import { fahrzeugmeldung, stammfahrzeug } from "../_db/schema";
import { fahrzeugTitel } from "./akte/anzeige";
import { fuhrparkStaende } from "./technik/fuhrpark";
import type { FuhrparkStand } from "./technik/fuhrparkRegeln";
import { EINSCHAETZUNG_WORT } from "./technik/typen";
import { ladeAkten } from "./akte/daten";
import { tagInZone } from "./akte/heute";
import { auswerten, datum, dotDatum, plusMonate, reifenGrenzen, saisonWechsel, tageBis, GELB_TAGE } from "./akte/regeln";
import type { AkteDTO, PruefStand, Stufe } from "./akte/typen";

/** Die Arten, die diese Datei herausgibt — Grundlage der Auswahl im Portal. */
export const FAHRZEUGE_FAELLIGKEITS_ARTEN = ["HU", "UVV", "Service", "Reifen", "Prüfung", "Fuhrparkcheck", "Fahrzeugmeldung"] as const;
type FahrzeugeFaelligkeit = Faelligkeit & { art: Exclude<(typeof FAHRZEUGE_FAELLIGKEITS_ARTEN)[number], "Fahrzeugmeldung"> };

/**
 * Nur die Admin-Gruppen des Moduls, OHNE den Suite-Admin-Kurzschluss (Entscheidung an IDA-299, wie
 * `darfRadioFaelligkeitenSehen`): die Termine gehen an die, die die Fahrzeuge verwalten.
 */
export function darfFahrzeugeFaelligkeitenSehen(groups: readonly string[] | null | undefined): boolean {
  if (!groups) return false;
  const erlaubt = adminGroupsFor(getModule("fahrzeuge"));
  return groups.some((g) => erlaubt.includes(g));
}

const meldet = (s: Stufe) => s === "ueberfaellig" || s === "bald";

/** Der Zustand einer Prüfung in Worten; bei „Weitere“ steht der Name vorn, weil die Art nur „Prüfung“ sagt. */
function zustand(s: PruefStand, heute: string): string {
  const vorn = s.pruefung.art === "Weitere" ? `${s.pruefung.name}: ` : "";
  if (!s.faelligAm) return vorn + s.text;
  const rest = tageBis(s.faelligAm, heute);
  if (rest < 0) return `${vorn}fällig ${s.text}`; // „seit 7 Tagen“ trägt das Wort nicht (IDA-474)
  if (s.stufe === "ueberfaellig") return vorn + s.text; // Kilometer drüber
  if (rest === 0) return vorn + s.text; // „heute fällig“
  // Die Kilometer kommen zuerst: der Termin steht dahinter, damit niemand ihn für den Anlass hält.
  if (rest > GELB_TAGE) return `${vorn}${s.text}, Termin ${datum(s.faelligAm)}`;
  return `${vorn}fällig ${s.text} (${datum(s.faelligAm)})`;
}

/** Der reine Kern: aus Akten und dem Kalendertag die Einträge. Die Reihenfolge legt das Portal fest. */
export function ausAkten(akten: readonly AkteDTO[], heute: string): Faelligkeit[] {
  return akten.flatMap((akte): FahrzeugeFaelligkeit[] => {
    const fz = akte.fahrzeug;
    const a = auswerten(akte, heute);
    const gemeinsam = {
      titel: `${fz.typ} ${fz.funkkenner || fz.kennzeichen || ""}`.trim(),
      wo: fz.standort || null,
      pfad: `/fahrzeug/${fz.id}`,
    };
    const aus: FahrzeugeFaelligkeit[] = a.pruefungen.filter((s) => meldet(s.stufe)).map((s) => ({
      ...gemeinsam,
      id: `pruefung:${s.pruefung.id}`,
      art: s.pruefung.art === "Weitere" ? "Prüfung" : s.pruefung.art,
      zustand: zustand(s, heute),
      dringlichkeit: s.stufe === "ueberfaellig" ? "ueberfaellig" : s.faelligAm === heute ? "faellig" : "bald",
      sortierung: s.faelligAm ?? "",
    }));
    if (a.reifen) {
      const { saison, alter, satz } = a.reifen;
      if (meldet(saison.stufe)) {
        aus.push({
          ...gemeinsam, id: `reifen:${fz.id}:saison`, art: "Reifen", zustand: saison.text,
          dringlichkeit: saison.stufe === "ueberfaellig" ? "ueberfaellig" : "bald",
          sortierung: saisonWechsel(heute).start,
        });
      }
      if (meldet(alter.stufe)) {
        const ab = dotDatum(satz.dot);
        aus.push({
          ...gemeinsam, id: `reifen:${fz.id}:alter`, art: "Reifen", zustand: alter.text,
          dringlichkeit: alter.stufe === "ueberfaellig" ? "ueberfaellig" : "bald",
          // Der Tag, an dem der Satz die Altersgrenze erreicht.
          sortierung: ab ? plusMonate(ab, reifenGrenzen(akte.technik.besonderheiten).rot * 12) : "",
        });
      }
    }
    return aus;
  });
}

/**
 * Wirft, wenn die Datenbank nicht lesbar ist — wie die anderen Quellen: `sammle`
 * (`portal/_lib/faelligkeiten/sammeln.ts`) fängt es je Quelle und meldet „nicht lesbar“, statt die
 * Startseite mitzureißen. Ein leeres Ergebnis hier hieße fälschlich „nichts fällig“.
 */
export function fahrzeugeFaelligkeiten(jetzt: Date, db: FahrzeugeDb = getDb()): Faelligkeit[] {
  const heute = tagInZone(jetzt.getTime());
  const akten = ladeAkten(db);
  return [...ausAkten(akten, heute), ...ausFuhrpark(akten, fuhrparkStaende(db, heute), heute)];
}

/** IDA-490 — der Fuhrparkcheck je Fahrzeug im Dienst: überfällig, heute fällig oder in den nächsten 30 Tagen. */
export function ausFuhrpark(akten: readonly AkteDTO[], staende: ReadonlyMap<string, FuhrparkStand>, heute: string): Faelligkeit[] {
  return akten.flatMap(({ fahrzeug: fz }): FahrzeugeFaelligkeit[] => {
    const st = staende.get(fz.id);
    if (!st?.naechster || !meldet(st.stufe)) return [];
    return [{
      id: `fuhrparkcheck:${fz.id}`, art: "Fuhrparkcheck", titel: `${fz.typ} ${fz.funkkenner || fz.kennzeichen || ""}`.trim(),
      wo: fz.standort || null, pfad: `/fahrzeug/${fz.id}`, sortierung: st.naechster,
      zustand: st.stufe === "ueberfaellig" ? `fällig seit ${datum(st.naechster)}` : st.text,
      dringlichkeit: st.stufe === "ueberfaellig" ? "ueberfaellig" : st.naechster === heute ? "faellig" : "bald",
    }];
  });
}

/**
 * IDA-490 (Entscheidung 5) — DER SOFORT-PUSH: neue Meldungen mit der Einschätzung „nicht einsatzbereit“ oder
 * „unklar“, die noch nicht vermerkt sind, ab `seit`. An dieselben Abos wie „Was steht an“, also an die
 * Admin-Gruppen des Moduls (`darfFahrzeugeFaelligkeitenSehen`). Ohne Namen und ohne Freitext
 * (`core/faelligkeiten.ts`): nur das Fahrzeug, die Einschätzung und der Titel des Prüfpunkts.
 */
export function fahrzeugeSofortmeldungen(seit: Date, db: FahrzeugeDb = getDb()): Sofortmeldung[] {
  const zeilen = db.select({
    id: fahrzeugmeldung.id, stammId: fahrzeugmeldung.stammId, einschaetzung: fahrzeugmeldung.einschaetzung,
    punktTitel: fahrzeugmeldung.punktTitel, fotos: fahrzeugmeldung.fotos,
  }).from(fahrzeugmeldung).where(and(
    isNull(fahrzeugmeldung.sofortVermerktAm), gte(fahrzeugmeldung.gemeldetAm, seit), ne(fahrzeugmeldung.status, "erledigt"),
    inArray(fahrzeugmeldung.einschaetzung, ["nicht_einsatzbereit", "unklar"]),
  )).all();
  if (zeilen.length === 0) return [];
  const fahrzeuge = new Map(db.select({ id: stammfahrzeug.id, typ: stammfahrzeug.typ, funkkenner: stammfahrzeug.funkkenner, funkrufname: stammfahrzeug.funkrufname })
    .from(stammfahrzeug).where(inArray(stammfahrzeug.id, [...new Set(zeilen.map((z) => z.stammId))])).all().map((f) => [f.id, fahrzeugTitel(f)]));
  return zeilen.map((z) => ({
    id: z.id,
    art: "Fahrzeugmeldung",
    titel: `Mangel gemeldet: ${fahrzeuge.get(z.stammId) ?? "Fahrzeug"}`,
    zeilen: [
      `Einschätzung: ${EINSCHAETZUNG_WORT[z.einschaetzung]}`,
      `• ${z.punktTitel ?? "freier Eintrag"}`,
      ...(z.fotos > 0 ? [z.fotos === 1 ? "1 Foto" : `${z.fotos} Fotos`] : []),
    ],
    pfad: `/meldungen/${z.id}`,
  }));
}

/** Hält den Versand fest (`sofort_vermerkt_am`, nicht auditiert). */
export function vermerkeFahrzeugeSofortmeldungen(ids: readonly string[], jetzt: Date, db: FahrzeugeDb = getDb()): void {
  if (ids.length === 0) return;
  db.update(fahrzeugmeldung).set({ sofortVermerktAm: jetzt }).where(inArray(fahrzeugmeldung.id, [...ids])).run();
}
