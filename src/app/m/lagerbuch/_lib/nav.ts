import { seitenDesBereichs } from "@/core/shell/navBereiche";
import type { SuiteNavItem } from "@/core/shell/types";

/**
 * Die Modulnavigation der Verwaltung: fünf Bereiche und „Einrichten" (IDA-538, vorher 27 Einträge
 * nebeneinander). Server Components lesen den Wert, deshalb `_lib/` ohne "use client" (Falle 6).
 *
 * EINE FLACHE LISTE, `unter` NENNT DEN BEREICH (`core/shell/navBereiche.ts`): das Menü zeigt nur die
 * Bereiche, ihre Seiten stehen als Reiter über dem Inhalt (`_ui/Bereichsreiter.tsx`), und „Springen
 * zu" findet jede Seite. `key` und `href` sind Adressen und älter als diese Ordnung; sie bleiben.
 *
 * KEIN `/`-EINTRAG: der Wurzel-Fallback markierte sonst auf nicht zugeordneten Detailseiten etwas
 * Falsches. Die hrefs tragen die äußere Pfadform (`aktiverEintrag` löst beide auf).
 *
 * DREI EINTRÄGE FÜHREN AUS DER VERWALTUNG HERAUS: „Entnahme" und „Check durchführen" in den
 * Helfer-Ast (DRK-305), „Auffüllen" auf die eigene Fläche daneben (DRK-313). Sie stehen nicht in den
 * Reitern, sondern als Knöpfe auf „Artikel" bzw. „Fahrzeuge": ein Reiter, der die Reiter verlässt,
 * ist keiner. „Fachpläne" und „Zählung erfassen" stehen im Menü von „Fahrzeuge", weil beides dort
 * am einzelnen Fahrzeug geht.
 *
 * `stichworte` (IDA-380): Wörter, unter denen „Springen zu" einen Eintrag AUCH findet, unsichtbar.
 */
