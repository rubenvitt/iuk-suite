"use client";

/**
 * DIE TABELLE DER SUITE — ein dünner Mantel über antds `Table`, der die
 * Vorgaben hält, die bisher in 44 Tabellen einzeln abgeschrieben wurden.
 *
 * WARUM SIE NACH `core` DURFTE: nicht als Vorrat für künftigen Bedarf, sondern
 * gegen eine bereits eingetretene Verdopplung. `pagination={false}` stand in 44
 * Dateien, `scroll={{ x: "max-content" }}` in 41, und der Spaltenkopf-Kicker aus
 * `docs/design/README.md` in über 200 Spalten als handgeschriebenes
 * `<span style={…}>`. Jede dieser Stellen konnte ihn vergessen, und keine merkte
 * es — genau der Maßstab, den `CLAUDE.md` für `core` setzt.
 *
 * WAS SIE NICHT TUT: sie erfindet keine eigene Tabelle und versteckt antd nicht.
 * Alle antd-Eigenschaften gehen unverändert durch; die Komponente setzt nur
 * Vorgaben, die jeder Aufrufer überschreiben kann.
 *
 * ⚠️ SIE IST EINE CLIENT-KOMPONENTE, und das ist keine Bequemlichkeit: antds
 * `Table` ist selbst eine, und ein `columns[].render`, das in einer Server
 * Component entstünde, ließe sich gar nicht über die RSC-Grenze reichen
 * (Falle 9). Wer sie benutzt, definiert seine Spalten im Client.
 */

import { useEffect, useMemo } from "react";
import { Table, type TableProps } from "antd";
import { SCHRIFT } from "../theme/schrift";
import { scrollMasse, type MassSpalte, type Scrollmass } from "./masse";
import { angezeigteAnzahl, type AnzeigeSpalte } from "./angezeigt";
import { RollenAnbieter, mitRollen, mitZeilenindex } from "./rollen";
import { mitGrossenKreuzchen } from "./auswahl";
import { AKTIONS_SCHLUESSEL } from "./aktionsspalte";
import { PFEIL_BREITE, mitZeilenklick, pfeilspalte } from "./zeilenziel";

export type DatentabelleProps<T> = Omit<TableProps<T>, "pagination" | "virtual" | "scroll"> & {
  /**
   * Höhe des Scrollbereichs in Pixeln. Gesetzt heißt: virtuell scrollen.
   *
   * ⚠️ JEDE Spalte braucht dann eine numerische `width`. Fehlt eine, bleibt die
   * Tabelle gewöhnlich und sagt es in der Entwicklungskonsole — statt still auf
   * ein Pixel Breite zusammenzufallen. Warum: siehe `masse.ts`.
   */
  virtuell?: number | false;
  /**
   * Ab wie vielen Zeilen tatsächlich virtualisiert wird. Vorgabe
   * `VIRTUELL_AB_ZEILEN`. Darunter kostet Virtualisierung mehr, als sie spart —
   * und sie macht die Tabelle in jsdom zeilenlos, also für jeden DOM-Test
   * blind. Begründung im Kopf von `masse.ts`.
   */
  virtuellAbZeilen?: number;
  /**
   * Nur für den Ausnahmefall einer Tabelle, die tatsächlich blättern soll.
   * Vorgabe ist `false`: die Suite scrollt durchgängig, statt zu blättern — und
   * ein Blätterwerk ändert stillschweigend, was ein Export bedeutet („alles, was
   * ich sehe" wird zu „die erste Seite").
   */
  blaettern?: TableProps<T>["pagination"];
  /**
   * Eigene Scrollmaße. Ohne Angabe `{ x: "max-content" }`, bei `virtuell`
   * gerechnet.
   *
   * ⚠️ `false` SCHALTET DIE VORGABE AB — für die Tabelle, die unter 768px
   * ohnehin ausgeblendet wird und deren Spalten `ellipsis` tragen (Vorbild
   * `feedback/_ui/Verlauf.tsx`). Dort schadet `max-content` messbar: die
   * Tabelle bekommt einen eigenen Scrollcontainer, und die Spalte, deren
   * Aufgabe das Abschneiden ist, wächst stattdessen mit ihrem längsten Wert.
   */
  scroll?: Scrollmass | false;
  /**
   * Ein Klick irgendwo in die Zeile öffnet ihren Eintrag, rechts steht ein Pfeil (`zeilenziel.tsx`). Voraussetzung:
   * der erste Link oder Knopf jeder Zeile führt dorthin.
   */
  zeileOeffnet?: boolean;
  /**
   * Der Name der Tabelle für Hilfstechnik.
   *
   * ⚠️ ER STEHT HIER AUSDRÜCKLICH IM TYP, obwohl antds `TableProps` ihn nicht
   * kennt — und beides zusammen ist der Grund: TypeScript prüft ein
   * JSX-Attribut MIT BINDESTRICH überhaupt nicht gegen den Props-Typ, es kam
   * also bisher ungeprüft durch. Die `Datentabelle` entscheidet inzwischen, an
   * welchem Knoten er landet (s. unten), und eine Entscheidung über einen Wert,
   * den der Typ nicht kennt, ist eine, die beim nächsten Umbau still verloren
   * geht.
   */
  "aria-label"?: string;
};

