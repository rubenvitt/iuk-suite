/**
 * Lokale Demodaten — bewusst NICHT am Boot (`bootstrap.ts`, Eintrag wiki): der Freigabelink unten wäre in einer
 * Generalprobe ein gültiger Lesezugang ohne Anmeldung. Vier Bereiche mit ein paar Seiten (Inhalte aus dem Entwurf
 * `wiki-poc/src/daten.ts`), Rollen statt Namen. „Funk und Kommunikation“ hat einen aktiven Freigabelink mit ein
 * paar gezählten Aufrufen. Dazu die Wiki-Gruppen (WIKI-3) mit je einem Mitglied, das eine Rolle statt eines Namens
 * trägt. Idempotent je Gruppe (nach Name), Bereich und Seite (nach Slug), additiv: Vorhandenes bleibt, wie es ist.
 */
import { and, eq } from "drizzle-orm";
import type { WikiDb } from "../_db/client";
import { bereiche, gruppen, gruppenMitglieder, personen, seiten } from "../_db/schema";
import { aufrufZaehlen } from "./freigabe";
import type { Akteur } from "./typen";
import { bereichAnlegen, freigabeEinschalten, gruppeAnlegen, mitgliedHinzufuegen, seiteAendern, seiteAnlegen } from "./vorgaenge";

const als = (rolle: string): Akteur => ({ art: "person", sub: "seed-lokal", name: rolle, gruppen: [], zugang: true, admin: true });
const ADMIN = als("Wiki-Admin");

const funkKanaele = `Die Kanäle gelten für Übungen und Sanitätsdienste im Kreisgebiet. Im Einsatz gibt die Leitstelle die Gruppe vor.

## Gruppen im Digitalfunk

| Zweck | Rufgruppe | Hinweis |
| --- | --- | --- |
| Führung | TMO 1 | nur Zugführung |
| Abschnitt Nord | TMO 2 | |
| Abschnitt Süd | TMO 3 | |
| Übung | TMO Übung | nie im Einsatz |

> [!hinweis] Vor jedem Dienst die Akkus der Handfunkgeräte prüfen und ein Ersatzakku je Trupp mitnehmen.

## Rufnamen

Die Rufnamen folgen dem Schema *Ort – Fahrzeug – Kennzahl*, zum Beispiel **Rotkreuz Musterstadt 83-1**.

1. Erst Gegenstelle, dann eigener Rufname
2. Nachricht kurz und vollständig
3. Mit „kommen" übergeben, mit „Ende" schließen

## Analogfunk als Rückfall

Fällt der Digitalfunk aus, wechseln alle Trupps auf den Rückfallkanal aus der Funkkarte im Fahrzeug.

- [x] Funkkarte im Fahrzeug aktuell
- [ ] Rückfall im nächsten Dienstabend üben`;

const geraetEinrichten = `So richtest du ein neues Handfunkgerät für die Bereitschaft ein.

## Vor dem Start

- Gerät, Akku und Ladeschale vollständig
- Seriennummer in der Gerätewartung angelegt

## Einrichten

1. Gerät einschalten und PIN eingeben
2. Rufgruppen-Ordner **Bereitschaft** wählen
3. Lautstärke auf Stufe 5 stellen
4. Probefunk mit der Zugführung

> [!achtung] Die PIN nie auf dem Gerät notieren.

## Danach

Das Gerät bekommt ein Ortsetikett und kommt in Fach 3 des Funkschranks.`;

const vorflug = `Die Vorflugkontrolle steht vollständig in der Flugmappe. Hier nur, was darüber hinausgeht.

## Akkus

| Zustand | Lagerspannung | Wann |
| --- | ---: | --- |
| Lagern | 3,85 V je Zelle | nach jedem Dienst |
| Einsatzbereit | voll | vor Bereitschaftsdiensten |

> [!hinweis] Akkus über 10 Ladezyklen ohne Auffälligkeit bekommen einen grünen Punkt.

## Nach dem Flug

1. Akkus entnehmen und abkühlen lassen
2. Propeller auf Risse prüfen
3. Flug in der Flugmappe abschließen`;