export const LAGERBUCH_NAV: SuiteNavItem[] = [
  { key: "uebersicht", title: "Heute", href: "/verwaltung", ikon: "uebersicht", stichworte: ["Übersicht", "Start", "was ansteht"] },

  { key: "fahrzeuge", title: "Fahrzeuge", href: "/verwaltung/fahrzeuge", ikon: "fahrzeuge", stichworte: ["Einheit", "Beladung", "Plombe", "Fach"] },
  { key: "taschen", title: "Taschen", href: "/verwaltung/taschen", ikon: "taschen", unter: "fahrzeuge", stichworte: ["Rucksack", "Koffer"] },
  { key: "vorlagen", title: "Vorlagen", href: "/verwaltung/vorlagen", ikon: "vorlagen", unter: "fahrzeuge", stichworte: ["Soll", "Beladeliste"] },
  { key: "pruefen", title: "Check durchführen", href: "/helfer/check", ikon: "pruefen", unter: "fahrzeuge", stichworte: ["Fahrzeugcheck", "prüfen", "Prüfungen"] },
  { key: "zaehlung", title: "Zählung erfassen", href: "/verwaltung/zaehlung", ikon: "zaehlung", unter: "fahrzeuge", stichworte: ["Zählzettel", "Papier", "Beladeliste", "abgleichen"] },
  { key: "fachplaene", title: "Fachpläne", href: "/verwaltung/fachplaene", ikon: "fachplaene", unter: "fahrzeuge", stichworte: ["Lage", "Laufweg", "Seite", "Grundriss"] },

  { key: "artikel", title: "Artikel", menueTitel: "Lager", href: "/verwaltung/artikel", ikon: "bundlager", stichworte: ["Material"] },
  { key: "verfall", title: "Verfall", href: "/verwaltung/verfall", ikon: "verfall", unter: "artikel", stichworte: ["aussondern", "abgelaufen", "Ablaufdatum", "MHD", "Charge"] },
  { key: "bestellung", title: "Bestellung", href: "/verwaltung/bestellung", ikon: "bestellung", unter: "artikel", stichworte: ["nachbestellen", "Mindestbestand", "Bestellvorschlag"] },
  { key: "inventur", title: "Inventur", href: "/verwaltung/inventur", ikon: "inventur", unter: "artikel", stichworte: ["zählen", "Bestandsaufnahme"] },
  // DRK-314: die Kiste in der Halle ist ein Lagerort, kein Fahrzeug; abgelegt wird auf `/helfer/box`.
  { key: "entnahmebox", title: "Entnahmebox", href: "/verwaltung/entnahmebox", ikon: "entnahmebox", unter: "artikel", stichworte: ["Box", "Kiste"] },
  // IDA-450: das zweite Lager, aus dem die Bund-KTWs nachgefüllt werden.
  { key: "bundlager", title: "Bund-Lager", href: "/verwaltung/bundlager", ikon: "bundlager", unter: "artikel", stichworte: ["Bund", "KTW", "Katastrophenschutz", "umbuchen"] },
  { key: "entnahme", title: "Entnahme", href: "/helfer", ikon: "entnahme", unter: "artikel", stichworte: ["Ausgabe", "herausnehmen"] },
  { key: "auffuellen", title: "Auffüllen", href: "/auffuellen", ikon: "auffuellen", unter: "artikel", stichworte: ["Wareneingang", "Lieferung", "Nachschub", "einlagern", "einbuchen"] },

  { key: "geraete", title: "Geräte", href: "/verwaltung/geraete", ikon: "geraete", stichworte: ["MTK", "Medizingerät", "Medizinprodukt"] },
  { key: "sauerstoff", title: "Sauerstoff", href: "/verwaltung/sauerstoff", ikon: "sauerstoff", unter: "geraete", stichworte: ["O2", "Flasche", "Fülldruck"] },
  { key: "bz", title: "Blutzucker", href: "/verwaltung/bz", ikon: "bz", unter: "geraete", stichworte: ["BZ-Kontrolle", "BZ-Gerät", "prüfen"] },

  { key: "journal", title: "Buchungen", menueTitel: "Verlauf", href: "/verwaltung/journal", ikon: "journal", stichworte: ["Journal"] },
  { key: "checks", title: "Checks", href: "/verwaltung/checks", ikon: "checks", unter: "journal", stichworte: ["Durchgeführte Checks", "Fahrzeugcheck", "Prüfprotokoll"] },
  { key: "maengel", title: "Mängel", href: "/verwaltung/maengel", ikon: "maengel", unter: "journal", stichworte: ["defekt", "Schaden", "Meldung"] },
  { key: "inventuren", title: "Inventuren", href: "/verwaltung/inventur/verlauf", ikon: "inventur", unter: "journal", stichworte: ["Inventurverlauf", "Differenzen"] },
  { key: "verbrauch", title: "Verbrauch", href: "/verwaltung/verbrauch", ikon: "verbrauch", unter: "journal", stichworte: ["Einsatz", "Fehlmenge", "verbraucht"] },
  { key: "statistik", title: "Statistik", href: "/verwaltung/statistik", ikon: "statistik", unter: "journal", stichworte: ["Auswertung", "Monate"] },

  { key: "lagerorte", title: "Schränke", menueTitel: "Einrichten", href: "/verwaltung/lagerorte", ikon: "einstellungen", stichworte: ["Lagerorte", "Handlager", "Regal"] },
  // DRK-406: die Ortskarten vor den Artikeletiketten, weil mit ihren Codes der ganze Helfer-Weg anfängt.
  { key: "ortsetiketten", title: "Ortsetiketten", href: "/verwaltung/ortsetiketten", ikon: "ortsetiketten", unter: "lagerorte", stichworte: ["QR-Karte", "Ortskarte"] },
  { key: "etiketten", title: "Artikeletiketten", href: "/verwaltung/etiketten", ikon: "etiketten", unter: "lagerorte", stichworte: ["Barcode", "Aufkleber"] },
  { key: "tokens", title: "Codes", href: "/verwaltung/tokens", ikon: "tokens", unter: "lagerorte", stichworte: ["Zugangscodes", "Kärtchen", "Token"] },
  { key: "import", title: "Import", href: "/verwaltung/import", ikon: "import", unter: "lagerorte", stichworte: ["CSV", "Excel", "hochladen"] },
];

/** Seiten eines Bereichs, die als Knopf oder Menüpunkt erreichbar sind statt als Reiter (Kopf dieser Datei). Das Lager hat seinen eigenen Kopf, `LagerKopf.tsx`. */
export const OHNE_REITER: readonly string[] = ["pruefen", "zaehlung", "fachplaene", "entnahme", "auffuellen", "verfall", "bestellung", "inventur", "entnahmebox", "bundlager"];

/** Die Reiter eines Bereichs; einer allein ist keine Auswahl. */
export function bereichsreiter(bereich: string): SuiteNavItem[] {
  const seiten = seitenDesBereichs(LAGERBUCH_NAV, bereich).filter((e) => !OHNE_REITER.includes(e.key));
  return seiten.length > 1 ? seiten : [];
}
