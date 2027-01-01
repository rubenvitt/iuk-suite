"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button, type TableProps } from "antd";
import {
  Datentabelle,
  nachText,
  nachZahl,
  Schmalkarten,
  TabellenVollhoehe,
  trifftWert,
  werteAlsFilter,
  type Filterwert,
  type FilterZustand,
} from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import { ampelTon, fmtVerfall } from "../../../_lib/format";
import {
  filterIstLeer,
  inventurSucheTrifft,
  inventurTrifft,
  type InventurFilter,
} from "../../../_lib/inventurFilter";
import { ZAEHLORT_ALLE, ZAEHLORT_PARAM, type ZaehlOrt } from "../../../_lib/inventurOrt";
import { kategorieOptionen } from "../../../_lib/kategorie";
import { HANDLAGER_ID, type LagerId } from "../../../_lib/konstanten";
import { naechsteCharge, type InventurZeile } from "../../../_lib/lesepfade/inventur";
import { SCHRIFT } from "../../../_lib/schrift";
import { Chip } from "../../../_ui/Chip";
import { Ikone } from "../../../_ui/ikonen";
import { useUrlFilter } from "../../../_ui/useUrlFilter";
import s from "../../../_ui/verwaltung.module.css";
import { Abschlussleiste } from "./Abschlussleiste";
import { InventurKarte } from "./InventurKarte";
import { AbweichungsZelle, ChargenZelle, IstZelle } from "./InventurZellen";
import { Schmalfilter } from "./Schmalfilter";
import { Zaehlleiste } from "./Zaehlleiste";
import type { ZaehlStand } from "./inventurZustand";
import { erzeugeZaehlspeicher } from "./zaehlspeicher";

/**
 * KATEGORIE UND FACH FILTERN IM SPALTENKOPF, UND ZWAR MIT DERSELBEN FUNKTION, DIE
 * ALLES ANDERE FRAGT (DRK-333).
 *
 * ⚠️ DAS IST DER PUNKT, AN DEM ZWEI PRAEDIKATE AUSEINANDERLAUFEN WUERDEN. antds
 * `onFilter` entscheidet, was in der Tabelle steht; `inventurTrifft` entscheidet,
 * was als „ausgeblendet, wird trotzdem gebucht" gezaehlt wird und was als Umfang
 * in den append-only Verlauf geht. Schriebe man beides einzeln hin, zeigte die
 * Tabelle eines Tages etwas anderes, als der Hinweis daneben behauptet — und der
 * Verlauf traege einen Umfang, der nie auf dem Schirm stand. Deshalb delegieren
 * die zwei `onFilter` hierher.
 *
 * ⚠️ UND DIE VERKNUEPFUNG STIMMT DAMIT AUCH: antd ruft `onFilter` je angekreuztem
 * Wert EINER Spalte einzeln und verodert (`useFilter/index.js`, `realKeys.some`),
 * verschiedene Spalten schneidet es — genau das tut `inventurTrifft` mit seinem
 * `includes` je Merkmal und den zwei Pruefungen nacheinander.
 */
function trifftKategorie(zeile: InventurZeile, wert: Filterwert): boolean {
  return inventurTrifft(zeile, { kategorien: [String(wert)], faecher: [] });
}

