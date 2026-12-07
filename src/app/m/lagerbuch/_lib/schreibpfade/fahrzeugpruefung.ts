/**
 * IDA-449 — DER SCHRITT „FAHRZEUG" IM ABSCHLUSS DES HELFER-CHECKS. Läuft im `tx` des Aufrufers und
 * WIRFT bei einer Eingabe, die die Oberfläche nie erzeugt (fremder Punkt, Punkt doppelt, Punkt fehlt);
 * ein Wurf rollt den ganzen Check zurück (wie `_lib/schreibpfade/check.ts`).
 *
 * Ein Mangel wird eine Mängelmeldung an der Einheit, wie ein defektes Gerät (IDA-377). Steht zu
 * diesem Punkt schon eine offene aus einem Check, kommt keine zweite dazu: sonst stünde derselbe
 * Ölverlust nach jedem Dienstabend einmal mehr in der Liste.
 *
 * Der Kilometerstand geht NICHT hier in die Fahrzeugakte: die liegt in einer anderen Datenbank, und
 * diese Transaktion kann sie nicht mitnehmen. Das tut die Action davor (`_actions/check.ts`).
 */
import { and, eq, isNull, like } from "drizzle-orm";
import { maengel, type lagerorte } from "../../_db/schema";
import {
  fahrzeugEingabeFehler, mangelSatz, punkteFuer, punktTitel, stufeGelb, stufeText, wirksameAntwort,
  type FahrzeugArt, type FahrzeugPunktRoh, type FahrzeugRoh, type Punkt, type PunktAntwort,
} from "../domain/fahrzeugpruefung";
import { ortsartAus, punktFuerFahrzeugpruefung } from "../maengel/checkliste";
import { legeMangelAn, type NeuerMangel } from "../maengel/daten";
import type { Tx } from "./abbuchung";

export type FahrzeugpruefungEingabe = {
  punkte: ({ punkt: string } & PunktAntwort)[];
  km?: number | null;
};

export function bucheFahrzeugpruefung(
  tx: Tx,
  a: {
    fahrzeug: Pick<typeof lagerorte.$inferSelect, "id" | "typ" | "einheitenart">;
    art: FahrzeugArt;
    eingabe: FahrzeugpruefungEingabe;
    quelle: NeuerMangel["quelle"];
    checkId: string;
  },
): { ergebnis: Omit<FahrzeugRoh, "kmAkte">; maengel: number; tankGelb: boolean } {
  // Ein halber Schritt ist kein Nachweis: entweder jeder Punkt oder der Schritt fehlt ganz.
  const fehler = fahrzeugEingabeFehler(a.art, a.eingabe);
  if (fehler) throw new Error(fehler);
  const liste = punkteFuer(a.art);
  const gesehen = new Map(a.eingabe.punkte.map((e) => [e.punkt as Punkt, e as PunktAntwort]));

  const ortsart = ortsartAus(a.fahrzeug);
  let anzahlMaengel = 0;
  const punkte = liste.map((p): FahrzeugPunktRoh => {
    const e = gesehen.get(p)!;
    const antwort = wirksameAntwort(p, e)!;
    const bemerkung = e.bemerkung?.trim() || undefined;
    if (antwort === "mangel") {
      anzahlMaengel++;
      const titel = punktTitel(p);
      const offen = tx.select({ id: maengel.id }).from(maengel)
        .where(and(eq(maengel.lagerortId, a.fahrzeug.id), like(maengel.beschreibung, `${mangelSatz(titel, undefined)}%`),
          isNull(maengel.erledigtAt)))
        .get();
      if (!offen) {
        legeMangelAn(tx, {
          lagerortId: a.fahrzeug.id,
          punkte: [punktFuerFahrzeugpruefung(ortsart, p)],
          beschreibung: mangelSatz(titel, p === "kraftstoff"
            ? [`Tank ${stufeText(e.stufe!)}`, bemerkung].filter(Boolean).join(" — ")
            : bemerkung),
          melderName: null,
          quelle: a.quelle,
          fotos: 0,
          jetzt: new Date(),
          checkId: a.checkId,
        });
      }
    }
    return {
      punkt: p, antwort,
      ...(p === "kraftstoff" && e.stufe ? { stufe: e.stufe } : {}),
      ...(bemerkung ? { bemerkung } : {}),
    };
  });
  return {
    ergebnis: {
      art: a.art, punkte,
      ...(a.art === "fahrzeug" && a.eingabe.km != null ? { km: a.eingabe.km } : {}),
    },
    maengel: anzahlMaengel,
    tankGelb: stufeGelb(gesehen.get("kraftstoff")?.stufe),
  };
}
