import type { Icons8Name } from "@/core/ikonen/katalog";

/**
 * Die Datenformen der Suite-Kopfzeile. Eigene Datei, weil `launcherEintraege.ts`
 * (Server) und `SuiteNav.tsx` (Client) beide darauf zugreifen — laege der Typ
 * in der Client-Komponente, zoege der Server-Import sie mit ins Bundle.
 */

/**
 * Schluessel eines Navigationszeichens. STRING-UNION, keine Ableitung aus der
 * Komponentenmap (`navIkonen.tsx`) — diese Datei wird von Server Components
 * gelesen (`m/lagerbuch/_lib/nav.ts`), und ein Wert-Import aus einem
 * "use client"-Modul kaeme dort als Client-Referenz an: Falle 6, HTTP 500 fuer
 * jede Seite mit Navigation, unsichtbar fuer typecheck, build und Vitest.
 * `navIkonen.test.tsx` haelt diese Datei quelltextlich frei von jedem
 * Zeichen-Paket-Import (das Paket, das `navIkonen.tsx` fuer die Komponenten
 * nutzt, steht absichtlich nicht einmal namentlich in diesem Kommentar).
 */
export type NavIkonName =
  | "uebersicht" | "artikel" | "verfall" | "fahrzeuge" | "vorlagen" | "checks"
  | "taschen" | "bz" | "sauerstoff" | "geraete" | "bestellung" | "inventur" | "journal"
  | "tokens" | "etiketten" | "import" | "ausleihen" | "update" | "versionen"
  // Drei Zeichen fuer die Verwaltung des Moduls `uav` (Drohnentraining). Keiner der
  // achtzehn Namen darueber traegt die Sache: es gibt keinen fuer Personen, keinen fuer
  // einen Uebungskatalog und keinen fuer die Trainingsansicht selbst. Ein geliehener
  // Name waere schlimmer als ein neuer — `versionen` (PiListNumbers) sieht einem
  // Aufgabenkatalog aehnlich und hiesse an dieser Stelle etwas anderes, und der naechste
  // Leser haette einen falschen Begriff statt eines fehlenden. Dieselbe Begruendung und
  // dasselbe Vorgehen wie bei den drei Zeichen, die `radio` mitgebracht hat.
  | "teilnehmer" | "katalog" | "training"
  // DRK-297: die Schraenke des Handlagers. KEIN geliehener Name — `artikel`
  // (PiPackage) meint das Material, nicht den Ort, an dem es liegt, und
  // `fahrzeuge` ist der andere Lagerorttyp. Dieselbe Begruendung wie bei den
  // Zeichen, die `radio` und `uav` mitgebracht haben.
  | "lagerorte"
  // DRK-305: der Weg in die Entnahmeflaeche des Helfer-Asts. KEIN geliehener
  // Name — `artikel` (PiPackage) meint das Material, `lagerorte` (PiLockers) den
  // Ort, an dem es liegt; keiner von beiden traegt die HANDLUNG, Material
  // herauszunehmen. `ausleihen` (PiArrowsLeftRight) heisst in `radio` etwas
  // anderes und gaebe dem naechsten Leser einen falschen Begriff.
  //
  // `pruefen` ist die HANDLUNG, `checks` (PiCheckSquare) die Historie der
  // abgeschlossenen Pruefungen — zwei Nav-Eintraege im selben Abschnitt, und ein
  // geteiltes Zeichen machte sie in der Seitenleiste ununterscheidbar. Die
  // Bauform von `baukasten` (zwei Eintraege, ein Zeichen) traegt hier NICHT:
  // dort stehen die beiden Eintraege in verschiedenen Abschnitten.
  // DRK-313: das Auffuellen des Handlagers. Es steht direkt UNTER „Entnahme"
  // in derselben Seitenleiste und ist die Gegenrichtung — genau deshalb KEIN
  // geteiltes Zeichen: zwei benachbarte Eintraege mit demselben Bild sind in
  // der Leiste nicht zu unterscheiden, und hier entschiede das darueber, ob
  // Material ins Lager kommt oder es verlaesst. `PiHandArrowUp` ist die
  // Spiegelung von `entnahme` (`PiHandArrowDown`) und traegt die Richtung als
  // Bild.
  | "entnahme" | "auffuellen" | "pruefen"
  // DRK-312: das A7-Etikett je Handlager bzw. Einheit. KEIN geliehener Name,
  // und der Grund steht zwei Absaetze weiter oben schon ausgeschrieben:
  // `etiketten` (PiQrCode) traegt den Nav-Eintrag daneben, und die beiden
  // stehen im SELBEN Abschnitt („Einrichtung") — ein geteiltes Zeichen machte
  // sie in der Seitenleiste ununterscheidbar. Die Bauform von `baukasten`
  // (zwei Eintraege, ein Zeichen) traegt hier also genauso wenig wie bei
  // `checks`/`pruefen`. PiMapPinArea meint den ORT, den das Etikett benennt —
  // `lagerorte` (PiLockers) meint die Schraenke darin und waere eine andere
  // Aussage.
  | "ortsetiketten"
  // DRK-314: die Entnahmebox — die Kiste, in die Helfende legen, was sie von
  // einer Einheit heruntergenommen haben. KEIN geliehener Name: `lagerorte`
  // (PiLockers) meint die Schraenke des Handlagers, und die Box haengt
  // ausdruecklich NEBEN dem Handlager, nicht darin; `artikel` (PiPackage) meint
  // das Material, nicht den Ort; `entnahme` (PiHandArrowDown) ist die
  // Gegenrichtung — Material aus dem Regal nehmen. Die beiden stuenden
  // ueberdies im selben Modul, und ein geteiltes Zeichen machte sie in der
  // Seitenleiste ununterscheidbar.
  | "entnahmebox"
  // DRK-471: die Verwaltung des Einsatzbuchs. KEIN geliehener Name — `fahrzeuge`
  // (PiTruck) meint im lagerbuch einen Lagerort, und die Stammdaten tragen neben
  // Fahrzeugen auch Personal und Alarmstichworte; `update` (PiArrowsClockwise)
  // heißt in radio die Gerätesoftware. Ein geliehener Name gäbe dem nächsten
  // Leser einen falschen Begriff statt eines fehlenden.
  | "stammdaten" | "einstellungen"
  // DRK-471 (Stufe 3): der Reader, der eine Exportdatei im Browser öffnet. KEIN
  // geliehener Name — `import` (PiUploadSimple) hieße „hochladen“, und genau das tut
  // der Reader nicht; `journal` (PiClockCounterClockwise) meint eine Historie. Das
  // offene Buch mit Text trägt das Lesen.
  | "reader"
  // DRK-471 (Stufe 5): die Verwaltung des Einsatzbuch-Rechners (Widerruf, Test-Rechner,
  // Schlüsselfreigaben). KEIN geliehener Name — `stammdaten` (PiAddressBook) meint Fahrzeuge,
  // Personal und Stichworte, `einstellungen` (PiGearSix) die Fristen der Suite; keiner der
  // beiden trägt das physische Gerät, um das es hier geht. Ein geliehener Name gäbe dem
  // nächsten Leser einen falschen Begriff statt eines fehlenden.
  | "rechner"
  // IDA-261: die Verbrauchsstatistik des Lagerbuchs. KEIN geliehener Name — `journal`
  // (history) meint die einzelnen Buchungen, `uebersicht` (apps) den Tagesstand; die
  // Statistik verdichtet Monate zu Diagrammen und braucht ein eigenes Bild dafür.
  | "statistik"
  // IDA-479: der Verbrauch des Lagerbuchs im frei gewählten Zeitraum. KEIN geliehener Name —
  // `statistik` (bar-chart) meint Monatsdiagramme, `entnahme` (receive) die Handlung am Regal;
  // die Liste zeigt, was aus der Kiste weggegangen ist: die offene Schachtel.
  | "verbrauch"
  // IDA-298: die gemeldeten Mängel des Lagerbuchs. KEIN geliehener Name — `checks` meint die
  // Prüfung einer Einheit, `pruefen` ihre Durchführung; ein Mangel ist eine Meldung, die jemand
  // beheben muss. Der Schraubenschlüssel trägt das Beheben.
  | "maengel"
  // IDA-320: die Leitung der Gemeinschaft. KEINE geliehenen Namen — `journal` (history) meint
  // vergangene Buchungen, `kalender` die kommenden Termine; `events` sind Termine mit Datum,
  // `projekte` laufen über Wochen ohne festen Tag (die Mappe trägt das Sammeln von Aufgaben).
  // Für die Vermietung der Bar: `belegung` (Uhr: wann ist der Raum vergeben), `anfragen`
  // (Eingang: was wartet auf eine Entscheidung), `sperrzeiten` (Verbot: hier geht nichts),
  // `mietvertrag` (Dokument: die Vertragsvorlage, IDA-343).
  | "kalender" | "events" | "projekte" | "belegung" | "anfragen" | "sperrzeiten" | "mietvertrag"
  // Haarlinie Etappe 3: die Kommunikationspläne. KEINE geliehenen Namen — `vorlagen` (layout) meint im
  // lagerbuch Checklisten-Vorlagen, `journal` (history) eine Buchungshistorie; ein Plan ist ein Baum aus
  // Stellen (das Zeichen des Moduls), das Archiv die abgelegten Pläne, die Bibliothek die Stammstellen.
  | "plaene" | "archiv" | "bibliothek"
  // IDA-391: die Portal-Navigation. Geliehen, wo die Bedeutung trägt: Übersicht `uebersicht`,
  // „Was steht an" `kalender` (kommende Termine), Verwaltung `einstellungen`, Audit-Log `journal`
  // (Historie). Neu, weil kein Name die Sache trägt: `suche`, `neuigkeiten` (Megafon: Bekanntmachung),
  // `serverwartung` (der Server, nicht `rechner` — das ist das Gerät der Einsatzstelle) und `rechte`
  // (Schlüssel: Zugang; `tokens` meint im lagerbuch Zugangscodes und gäbe einen falschen Begriff).
  | "suche" | "neuigkeiten" | "serverwartung" | "rechte"
  // IDA-441: die Fachpläne des Lagerbuchs (welches Fach wo am Fahrzeug liegt). KEIN geliehener
  // Name — `vorlagen` (layout) meint die Soll-Bestückung, `lagerorte` (lockers) die Schränke des
  // Handlagers, und beide stehen in derselben Seitenleiste. Die Spalten tragen Fächer nebeneinander.
  | "fachplaene"
  // IDA-450: das Bund-Lager — ein zweites Lager neben dem Handlager, aus dem die Bund-KTWs versorgt
  // werden. KEIN geliehener Name — `lagerorte` (lockers) meint die Schränke, `entnahmebox` (inbox) die
  // Kiste, und alle drei stehen im selben Abschnitt „Bestand". Die Halle trägt das ganze Lager.
  | "bundlager"
  // IDA-485: „Zählung erfassen" — der Zählzettel vom Papier. KEIN geliehener Name: `inventur`
  // (clipboard) zählt das Lager, `pruefen` (edit-note) ist der Check am Fahrzeug. Das Blatt trägt es.
  | "zaehlung";