/**
 * Spaltenköpfe tragen die Kicker-Rolle über `columns[].title`, nie über CSS
 * gegen `.ant-table-thead` (`docs/design/README.md`: das kostete eine
 * Spezifitätserhöhung UND eine Kopplung an einen antd-internen Klassennamen,
 * die ein Major still bricht).
 *
 * ⚠️ NUR ZEICHENKETTEN WERDEN EINGEWICKELT. Ein `title`, der schon ein ReactNode
 * ist, kommt unverändert durch — sonst läge der Kicker doppelt und die Laufweite
 * verdoppelte sich. Für den Aufrufer heißt das: `title: "Artikel"` genügt, und
 * die Regel gilt mechanisch statt aus Disziplin.
 */
function mitKicker<T>(spalten: TableProps<T>["columns"]): TableProps<T>["columns"] {
  if (!spalten) return spalten;
  return spalten.map((spalte) => {
    if (typeof spalte.title !== "string") return spalte;
    return {
      ...spalte,
      // `data-rolle` ist der GRIFF FUER PLAYWRIGHT. Ohne ihn muss ein Test die
      // Kicker-Rolle ueber `columnheader → span` suchen, und das ist mehrdeutig,
      // sobald die Spalte einen Sortierer oder Filter traegt: antd legt dann
      // `.ant-table-column-title` und die Pfeil-Spans daneben, und der Test
      // reisst mit „strict mode violation" an einer Stelle, die mit dem
      // geprueften Stil nichts zu tun hat (gemessen in CI-Lauf 34896110367,
      // `e2e/suite-audit.spec.ts`).
      title: (
        <span data-rolle="spaltenkopf" style={SCHRIFT.kicker}>{spalte.title}</span>
      ),
    };
  });
}

/**
 * DIE AKTIONSSPALTE STEHT RECHTS FEST (IDA-393). Eine Spalte mit dem Schlüssel `aktion` oder
 * `aktionen` bleibt beim waagerechten Scrollen am rechten Rand stehen, und antd zeichnet an
 * ihrer Kante einen Schatten — der einzige sichtbare Hinweis, dass die Zeile weitergeht.
 *
 * ⚠️ NUR MIT `scroll`. Ohne Scrollcontainer gibt es nichts, an dem sie haften könnte; und
 * `fixed` schaltet rc-table bei `scroll.x: "max-content"` NICHT auf `table-layout: fixed`
 * (`Table.js`, `mergedTableLayout`: `fixColumn` → `max-content` ? `auto`), das Desktop-Bild der
 * übrigen Spalten bleibt also, wie es war. Wer `fixed` selbst setzt, behält seinen Wert.
 */
function mitFesterAktion<T>(
  spalten: TableProps<T>["columns"],
  scrollt: boolean,
): TableProps<T>["columns"] {
  if (!spalten || !scrollt) return spalten;
  return spalten.map((spalte) => {
    if (spalte.fixed !== undefined || !AKTIONS_SCHLUESSEL.includes(String(spalte.key ?? ""))) return spalte;
    return { ...spalte, fixed: "right" as const };
  });
}