/**
 * ⚠️ JEDE SPALTE TRAEGT EINE ZAHL, UND ZWAR WEIL DIE TABELLE VIRTUELL SCROLLT
 * (DRK-421). `@rc-component/table` prueft `scroll.x` einer virtuellen Tabelle
 * auf `typeof === "number"` und setzt sie sonst STILL auf 1 — die Tabelle
 * fiele auf ein Pixel Breite zusammen (Falle 14). `core/tabelle/masse.ts`
 * rechnet die Summe aus diesen Zahlen und schaltet die Virtualisierung lieber
 * ab, als das zu liefern.
 *
 * ⚠️ DIE SUMME IST EINE ENTSCHEIDUNG UEBER DAS SCHREIBTISCH-BILD, nicht nur
 * eine Voraussetzung. Sobald `scroll.y` gesetzt ist, schaltet rc-table auf
 * `table-layout: fixed`: die Spalten stehen dann GENAU so breit, wie es hier
 * steht, und nicht mehr so breit wie ihr Inhalt.
 *
 * ⚠️ `ist` IST DIE BREITESTE, UND DAS IST KEINE GROSSZUEGIGKEIT. Dort stehen
 * drei Bedienelemente zu je 44px Mindesttapflaeche (Falle 4) nebeneinander,
 * im Chargenmodus zusaetzlich der Chip „je Charge". Zu schmal gerechnet
 * brechen sie um, und ein umgebrochener Stepper ist in einer Zeile mit fester
 * Hoehe abgeschnitten.
 *
 * ⚠️ `aufklappen` STEHT NICHT IN `columns` — antd fuegt die Spalte aus
 * `expandable` selbst hinzu, und ohne `columnWidth` kennt ihre Breite nur
 * antds Stylesheet. `Datentabelle` verlangt die Zahl deshalb ausdruecklich.
 *
 * ⚠️ IDA-237 — DIE REIHENFOLGE IST DIE DES ZAEHLENS, NICHT DIE DES STAMMS:
 * Artikel, Fach, erwarteter Bestand, Abweichung/„Stimmt", Ist — danach erst
 * MHD, Mindestbestand, Kategorie. Vorher stand der Stepper in der achten von
 * acht Spalten; auf einem Tablet (1024px, Seitenleiste offen, rund 750px
 * Inhalt) lagen Bestand, Abweichung und Ist rechts ausserhalb des Bildes,
 * gezaehlt wurde mit waagerechtem Scrollen je Zeile. Die ersten sechs Spalten
 * summieren sich jetzt auf 742 und passen dort hinein; was rechts davon
 * steht, liest man, bedient es aber nicht.
 *
 * IDA-393 — MHD UND MIN. SIND KEINE EIGENEN SPALTEN MEHR. Bei 1280px (984px
 * Inhalt) ragte die Tabelle 122px aus ihrem Rahmen; das naechste MHD steht
 * seither unter dem Artikelnamen, der Mindestbestand unter dem Bestand. Beide
 * Spalten hatten weder Filter noch Sortierer — es geht nichts verloren.
 */
const BREITE = {
  aufklappen: 60,
  artikel: 160,
  // Kicker, Sortierer und Filter im Kopf brauchen die 100 — mit 80 brach „Fach"
  // gemessen in zwei Zeilen um.
  fach: 100,
  bestand: 100,
  // „Stimmt" mit Haken und schmalerem Polster (`InventurZellen.tsx`) — 44px
  // hoch wie jedes Bedienelement (Falle 4).
  abweichung: 112,
  // ⚠️ 210 IST NACHGERECHNET: drei Bedienelemente (44 + 90 + 44) plus zwei
  // Abstaende sind 186, dazu das Zellenpolster. Zu schmal gerechnet bricht der
  // Stepper um, und in einer Zeile mit fester Hoehe ist das dann abgeschnitten.
  // Der Chip „je Charge" im Chargenmodus steht dann neben einem gesperrten
  // Stepper und darf umbrechen — dort wird in der aufgeklappten Zeile gezaehlt.
  ist: 210,
  kategorie: 140,
} as const;