/**
 * Ein Eintrag der EINEN Einstiegsliste — Suite-Modul oder externer Dienst.
 * Beide Icon-Felder sind optional; der Umschalter fällt in dieser Reihenfolge
 * zurück: `iconUrl` → Icons8-Zeichen `icon` → neutrales Link-Icon. Ein Union-Typ zwänge
 * jede Aufrufstelle zu einer Fallunterscheidung, die genau diesen Rückfall
 * nachbaut.
 */
export interface LauncherEintrag {
  /** Eindeutig über beide Quellen: Module tragen ihren Registry-Key, Dienste `dienst:<id>`. */
  key: string;
  title: string;
  beschreibung?: string;
  /** Schlüssel des Icons8-Katalogs (`core/ikonen`) — nur Suite-Module. */
  icon?: Icons8Name;
  /** Bild-URL — nur externe Dienste. */
  iconUrl?: string | null;
  /**
   * App-Icon des Moduls (`core/favicon`, `appIconFuerKachel`) — nur Suite-Module,
   * und nur die Portal-Kachel zeigt es; der Umschalter bleibt bei `icon`.
   */
  appIconUrl?: string;
  href: string;
  abschnitt: string;
  /** Öffnet in neuem Tab (`services.openInNewTab`). */
  extern: boolean;
  /** Modulversion (`core/version`, `modulVersion`) — nur der Haupteintrag eines Suite-Moduls. */
  version?: string;
  /** Fachlicher Bereich eines Suite-Moduls (`bereichFuer` in `core/registry`); Dienste ordnen nach `abschnitt`. */
  bereich?: string;
}