export function Datentabelle<T extends object>({
  virtuell = false,
  virtuellAbZeilen,
  blaettern = false,
  columns,
  scroll,
  components,
  onRow,
  zeileOeffnet = false,
  "aria-label": beschriftung,
  ...rest
}: DatentabelleProps<T>) {

  /**
   * ⚠️ DIE AUSWAHLSPALTE STEHT NICHT IN `columns`. antd fügt sie aus
   * `rowSelection` selbst hinzu; ohne ihre Breite wäre die gerechnete
   * Gesamtbreite um genau diese Spalte zu schmal und die letzte echte Spalte
   * geriete unter den waagerechten Rand. Die Vorgabe setzt `mitGrossenKreuzchen`
   * (`AUSWAHL_SPALTENBREITE`, Platz für die 44px-Trefferfläche), überschreibbar
   * über `rowSelection.columnWidth`.
   */
  const auswahl = useMemo(() => mitGrossenKreuzchen(rest.rowSelection), [rest.rowSelection]);
  const auswahlBreite = useMemo(() => {
    if (!auswahl) return 0;
    return typeof auswahl.columnWidth === "number" ? auswahl.columnWidth : 32;
  }, [auswahl]);

  /**
   * ⚠️ DIE AUFKLAPPSPALTE IST DIE ZWEITE, DIE NICHT IN `columns` STEHT — und
   * anders als die Auswahlspalte hat sie KEINE Vorgabe, auf die man
   * zurückfallen könnte. rc-table setzt dort schlicht
   * `width: expandable.columnWidth` (`hooks/useColumns/index.js`); fehlt die
   * Angabe, bleibt die Breite dem Stylesheet überlassen, und diese Rechnung
   * sähe sie nicht. Eine 0 einzusetzen wäre die stillere und schlechtere
   * Antwort: die Summe läge um eine ganze Spalte daneben, und im virtuellen
   * Modus (`table-layout: fixed`) geriete die letzte Spalte unter den
   * waagerechten Rand. `null` heißt deshalb „unbekannt", und `scrollMasse`
   * schaltet die Virtualisierung dann lieber ab — dieselbe Entscheidung wie
   * bei einer `columns`-Spalte ohne `width`.
   */
  const aufklappBreite = useMemo<number | null>(() => {
    const aufklappen = rest.expandable;
    if (!aufklappen) return 0;
    return typeof aufklappen.columnWidth === "number" ? aufklappen.columnWidth : null;
  }, [rest.expandable]);

  const zusatzBreite = aufklappBreite === null
    ? null
    : auswahlBreite + aufklappBreite + (zeileOeffnet ? PFEIL_BREITE : 0);

  const zeilenAnzahl = rest.dataSource?.length ?? 0;

  const masse = useMemo(
    () => scrollMasse(
      columns as readonly MassSpalte[] | undefined,
      virtuell,
      scroll,
      zusatzBreite,
      { anzahl: zeilenAnzahl, ab: virtuellAbZeilen },
    ),
    [columns, virtuell, scroll, zusatzBreite, zeilenAnzahl, virtuellAbZeilen],
  );

  const spalten = useMemo(
    () => {
      const fertig = mitFesterAktion(mitKicker(columns), masse.scroll !== undefined);
      return zeileOeffnet && fertig ? [...fertig, pfeilspalte<T>(masse.scroll !== undefined)] : fertig;
    },
    [columns, masse.scroll, zeileOeffnet],
  );

  // Kein Wurf: eine Tabelle, die gewöhnlich scrollt, ist langsam — eine, die auf
  // ein Pixel zusammenfällt, ist kaputt. Laut ist besser als still, aber nicht
  // um den Preis einer weißen Seite.
  useEffect(() => {
    if (masse.hinweis && process.env.NODE_ENV !== "production") {
      console.warn(`[Datentabelle] ${masse.hinweis}`);
    }
  }, [masse.hinweis]);

  /**
   * DIE TABELLEN-SEMANTIK, DIE DIE VIRTUALISIERUNG KOSTET — nachgerüstet
   * (DRK-336). Begründung und Grenzen stehen in `rollen.tsx`; hier steht nur,
   * dass beides an DERSELBEN Bedingung hängt wie die Virtualisierung selbst.
   */
  const einbau = useMemo(
    () => mitRollen<T>(components, masse.virtuellAktiv),
    [components, masse.virtuellAktiv],
  );
  const zeilenProps = useMemo(
    () => mitZeilenindex<T>(zeileOeffnet ? mitZeilenklick<T>(onRow) : onRow, einbau.gesetzt),
    [onRow, einbau.gesetzt, zeileOeffnet],
  );
  /**
   * ⚠️ `aria-rowcount` IST NICHT `dataSource.length`, UND DER UNTERSCHIED IST
   * GENAU DIE ZAHL, DIE JEMAND HÖRT. antd filtert die Datenquelle NACH uns noch
   * einmal — über `filteredValue`/`onFilter` der Spalten. Eine Liste von 800
   * Artikeln, die ein Spaltenfilter auf 20 zusammenzieht, käme hier als 800
   * an, während `aria-rowindex` nur bis 20 zählt: eine Vorleseanwendung meldete
   * „Zeile 3 von 800" an einer Tabelle mit zwanzig Zeilen, und ein leerer
   * Filter behauptete hunderte Zeilen, wo keine steht.
   *
   * ⚠️ `null` HEISST „NICHT ZU WISSEN", nicht „null Zeilen" — dann filtert eine
   * Spalte UNGESTEUERT und antd führt den Stand allein. `-1` ist die Angabe,
   * die ARIA dafür vorsieht; „unbekannt viele" ist eine ehrliche Auskunft, eine
   * zu große Zahl ist es nicht.
   */
  const angezeigt = useMemo(
    () => angezeigteAnzahl(
      rest.dataSource as readonly T[] | undefined,
      columns as readonly AnzeigeSpalte<T>[] | undefined,
    ),
    [rest.dataSource, columns],
  );
  /**
   * ⚠️ EINGEHÄNGT IST NICHT GERENDERT, und die Lücke dazwischen ist genau ein
   * Fall: die LEERE Tabelle. Zieht ein Spaltenfilter eine noch virtualisierte
   * Quelle auf null Zeilen zusammen, baut rc-table sein virtuelles Raster gar
   * nicht erst (`VirtualTable/index.js`: `body: data?.length ? renderBody :
   * undefined`) — es gibt dann kein Element, das `role="table"` und den Namen
   * tragen könnte. `einbau.gesetzt` sagt nur, dass die Bauteile KONFIGURIERT
   * sind; ob eines davon je gerendert wird, entscheidet die Zeilenzahl.
   *
   * ⚠️ `null` ZÄHLT HIER NICHT ALS „MEHR ALS NULL". Ist die Zahl unbekannt,
   * könnte sie null sein — dann bliebe der Name nirgends. Er bleibt deshalb, wo
   * antd ihn hinhängt: am Kopf. Das ist derselbe Zustand wie an jeder nicht
   * virtualisierten Tabelle mit fixem Kopf, also Gleichstand statt Verlust.
   */
  const rollenTragen = einbau.gesetzt && typeof angezeigt === "number" && angezeigt > 0;
  const rollenwerte = useMemo(
    () => ({ beschriftung, zeilen: angezeigt ?? -1 }),
    [beschriftung, angezeigt],
  );

  return (
    <RollenAnbieter value={rollenwerte}>
      <Table<T>
        {...rest}
        rowSelection={auswahl}
        /**
         * ⚠️ DIE BESCHRIFTUNG WANDERT MIT DER VIRTUALISIERUNG AN EINEN ANDEREN
         * KNOTEN, und sie darf nicht an beiden stehen. antd hängt `aria-*` an
         * die Tabelle des KOPFES (`InternalTable.js:41`, `HeaderTable`) — bei
         * fixem Kopf also an das Element mit den Spaltenköpfen und ohne eine
         * einzige Datenzeile. Virtuell trägt den Namen der Körper, weil dort
         * die Zeilen stehen; bliebe er zusätzlich am Kopf, träfe eine
         * Vorleseanwendung ZWEI gleich benannte Tabellen nebeneinander.
         *
         * ⚠️ DIE BEDINGUNG IST `rollenTragen`, NICHT `virtuellAktiv` — die
         * Begründung steht oben bei seiner Berechnung. Kurz: der Name darf nur
         * dort weg, wo ein anderes Element ihn auffängt. Das schließt zwei
         * Fälle ein: einen Körper, den der Aufrufer selbst baut, und eine
         * Tabelle, die gerade keine Zeile zeigt.
         */
        aria-label={rollenTragen ? undefined : beschriftung}
        components={einbau.bauteile}
        onRow={zeilenProps}
        columns={spalten}
        pagination={blaettern}
        scroll={masse.scroll}
        virtual={masse.virtuellAktiv}
      />
    </RollenAnbieter>
  );
}