export function InventurForm({ zeilen, ortId, orte, lagerId = HANDLAGER_ID }: {
  zeilen: InventurZeile[];
  /** `null` = ganzes Lager. Kommt aus der URL, nicht aus dieser Insel. */
  ortId: string | null;
  orte: ZaehlOrt[];
  /** IDA-453 — das gezaehlte Lager; `ortId` liegt darin. */
  lagerId?: LagerId;
}) {
  /**
   * DRK-421 — DER ZAEHLSTAND LIEGT NEBEN REACT, NICHT IN DIESEM BAUTEIL. Die
   * Begruendung mitsamt Messung steht im Kopf von `zaehlspeicher.ts`; kurz:
   * dieses Bauteil rendert die Tabelle, und was die Tabelle nichts angeht, darf
   * es nicht wecken. `useState` mit Erzeuger-Funktion ist der Weg zu genau
   * EINEM Speicher je Einstieg der Insel — ein `const` im Modul waere ein
   * Speicher fuer alle Zaehlorte gleichzeitig.
   */
  const [speicher] = useState(erzeugeZaehlspeicher);
  /**
   * ⚠️ GEMERKT WIRD DER ZUSTAND DER SPALTENKOEPFE, NIE DIE LISTE DARAUS (Falle 15).
   * `onChange` feuert nur bei Bedienung DER TABELLE; laedt die Seite daneben einen
   * neuen Serverstand, filtert antd zwar korrekt neu, meldet es aber nicht. Der
   * Hinweis „N Positionen sind ausgeblendet" und der Umfang im Verlauf haengen an
   * dieser Zahl — ein gemerkter Stand waere dort still veraltet.
   */
  const [spaltenFilter, setSpaltenFilter] = useState<FilterZustand>({});
  /**
   * IDA-237 — der ENTPRELLTE Suchbegriff. Das Feld selbst lebt in der
   * Zaehlleiste; hier kommt nur an, wonach gefiltert wird.
   */
  const [suche, setSuche] = useState("");
  const sucheJetzt = useRef("");
  /**
   * IDA-237 — „OFFEN" IST EIN SCHNAPPSCHUSS DES ZAEHLSTANDS, KEIN LAUFENDER
   * FILTER. `null` heisst „alle Zeilen".
   *
   * ⚠️ EIN LAUFENDER FILTER VERLOERE DIE ZEILE UNTER DEM FINGER: der erste
   * Tipp auf „+" macht sie erfasst, sie verschwindet, und der zweite Tipp
   * trifft die naechste Zeile — dieselbe Begruendung, aus der „Abweichung"
   * und „Ist" keinen Sortierer haben. Gemerkt wird deshalb der Stand beim
   * Einschalten; was danach erfasst wird, bleibt sichtbar (mit Haken), bis
   * die Auswahl neu getroffen oder die Suche geaendert wird.
   *
   * ⚠️ UND DAS FORMULAR HORCHT DAFUER NICHT AUF DEN STAND (DRK-421): es liest
   * ihn nur in dem Moment, in dem jemand umschaltet oder sucht. Der einzige
   * Horcher unten meldet sich allein beim LEEREN (Abschluss, Verwerfen) —
   * sonst blieben danach Zeilen ausgeblendet, die laengst wieder offen sind.
   */
  const [offenStand, setOffenStand] = useState<ZaehlStand | null>(null);
  /** Wohin die Suche nach Enter springt. Ein Objekt, damit ein zweites Enter wieder springt. */
  const [fokusZiel, setFokusZiel] = useState<{ id: string } | null>(null);
  /** Hoehe der festen Abschlussleiste — sie geht als `rand` an die Tabelle (Falle 16). */
  const [leistenHoehe, setLeistenHoehe] = useState(0);
  /**
   * Zwei Sperren, EINE Bedeutung fuer alles Bedienbare. `absendet` meldet die
   * Abschlussleiste herauf (dort liegt die Transition, weil dort der Kommentar
   * liegt), `wechseltOrt` entsteht hier.
   */
  const [absendet, setAbsendet] = useState(false);
  /**
   * DRK-337, P1-Befund von Codex — DER WETTLAUF ZWISCHEN AUSWAHL UND SERVER.
   *
   * `router.replace` STOESST die Navigation nur an. Bis die neue RSC-Antwort da
   * ist, steht hier weiter der ALTE Ort, stehen die alten Erwartungszahlen, und
   * `key` in `page.tsx` hat die Insel noch nicht neu aufgesetzt. Ohne diesen
   * Riegel koennte in genau diesem Fenster jemand einen Kommentar tippen, eine
   * Menge erfassen und abschicken — gebucht wuerde gegen den Schrank, den er
   * gerade verlassen hat. Dieselbe Fehlbuchung, gegen die das ganze Ticket
   * antritt, nur durch eine langsame Leitung statt durch einen Denkfehler.
   *
   * `useTransition` um `router.replace` ist der vorgesehene Weg: `isPending`
   * bleibt wahr, BIS die Navigation uebernommen hat.
   *
   * ⚠️ DAS ZEITFENSTER SELBST SIEHT KEIN VITEST-FALL, und das ist keine Luecke,
   * sondern eine Eigenschaft der Umgebung: der Router ist dort gemockt und
   * kehrt SYNCHRON zurueck, die Transition ist also beendet, bevor eine
   * Zusicherung greifen koennte. Oeffnen laesst sich das Fenster nur durch eine
   * echte, langsame Navigation. Geprueft ist deshalb die VERDRAHTUNG (der
   * Wechsel laeuft ueber diese Transition), nicht die Dauer.
   */
  const [wechseltOrt, startOrtswechsel] = useTransition();
  /** Alles, was den Zaehlstand oder die Buchung anfasst, haengt an DIESEM Wert. */
  const laeuft = absendet || wechseltOrt;
  const setzeUrl = useUrlFilter();

  const kategorien = useMemo(() => kategorieOptionen(zeilen.map((z) => z.kategorie)), [zeilen]);
  // Die Kategorien stehen als GEFALTETE Schluessel im Filter (so vergibt sie
  // `kategorieOptionen`); das Label kommt erst beim Absenden dazu.
  const kategorieLabels = useMemo(
    () => new Map(kategorien.map((o) => [o.schluessel, o.label])),
    [kategorien],
  );

  /**
   * Der fachliche Filter, ABGELEITET aus dem Spaltenzustand — eine Quelle, aus der
   * der Ausgeblendet-Hinweis, die Trefferanzeige und der Umfang der Buchung folgen.
   */
  const filter = useMemo<InventurFilter>(() => ({
    kategorien: (spaltenFilter.kategorie ?? []).map(String),
    faecher: (spaltenFilter.fach ?? []).map(String),
  }), [spaltenFilter]);

  /**
   * ⚠️ EINE QUELLE FUER DIE FACHLISTE. Der Spaltenkopf und der Schmalfilter
   * bieten dieselben Werte an; zwei Ableitungen liefen bei der ersten
   * Sonderbehandlung („ohne Fach", Sortierung) auseinander, und die beiden
   * Darstellungen boeten verschiedene Filter an.
   */
  const fachFilter = useMemo(
    () => werteAlsFilter(zeilen, (zeile) => zeile.fach),
    [zeilen],
  );
  const faecher = useMemo(() => fachFilter.map((f) => String(f.value)), [fachFilter]);

  /**
   * Suche und „Offen" VOR der Tabelle, Kategorie und Fach IN ihr (antds
   * `onFilter`, gesteuert). Die Trennung ist fachlich: nur Kategorie und Fach
   * sind Umfang und gehen in den Verlauf (`inventurSucheTrifft`).
   */
  const vorgefiltert = useMemo(
    () => zeilen.filter((zeile) => inventurSucheTrifft(zeile, suche)
      && (offenStand === null || !(zeile.id in offenStand))),
    [zeilen, suche, offenStand],
  );

  const sichtbar = useMemo(
    () => vorgefiltert.filter((zeile) => inventurTrifft(zeile, filter)),
    [vorgefiltert, filter],
  );

  const sucheSetzen = useCallback((begriff: string) => {
    if (begriff === sucheJetzt.current) return;
    sucheJetzt.current = begriff;
    setSuche(begriff);
    // Eine neue Suche ist eine neue Frage — „Offen" gilt dann fuer jetzt.
    setOffenStand((vorher) => (vorher === null ? null : speicher.lies()));
  }, [speicher]);

  const nurOffenSetzen = useCallback((an: boolean) => {
    setOffenStand(an ? speicher.lies() : null);
  }, [speicher]);

  useEffect(() => speicher.horcheGesamt(() => {
    if (Object.keys(speicher.lies()).length > 0) return;
    setOffenStand((vorher) => (vorher && Object.keys(vorher).length > 0 ? {} : vorher));
  }), [speicher]);

  /**
   * IDA-237 — ENTER SPRINGT ZUM EINZIGEN TREFFER. Gerechnet wird mit dem
   * Begriff, wie er GERADE im Feld steht, nicht mit dem entprellten: wer
   * „137" tippt und sofort Enter drueckt, ist schneller als der Nachlauf.
   * Mehrere Treffer: kein Sprung, die Liste ist ja schon gefiltert.
   */
  const sucheEnter = useCallback((begriff: string) => {
    const neu = begriff !== sucheJetzt.current;
    sucheSetzen(begriff);
    const offen = offenStand === null ? null : neu ? speicher.lies() : offenStand;
    const treffer = zeilen.filter((zeile) => inventurSucheTrifft(zeile, begriff)
      && inventurTrifft(zeile, filter)
      && (offen === null || !(zeile.id in offen)));
    if (treffer.length === 1) setFokusZiel({ id: treffer[0]!.id });
  }, [sucheSetzen, offenStand, speicher, zeilen, filter]);

  useEffect(() => {
    if (!fokusZiel) return;
    let versuche = 0;
    let bild = 0;
    /*
     * ⚠️ JEDE ZEILE STEHT ZWEIMAL IM DOM (Karte und Tabelle, die Media Query
     * blendet eine aus) — fokussiert wird die SICHTBARE. `checkVisibility`
     * kennt jsdom nicht; dort gilt die erste. Und die Zeile ist womoeglich
     * noch nicht gerendert (virtuelle Liste, gerade erst gefiltert): deshalb
     * einige Bilder lang erneut versuchen statt einmal zu raten.
     */
    const springe = () => {
      const feld = Array.from(document.querySelectorAll<HTMLInputElement>("input[data-ist-artikel]"))
        .find((element) => element.dataset.istArtikel === fokusZiel.id
          && (typeof element.checkVisibility !== "function" || element.checkVisibility()));
      if (feld) {
        feld.focus();
        // Markiert, damit die getippte Zahl die Vorbelegung ersetzt statt sie
        // zu verlaengern („10" + „5" waere sonst 105).
        feld.select();
        return;
      }
      versuche += 1;
      if (versuche < 20) bild = requestAnimationFrame(springe);
    };
    springe();
    return () => cancelAnimationFrame(bild);
  }, [fokusZiel]);

  const ortText = ortId !== null ? "an diesem Zählort" : lagerId === HANDLAGER_ID ? "im Handlager" : "in diesem Lager";

  /**
   * ⚠️ `useMemo` IST HIER KEINE MIKRO-OPTIMIERUNG, SONDERN DIE HALBE LOESUNG
   * (DRK-421). `Datentabelle` haengt drei Rechnungen an die Identitaet von
   * `columns` — den Spaltenkopf-Kicker, die Scrollmasse und `angezeigteAnzahl`,
   * das ueber alle Zeilen mal alle Spalten laeuft. Ein Literal im Rumpf ist bei
   * JEDEM Rendern ein neues Objekt; dann rechnet sie alle drei neu und antd
   * rendert jede Zelle nach. Die Abhaengigkeiten unten sind deshalb bewusst
   * KLEIN gehalten: alles, was sich beim Zaehlen aendert, steht in den Zellen
   * (`InventurZellen.tsx`) und nicht hier.
   */
  const spalten = useMemo<TableProps<InventurZeile>["columns"]>(() => [
    {
      title: "Artikel",
      dataIndex: "name",
      width: BREITE.artikel,
      sorter: nachText<InventurZeile>((zeile) => zeile.name),
      // Die FEFO-naechste Charge MIT Bestand am Zaehlort (IDA-276: `chargen`
      // traegt auch Chargen, die nur auf „Nicht zugeordnet" liegen). `2099-12`
      // („ohne Verfall") zeigt wie die Artikelliste schlicht `fmtVerfall`.
      // IDA-393: unter dem Namen statt in einer Spalte „MHD".
      render: (wert: string, zeile) => {
        const naechste = naechsteCharge(zeile);
        return (
          <>
            <span style={{ fontWeight: 600 }}>{wert}</span>
            {naechste ? (
              <div data-rolle="mhd">
                <Chip ton={ampelTon(naechste.ampel)}>{fmtVerfall(naechste.verfall)}</Chip>
              </div>
            ) : null}
          </>
        );
      },
    },
    {
      title: "Fach",
      dataIndex: "fach",
      width: BREITE.fach,
      sorter: nachText<InventurZeile>((zeile) => zeile.fach),
      filters: fachFilter,
      filteredValue: spaltenFilter.fach ?? null,
      onFilter: trifftWert<InventurZeile>((zeile) => zeile.fach),
      render: (wert: string) => <span className={s.fach}>{wert}</span>,
    },
    {
      title: "Bestand",
      dataIndex: "bestand",
      width: BREITE.bestand,
      align: "right",
      // Gezeigt wird „3 Stk", sortiert wird ueber die nackte Zahl.
      sorter: nachZahl<InventurZeile>((zeile) => zeile.bestand),
      render: (wert: number, zeile) => (
        <>
          <span style={SCHRIFT.mono}>{wert} {zeile.einheit}</span>
          {/* IDA-276 — was dazu noch auf „Nicht zugeordnet" liegt und beim
              Zaehlen hierher uebernommen wird. Eine eigene Zeile, damit die
              erwartete Zahl die Zahl des Zaehlorts bleibt. */}
          {zeile.ungeordnet > 0 ? (
            <div
              data-rolle="ungeordnet"
              title={`${zeile.ungeordnet} ${zeile.einheit} bei „Nicht zugeordnet“`}
              className={s.footnote}
            >
              {`+${zeile.ungeordnet} n. zug.`}
            </div>
          ) : null}
          {/* IDA-393: der Mindestbestand unter dem Bestand statt in einer Spalte „Min.". */}
          <div data-rolle="mindest" className={s.footnote}>{`min. ${zeile.mindestbestand}`}</div>
        </>
      ),
    },
    /*
     * ⚠️ KEINE SORTIERUNG AUF „Abweichung" UND „Ist": beide lesen den
     * Zaehlstand DIESER Sitzung. Eine Spalte, die sich waehrend des Zaehlens
     * selbst umsortiert, verliert die Zeile unter dem Finger. ⛔ AUS DEMSELBEN
     * GRUND HAT DIE KATEGORIE-SPALTE KEINEN SORTIERER, obwohl ihr Wert statisch
     * waere: DRK-333 brachte hier einen FILTER, keine zweite Ordnung.
     */
    {
      title: "Abweichung",
      dataIndex: "id",
      width: BREITE.abweichung,
      render: (_wert: string, zeile) => <AbweichungsZelle zeile={zeile} speicher={speicher} gesperrt={laeuft} />,
    },
    {
      title: "Ist",
      dataIndex: "id",
      width: BREITE.ist,
      align: "right",
      render: (_wert: string, zeile) => (
        <IstZelle zeile={zeile} speicher={speicher} gesperrt={laeuft} />
      ),
    },
    {
      title: "Kategorie",
      dataIndex: "kategorie",
      width: BREITE.kategorie,
      /*
       * DIE SPALTE IST MIT DEM FILTER GEKOMMEN (DRK-333) — ein Filter gehoert in
       * den Kopf der Spalte, die er betrifft, und eine Kategorie, nach der man
       * filtern kann, muss man auch lesen koennen.
       *
       * ⚠️ DIE WERTE SIND GEFALTETE SCHLUESSEL, DIE BESCHRIFTUNG IST DIE
       * HAEUFIGSTE SCHREIBWEISE (`kategorieOptionen`, DRK-294) — nicht
       * `werteAlsFilter`, das die Rohwerte nimmt und „Hygiene" von „hygiene"
       * als zwei Optionen anboete. ⛔ UND KEIN „ohne Kategorie": ein Artikel
       * ohne Kategorie erscheint nur OHNE Kategorienfilter, das ist die
       * Entscheidung aus DRK-299 (`_lib/inventurFilter.ts`) und bleibt.
       */
      filters: kategorien.map((o) => ({ text: o.label, value: o.schluessel })),
      /*
       * ⚠️ GESTEUERT SEIT DRK-421 — der Schmalfilter schreibt in DENSELBEN
       * Zustand. Ungesteuert fuehrt antd ihn allein; von aussen hineinzuschreiben
       * ginge gar nicht, und die schmale Darstellung zeigte eine andere Menge
       * als die Tabelle. Nebengewinn: `angezeigteAnzahl` kann die gezeigte
       * Zeilenzahl jetzt ausrechnen statt `-1` zu melden (Falle 14).
       */
      filteredValue: spaltenFilter.kategorie ?? null,
      onFilter: (wert: Filterwert, zeile: InventurZeile) => trifftKategorie(zeile, wert),
      render: (wert: string | null) => wert ?? "—",
    },
  ], [kategorien, fachFilter, spaltenFilter, speicher, laeuft]);

  const aufklappbar = useMemo<TableProps<InventurZeile>["expandable"]>(() => ({
    columnWidth: BREITE.aufklappen,
    // Spec §B: JEDE Zeile ist aufklappbar — auch ohne Charge, dort bleibt die
    // Ergaenzen-Zeile. Deshalb kein `rowExpandable`.
    expandedRowRender: (zeile: InventurZeile) => (
      <ChargenZelle zeile={zeile} speicher={speicher} gesperrt={laeuft} ortText={ortText} />
    ),
    // antds Standard-Aufklappknopf misst ~17px und unterschreitet die
    // Arbeitsdichte (Falle 4). Ein `Button` OHNE `size` traegt die 44px.
    expandIcon: ({ expanded, onExpand, record }) => (
      <Button
        aria-label={expanded ? `Chargen ${record.name} ausblenden` : `Chargen ${record.name} anzeigen`}
        aria-expanded={expanded}
        onClick={(e) => onExpand(record, e)}
        icon={<Ikone name={expanded ? "zuklappen" : "aufklappen"} groesse={14} />}
      />
    ),
  }), [speicher, laeuft, ortText]);

  const nurOffenAlles = offenStand !== null && suche.trim() === "" && filterIstLeer(filter);
  const leertext = useMemo(() => ({
    // Punkt 5 der Pruefliste: der Leertext nennt den naechsten Schritt.
    emptyText: zeilen.length === 0
      ? "Keine Artikel vorhanden. Lege sie zuerst im Lager an."
      : nurOffenAlles
        ? "Alles erfasst. Schließe die Inventur unten ab."
        : suche.trim() !== ""
          ? "Kein Artikel passt zu Suche und Filter."
          : "Kein Artikel passt zum Filter.",
  }), [zeilen.length, nurOffenAlles, suche]);

  const ortWechseln = useCallback((wert: string) => {
    startOrtswechsel(() => {
      setzeUrl({ [ZAEHLORT_PARAM]: wert === ZAEHLORT_ALLE ? "" : wert });
    });
  }, [setzeUrl]);

  return (
    <>
      <Zaehlleiste
        ortId={ortId}
        orte={orte}
        speicher={speicher}
        laeuft={laeuft}
        onOrtWechsel={ortWechseln}
        gezeigt={sichtbar.length}
        gesamt={zeilen.length}
        onSuche={sucheSetzen}
        onSucheEnter={sucheEnter}
        nurOffen={offenStand !== null}
        onNurOffen={nurOffenSetzen}
      >
        <Schmalfilter
          kategorien={kategorien}
          faecher={faecher}
          zustand={spaltenFilter}
          onZustand={setSpaltenFilter}
        />
      </Zaehlleiste>
      {/* Nur in der schmalen Darstellung — dort gibt es keine Spaltenkoepfe,
          und ohne ihn gar keinen Filter (Begruendung in `Schmalfilter.tsx`). */}
      <Schmalkarten
        zeilen={sichtbar}
        schluessel={(zeile) => zeile.id}
        aria-label="Inventur"
        leertext={leertext.emptyText}
        /* Eine Karte ohne aufgeklappte Chargen misst rund 210px. Die Zahl ist
           nur der Platzhalter fuer noch nicht gemessene Karten; sie muss
           plausibel sein, nicht genau. */
        kartenHoehe={210}
        karte={(zeile) => (
          <InventurKarte
            zeile={zeile}
            speicher={speicher}
            gesperrt={laeuft}
            ortText={ortText}
          />
        )}
      >
        {/*
          ⚠️ `TabellenVollhoehe` MISST HIER, ES DECKELT NICHT. Die Deckelung
          gilt allein unter 768px (`vollhoehe.module.css`) — und dort steht die
          Tabelle auf `display: none`, weil die Karten uebernehmen. Was bleibt,
          ist das, wofuer sie hier gebraucht wird: die eine Messung der
          Koerperhoehe, die `virtuell` als Zahl verlangt, und
          `overscroll-behavior: contain` gegen das Kettenscrollen. Ein zweiter
          Haken im Aufrufer waere eine zweite Messung derselben Sache.
        */}
        {/* IDA-237 — der Rand traegt die feste Abschlussleiste mit (Abstand
            darueber, ihre gemessene Hoehe, Innenabstand der Seite): der
            virtuelle Koerper endet UEBER ihr, statt unter ihr weiterzulaufen
            (Falle 16, Begruendung im Kopf von `Abschlussleiste.tsx`). */}
        <TabellenVollhoehe rand={SPACE.lg + SPACE.md + leistenHoehe}>
          {(koerperHoehe) => (
            <Datentabelle<InventurZeile>
              rowKey="id"
              virtuell={koerperHoehe}
              aria-label="Inventur"
              dataSource={vorgefiltert}
              onChange={(_seite, spaltenZustand) => setSpaltenFilter(spaltenZustand)}
              expandable={aufklappbar}
              locale={leertext}
              // Den Spaltenkopf-Kicker setzt `Datentabelle` selbst, sobald `title`
              // eine Zeichenkette ist (docs/design/README.md).
              columns={spalten}
            />
          )}
        </TabellenVollhoehe>
      </Schmalkarten>
      <Abschlussleiste
        zeilen={zeilen}
        speicher={speicher}
        filter={filter}
        kategorieLabels={kategorieLabels}
        ortId={ortId}
        lagerId={lagerId}
        gesperrt={wechseltOrt}
        onAbsenden={setAbsendet}
        onHoehe={setLeistenHoehe}
      />
    </>
  );
}