const fahrzeugCheck = `Der Fahrzeug-Check läuft im Lagerbuch. Diese Seite sammelt, was dort nicht hineinpasst.

## Reifendruck

| Fahrzeug | vorn | hinten |
| --- | --- | --- |
| ELW | 4,5 bar | 5,0 bar |
| GW-San | 5,0 bar | 5,5 bar |

## Winterbetrieb

- Scheibenwaschanlage mit Frostschutz
- Standheizung einmal im Monat 10 Minuten laufen lassen`;

const dienstabend = `Themen der Dienstabende im ersten Halbjahr.

| Monat | Thema | Verantwortlich |
| --- | --- | --- |
| Januar | Funk: Rückfallebene | Gruppe I&K |
| Februar | Patientenablage | Zugführung |
| März | Drohne im Nachteinsatz | Gruppe UAV |

## Ablauf

1. 19:00 Begrüßung und Lage
2. 19:15 Thema
3. 20:30 Fahrzeugpflege

> [!hinweis] Wer ein Thema vorbereiten möchte, trägt es hier ein.`;

const einweisung = `Die ersten Schritte für neue Helfende in der Bereitschaft.

## Erster Abend

- Rundgang durch Unterkunft und Fahrzeughalle
- Zugang zu Bereitstand über Pocket ID
- Spind und Kleidung

## Die ersten vier Wochen

1. Dienstabende besuchen
2. Erste-Hilfe-Auffrischung, falls älter als zwei Jahre
3. Einweisung in die Funkgeräte`;

interface SeedSeite { slug: string; titel: string; inhalt: string; rolle: string; eltern?: string; erste?: string }
/** `lesen`/`schreiben` nennen Gruppen hier beim Namen (`SEED_GRUPPEN`); der Seed setzt die Kennungen ein. */
interface SeedBereich { slug: string; name: string; lesen: string[]; schreiben: string[]; seiten: SeedSeite[] }

/** Die Gruppen mit je einem Mitglied (feste Kennung `seed-lokal-…`, eine Rolle als Name). */
export const SEED_GRUPPEN: { name: string; mitglied: { nutzer: string; name: string } }[] = [
  { name: "I&K", mitglied: { nutzer: "seed-lokal-iuk", name: "Gruppenführung I&K" } },
  { name: "UAV", mitglied: { nutzer: "seed-lokal-uav", name: "Gruppenführung UAV" } },
  { name: "Zugführung", mitglied: { nutzer: "seed-lokal-zug", name: "Zugführung" } },
  { name: "Ausbildung", mitglied: { nutzer: "seed-lokal-ausbildung", name: "Ausbildungsbeauftragte" } },
];

const ohneHinweis = (t: string) => t.split("\n").filter((z) => !z.startsWith("> [!")).join("\n");

export const SEED_BEREICHE: SeedBereich[] = [
  { slug: "funk", name: "Funk und Kommunikation", lesen: [], schreiben: ["I&K"], seiten: [
    { slug: "funkkanaele-und-rufnamen", titel: "Funkkanäle und Rufnamen", inhalt: funkKanaele, rolle: "Gruppe I&K",
      erste: ohneHinweis(funkKanaele).replace("| Übung | TMO Übung | nie im Einsatz |\n", "").replace("\n- [ ] Rückfall im nächsten Dienstabend üben", "") },
    { slug: "handfunkgeraet-einrichten", titel: "Handfunkgerät einrichten", inhalt: geraetEinrichten, rolle: "Gruppe I&K", eltern: "funkkanaele-und-rufnamen" },
    { slug: "rueckfallebene-analogfunk", titel: "Rückfallebene Analogfunk", rolle: "Zugführung", eltern: "funkkanaele-und-rufnamen",
      inhalt: "Ablauf, wenn der Digitalfunk ausfällt.\n\n## Wechsel\n\n1. Zugführung gibt den Wechsel frei\n2. Alle Trupps melden sich auf dem Rückfallkanal" },
  ] },
  { slug: "drohnen", name: "Drohnen", lesen: ["UAV", "Zugführung"], schreiben: ["UAV"], seiten: [
    { slug: "akkus-und-vorflug", titel: "Akkus und Vorflug", inhalt: vorflug, rolle: "Gruppe UAV" },
    { slug: "nachteinsatz", titel: "Nachteinsatz", rolle: "Gruppe UAV",
      inhalt: "Zusätzliche Regeln für Flüge bei Dunkelheit.\n\n## Beleuchtung\n\n- Positionslichter an\n- Startplatz mit zwei Leuchten markieren" },
  ] },
  { slug: "fahrzeuge-und-technik", name: "Fahrzeuge und Technik", lesen: [], schreiben: ["I&K", "Zugführung"], seiten: [
    { slug: "fahrzeuge-was-nicht-im-check-steht", titel: "Fahrzeuge: was nicht im Check steht", inhalt: fahrzeugCheck, rolle: "Zugführung" },
  ] },
  { slug: "ausbildung", name: "Ausbildung", lesen: [], schreiben: ["Ausbildung"], seiten: [
    { slug: "dienstabende-1-halbjahr", titel: "Dienstabende 1. Halbjahr", inhalt: dienstabend, rolle: "Ausbildung" },
    { slug: "neu-in-der-bereitschaft", titel: "Neu in der Bereitschaft", inhalt: einweisung, rolle: "Ausbildung" },
  ] },
];