/**
 * Ein Eintrag der modul-internen Navigation. Module uebergeben das optional an
 * `Shell`; wer nichts uebergibt, bekommt genau das Bild von vorher.
 */
export interface SuiteNavItem {
  key: string;
  title: string;
  href: string;
  /** Optional. Aufgeloest in SuiteNav — hier steht NIE eine Komponente. */
  ikon?: NavIkonName;
  /**
   * Überschrift, unter der dieser Eintrag steht. FEHLT SIE ÜBERALL, bleibt es
   * die Zeile von heute — Portal, Feedback und Dateien ändern sich damit um
   * null Zeilen.
   *
   * Ein OPTIONALES FELD und bewusst keine verschachtelte Struktur
   * (`{ titel, items[] }`): die hätte `aktiverEintrag` flach machen lassen, was
   * der Aufrufer schachtelt, dem Drawer einen zweiten Zweig gegeben und die
   * Quelltext-Zusicherung in `lagerbuch/_ui/VerwaltungsRahmen.test.tsx:303`
   * gebrochen (`typ: "SuiteNavItem[]"`). So bleibt die Liste flach und
   * Gruppierung reine Darstellung.
   */
  abschnitt?: string;
  /**
   * Dieser Eintrag nimmt die Seiten des Moduls auf, die zu KEINEM Eintrag
   * gehoeren — markiert als Abschnitt (`aria-current="true"`). Nur setzen, wo
   * das fachlich stimmt: an einer Liste, deren Detailseiten anderswo liegen
   * (QR-Generator -> `/wifi`, Plaene -> `/p/<id>`), nie an einer „Übersicht",
   * sonst steht sie auf dem Profil oder dem Etikettendruck hervorgehoben
   * (IDA-392). Ohne das Feld markiert eine solche Seite nichts. Regel:
   * `aktiverEintrag` in `SuiteNav.tsx`.
   */
  auffang?: boolean;
  /**
   * Weitere Wörter, unter denen „Springen zu" (`befehle.ts`) diesen Eintrag
   * findet — die Begriffe, die jemand sucht, bevor er die Beschriftung kennt
   * (IDA-380: „Wareneingang" → „Auffüllen"). Nie sichtbar; wer nichts
   * übergibt, bekommt genau die Suche von vorher.
   */
  stichworte?: string[];
  /**
   * `key` des Bereichs, unter dem diese Seite liegt (IDA-538). Das Menü zeigt sie dann nicht selbst:
   * sie steht in den Reitern des Bereichs, und „Springen zu" findet sie weiter. Regeln: `navBereiche.ts`.
   */
  unter?: string;
  /** Beschriftung im Menü, wenn der Bereich anders heißt als seine erste Seite („Lager" → „Artikel"). */
  menueTitel?: string;
}

/**
 * Ein Ziel INNERHALB eines Moduls, das „Springen zu" findet, ohne in der
 * Navigation zu stehen — ein Artikel, ein Fahrzeug (IDA-380). Das Modul baut
 * die Liste serverseitig und nach seinen eigenen Rechten (`Shell`,
 * Prop `sprungziele`); das Menü zeigt sie erst ab zwei getippten Zeichen.
 *
 * NUR SERIALISIERBARES (Falle 9): die Liste reist über die RSC-Grenze in den
 * Navigator.
 */
export interface Sprungziel {
  key: string;
  titel: string;
  /** Zweite Zeile, z. B. „Artikel" oder „Fahrzeug". */
  hinweis?: string;
  /** Pfad im Modul, äußere Form wie bei `SuiteNavItem.href`. */
  href: string;
  /** Weitere Suchwörter (Kennung, Kategorie), nie sichtbar. */
  stichworte?: string[];
}