export async function seedLokalWiki(db: WikiDb, jetzt = Date.now()): Promise<string[]> {
  const protokoll: string[] = [];
  const gruppeId = new Map<string, string>();
  for (const sg of SEED_GRUPPEN) {
    let id = db.select({ id: gruppen.id }).from(gruppen).where(eq(gruppen.name, sg.name)).get()?.id;
    if (!id) {
      id = gruppeAnlegen(db, ADMIN, { name: sg.name }).id;
      protokoll.push(`wiki: Gruppe „${sg.name}“ angelegt`);
    }
    gruppeId.set(sg.name, id);
    if (!db.select({ n: gruppenMitglieder.nutzer }).from(gruppenMitglieder).where(and(eq(gruppenMitglieder.gruppeId, id), eq(gruppenMitglieder.nutzer, sg.mitglied.nutzer))).get()) {
      db.insert(personen).values(sg.mitglied).onConflictDoNothing().run();
      mitgliedHinzufuegen(db, ADMIN, { gruppeId: id, nutzer: sg.mitglied.nutzer }, { status: "ok", people: [] });
    }
  }
  const ids = (namen: string[]) => namen.flatMap((n) => (gruppeId.has(n) ? [gruppeId.get(n)!] : []));
  for (const sb of SEED_BEREICHE) {
    let bereichId = db.select({ id: bereiche.id }).from(bereiche).where(eq(bereiche.slug, sb.slug)).get()?.id;
    if (!bereichId) {
      bereichId = bereichAnlegen(db, ADMIN, { name: sb.name, slug: sb.slug, lesenAlle: sb.lesen.length === 0, lesen: ids(sb.lesen), schreiben: ids(sb.schreiben) }).id;
      protokoll.push(`wiki: Bereich „${sb.name}“ angelegt`);
      if (sb.slug === "funk") {
        freigabeEinschalten(db, ADMIN, bereichId, null, jetzt);
        for (const [tageZurueck, anzahl] of [[0, 3], [1, 7], [4, 2], [12, 5]] as const) {
          for (let n = 0; n < anzahl; n++) aufrufZaehlen(db, bereichId, jetzt - tageZurueck * 86_400_000 - n * 60_000);
        }
        protokoll.push("wiki: Freigabelink für „Funk und Kommunikation“ eingeschaltet");
      }
    }
    for (const ss of sb.seiten) {
      if (db.select({ id: seiten.id }).from(seiten).where(and(eq(seiten.bereichId, bereichId), eq(seiten.slug, ss.slug))).get()) continue;
      const elternId = ss.eltern
        ? db.select({ id: seiten.id }).from(seiten).where(and(eq(seiten.bereichId, bereichId), eq(seiten.slug, ss.eltern))).get()?.id ?? null
        : null;
      const s = seiteAnlegen(db, als(ss.rolle), { bereichId, elternId, titel: ss.titel, inhalt: ss.erste ?? ss.inhalt, notiz: "Erste Fassung" });
      if (ss.erste) seiteAendern(db, als(ss.rolle), s.id, { revision: s.revision, inhalt: ss.inhalt, notiz: "Übungsgruppe und Hinweis ergänzt" });
      protokoll.push(`wiki: Seite „${ss.titel}“ angelegt`);
    }
  }
  return protokoll.length ? protokoll : ["wiki: alles vorhanden, nichts geändert"];
}
