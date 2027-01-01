"use client";

import { useCallback, useMemo, useState } from "react";
import { Alert, Button, Flex, type TableProps } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { Kartentabelle, Zellentext } from "@/core/tabelle";
import { naechsteJournalSeite } from "../../../_actions/journal";
import { journalZeile } from "../../../_lib/journalZeile";
import type { Vorgangsart } from "../../../_lib/vorgang";
import { ortZeile } from "../../../_lib/konstanten";
import type { JournalZeileDTO } from "../../../_lib/journalDTO";
// ⚠️ Aus `journalFilterLogik`, NICHT aus `JournalFilter` — letzteres ist eine
// Client-Komponente, die den Wert nur re-exportiert. Der Umweg ginge hier zwar
// (beide Seiten sind Client), aber `page.tsx` liest denselben Modulpfad als
// Server Component, und zwei Wege zu einem Wert laden zu Falle 6 ein.
import { deckelText, JOURNAL_SCHRITT } from "./journalFilterLogik";
import { SCHRIFT } from "../../../_lib/schrift";
import { fmtTs } from "../../../_lib/zeit";
import { Chip } from "../../../_ui/Chip";
import s from "../../../_ui/verwaltung.module.css";
import { GegenbuchenAktion } from "./GegenbuchenAktion";

export type JournalAnzeigeZeile = {
  id: string;
  zeitText: string;
  /** ISO-Zeitstempel — allein fuer die Sortierung, nie angezeigt. */
  zeitIso: string;
  artikelName: string;
  vorgangText: string;
  deltaText: string;
  /** Die Menge als Zahl — allein fuer die Sortierung, angezeigt wird `deltaText`. */
  deltaZahl: number;
  deltaTon: "negativ" | "positiv";
  typ: string;
  quelleName: string;
  /** Der rohe Code/die rohe Kennung, NUR fuer den `title` des Chips (Ruling A15). */
  quelleId: string;
  /** DRK-338 — der Lagerort dieser Zeile. Bei einer Umlagerung steht die QUELLE
   *  in der Zeile mit dem Minus und das ZIEL in der mit dem Plus; anders ist
   *  eine Umlagerung nicht zu lesen.
   *
   *  ⚠️ DRK-309: die VOLLE Zeile „Name · Art", gebaut in `anzeigeZeile`. Das
   *  Journal beantwortet „wo ist das hingegangen?" — bei zwei gleichnamigen
   *  Einheiten beantwortet ein blosser Name sie nicht, und hier steht die
   *  Antwort in einem append-only Buch, das man spaeter liest, ohne die Liste
   *  daneben zu haben. */
  ortName: string;
  /** IDA-378 — durchgereicht aus dem Lesepfad (`journalEintraege`). */
  gegenbuchbar: boolean;
  gegengebucht: boolean;
};

/** Die Cursor-Form, wie sie ueber die Server Action reist. */
export type JournalCursor = { ts: string; id: string };

/** Was die Seite an die Action weiterreicht, damit Nachschlaege denselben Filter fahren. */
export type JournalAbrufFilter = {
  q?: string;
  /** Die VORGANGSART (DRK-344) — vier Buchungstypen plus `aussondern` und
   *  `inventur`, beide aus der `referenz` abgeleitet. In der Adresszeile heisst
   *  derselbe Wert weiter `typ`; uebersetzt wird in `journalParameterAus`. */
  vorgang?: Vorgangsart;
  von?: string;
  bis?: string;
  /** IDA-239 — Kennungen; dieselben wie auf der ersten Seite. */
  artikelId?: string;
  lagerortId?: string;
};

/**
 * ⚠️ DIE AUFBEREITUNG LIEGT HIER, NICHT IN DER SEITE — und das ist der Punkt,
 * an dem sonst zwei Wahrheiten entstuenden. Die erste Seite kommt aus einer
 * Server Component, jede weitere aus einer Server Action; gaebe es zwei
 * Abbildungen, unterschieden sich nachgeladene Zeilen von den ersten hundert in
 * einer Kleinigkeit, die niemand sucht. Beide laufen deshalb durch DIESE
 * Funktion.
 */
export function anzeigeZeile(zeile: JournalZeileDTO): JournalAnzeigeZeile {
  const zeitpunkt = new Date(zeile.ts);
  // ⚠️ `referenz` GEHOERT MIT HINEIN (DRK-344): unter `korrektur` liegen
  // Aussonderung, Inventurdifferenz und Handkorrektur, und nur die Referenz
  // sagt welche. Die Pflichtangabe im Typ ist der Riegel dagegen, sie hier zu
  // vergessen — ohne sie stuende weiter „Korrektur", und zwar still.
  const darstellung = journalZeile({
    typ: zeile.typ,
    menge: zeile.menge,
    referenz: zeile.referenz,
  });
  return {
    id: zeile.id,
    zeitText: fmtTs(zeitpunkt),
    zeitIso: zeile.ts,
    artikelName: zeile.artikelName,
    vorgangText: darstellung.typText + (zeile.kommentar ? ` · ${zeile.kommentar}` : ""),
    deltaText: darstellung.mengeText,
    deltaZahl: zeile.menge,
    deltaTon: darstellung.zustand === "negativ" ? "negativ" : "positiv",
    typ: zeile.typ,
    quelleName: zeile.quelleName,
    quelleId: zeile.quelleId,
    ortName: ortZeile(zeile.ortStandort),
    gegenbuchbar: zeile.gegenbuchbar,
    gegengebucht: zeile.gegengebucht,
  };
}

/**
 * ⚠️ DIESE TABELLE SORTIERT UND FILTERT NICHT IN DEN SPALTENKOEPFEN — als
 * einzige des Moduls, und das ist eine Korrektur, keine Auslassung.
 *
 * Das Journal ist SERVERSEITIG GEBLAETTERT: geladen sind zunaechst die neuesten
 * 100 Zeilen, weitere kommen auf „Weitere laden" ueber die Schluesselposition.
 * Ein clientseitiger Vergleicher sieht deshalb nur das GELADENE PRAEFIX. Wer
 * „Zeit aufsteigend" waehlte, bekaeme nicht die aelteste Buchung, sondern die
 * aelteste UNTER DEN NEUESTEN HUNDERT — eine Aussage ueber den ganzen Bestand,
 * die nur ueber einen Ausschnitt gilt. Dasselbe gilt fuer jede andere Spalte.
 *
 * ⚠️ EIN CLIENTSEITIGER FILTER WAERE HIER SOGAR GEFAEHRLICH. Bleiben nach dem
 * Filtern wenige oder keine Zeilen stehen, muesste jeder Druck auf „Weitere
 * laden" die naechste Seite holen, die ebenfalls herausfaellt, und wieder
 * eine — bis das ganze Journal in 100er-Schritten durch ist. Jede
 * dieser Anfragen belegt den SYNCHRONEN SQLite-Pfad und blockiert damit die
 * ganze Suite. Genau die Grenze, gegen die der Deckel gebaut ist, waere damit
 * aufgehoben.
 *
 * GEFILTERT WIRD DESHALB UEBER DIE ABFRAGE, nicht ueber die geladenen Zeilen:
 * `JournalFilter` ueber der Tabelle schreibt Suche, Vorgang und Zeitraum in die
 * URL, die Seite laedt neu, und jeder Nachschlag faehrt denselben Filter mit.
 * Das trifft die GESAMTE Historie — ein Spaltenfilter koennte das nie.
 *
 * Die Ordnung ist damit fest: neueste zuerst (`ts DESC, id DESC`), dieselbe, in
 * der der Cursor blaettert.
 */
const SPALTEN: TableProps<JournalAnzeigeZeile>["columns"] = [
  {
    title: "Zeit",
    dataIndex: "zeitText",
    key: "zeit",
    render: (zeitText: string) => <span className={s.jts}>{zeitText}</span>,
  },
  {
    title: "Artikel",
    dataIndex: "artikelName",
    key: "artikel",
    render: (artikelName: string) => (
      <span style={{ fontWeight: 600 }}>{artikelName}</span>
    ),
  },
  {
    /*
     * ⚠️ DER VORGANGSTEXT TRAEGT DEN KOMMENTAR DER BUCHUNG (`typText · …`) UND
     * BRAUCHT DESHALB EINE BREITE (DRK-372). `buchungen.kommentar` ist ein
     * Freitextfeld ohne Laengengrenze, die Tabelle faehrt `scroll.x:
     * "max-content"` — EIN langer Satz aus dem Altbestand schiebt Ort, Δ und
     * Quelle aus dem Bild, und das Symptom fuehrt in die Irre: die Zeile sieht
     * richtig aus, sie steht nur sehr weit rechts.
     *
     * ⚠️ OHNE `zeilen`. Das Journal ist ein append-only Buch und damit selbst
     * der Nachweis — es gibt keine Detailseite je Buchung, auf die man den
     * vollen Satz verweisen koennte. Gedeckelt wird hier die Breite, nie die
     * Hoehe.
     */
    title: "Vorgang",
    dataIndex: "vorgangText",
    key: "vorgang",
    render: (text: string) => <Zellentext text={text} />,
  },
  /*
   * DRK-338 — DER ORT STEHT NEBEN DEM VORGANG UND NICHT IM VORGANGSTEXT.
   *
   * Eine Umlagerung schreibt zwei Zeilen desselben Typs mit entgegengesetztem
   * Vorzeichen; welche die Quelle ist und welche das Ziel, sagt allein diese
   * Spalte — zusammen mit dem Δ daneben. Sie in den Vorgangstext zu falten
   * („Umlagerung → GF-Schrank") waere die zweite Sorte Etikett, die
   * `_lib/vorgang.ts` ausdruecklich ablehnt: ein Ort gehoert in eine Spalte.
   *
   * Sie steht fuer JEDE Zeile da, nicht nur fuer Umlagerungen — ein Zugang, der
   * in Schrank 1 landet, und einer, der unsortiert an der Wurzel liegt, waren
   * im Journal bisher nicht zu unterscheiden.
   */
  /*
   * ⚠️ DER ORT WIRD BENANNT, NICHT NUR GENANNT (DRK-309, Reviewrunde 15).
   * Das Journal beantwortet „wo ist das hingegangen?"; bei zwei gleichnamigen
   * Einheiten beantwortet ein blosser Name sie nicht — und hier steht die
   * Antwort in einem append-only Buch, das man spaeter liest, ohne die Liste
   * daneben zu haben.
   */
  { title: "Ort", dataIndex: "ortName", key: "ort" },
  {
    title: "Δ",
    dataIndex: "deltaText",
    key: "delta",
    align: "right",
    render: (deltaText: string, zeile) => (
      <span
        className={`${s.jdelta} ${
          zeile.deltaTon === "negativ" ? s.jminus : s.jplus
        }`}
      >
        {deltaText}
      </span>
    ),
  },
  {
    title: "Quelle",
    dataIndex: "quelleName",
    key: "quelle",
    render: (quelleName: string, zeile) => (
      <Chip ton="grau" title={zeile.quelleId}>
        {quelleName}
      </Chip>
    ),
  },
];

/**
 * IDA-378 — DIE AKTIONSSPALTE. Im Client gebaut, weil sie den Stand der Insel
 * braucht: eine eben gegengebuchte Zeile ist sofort markiert, auch wenn der
 * Filter die neuen Gegenzeilen ausblendet und die erste Seite deshalb gleich
 * bleibt (der Ruecksetz-Schluessel unten sieht dann keinen Wechsel).
 */
function aktionsSpalte(
  erledigt: ReadonlySet<string>, beiErfolg: (ids: string[]) => void,
): NonNullable<TableProps<JournalAnzeigeZeile>["columns"]>[number] {
  return {
    title: "Aktion",
    key: "aktion",
    render: (_: unknown, zeile: JournalAnzeigeZeile) => (
      <GegenbuchenAktion
        zeilenId={zeile.id}
        gegenbuchbar={zeile.gegenbuchbar}
        gegengebucht={zeile.gegengebucht || erledigt.has(zeile.id)}
        beiErfolg={beiErfolg}
      />
    ),
  };
}

/** Mindestbreite des Journals — Begruendung am Aufruf. */
const JOURNAL_SCROLL = { x: 960 } as const;

/** Fester Satz statt `e.message` (§11.2 d). */
const NACHLADE_FEHLER = "Weitere Buchungen konnten nicht geladen werden. Versuch es bitte noch einmal.";

export function JournalTable({
  ersteZeilen,
  ersterCursor,
  abrufFilter,
  leertext,
}: {
  ersteZeilen: JournalZeileDTO[];
  ersterCursor: JournalCursor | null;
  abrufFilter: JournalAbrufFilter;
  leertext: string;
}) {
  const [laedt, setLaedt] = useState(false);

  /**
   * ⚠️ EIN FILTERWECHSEL SETZT DIE LISTE ZURUECK, und zwar vollstaendig. Der
   * Filter steht in der URL, die Seite rendert serverseitig neu und liefert eine
   * neue erste Seite — ohne diesen Abgleich blieben die nachgeladenen Zeilen des
   * ALTEN Filters darunter stehen.
   *
   * ⚠️ DER ABGLEICH LAEUFT IN DER RENDERPHASE, NICHT IN EINEM EFFEKT. Ein
   * `useEffect`, der beim Prop-Wechsel `setState` ruft, ist der Weg, den React
   * ausdruecklich nicht mehr empfiehlt („You Might Not Need an Effect") und den
   * der React-Compiler als Fehler meldet: er rendert erst einmal mit dem ALTEN
   * Stand, wirft das Ergebnis weg und rendert erneut — sichtbar als kurzes
   * Aufblitzen der Zeilen des vorigen Filters. Ein `setState` waehrend des
   * Renderns verwirft React dagegen sofort und startet neu, ohne je etwas
   * Falsches zu zeigen.
   *
   * Der Schluessel ist die Kennung der ersten Zeile plus die Schluesselposition
   * — nicht die Liste selbst: die ist bei jedem Rendern ein neues Feld.
   */
  /**
   * ⚠️ DER FILTER GEHOERT IN DEN SCHLUESSEL, nicht nur die erste Zeile. Ein
   * Filterwechsel, der die NEUESTE Seite unveraendert laesst, ergaebe sonst
   * denselben Schluessel — und die zuvor nachgeladenen AELTEREN Zeilen blieben
   * stehen, obwohl sie den neuen Filter verletzen. Beispiel: die neuesten 100
   * Buchungen sind ohnehin alle Zugaenge, und jemand filtert auf „Zugang";
   * erste Zeile und Schluesselposition sind identisch, die alten Entnahmen
   * darunter nicht.
   */
  /**
   * `JSON.stringify` STATT `join("|")` — VORSORGLICH, nicht als Fehlerbehebung.
   *
   * ⚠️ DIE EHRLICHE FASSUNG (DRK-331, fuenfte Reviewrunde): ein Review meldete
   * hier eine Trennzeichen-Kollision, weil `q` FREITEXT AUS DER URL ist und
   * jedes Zeichen enthalten darf. Nachgerechnet ist der genannte Fall NICHT
   * erreichbar — die Feldzahl ist fest, also disambiguieren die nachfolgenden
   * leeren Felder:
   *
   *   q="foo|zugang"          → "…|foo|zugang|||"   (drei Trenner am Ende)
   *   q="foo", typ="zugang"   → "…|foo|zugang||"    (zwei)
   *
   * Ein eingeschleuster Trenner ERHOEHT die Zahl der Abschnitte, und die
   * Gegenseite kann das nicht ausgleichen, solange `typ` ein Aufzaehlungswert
   * und `von`/`bis` ISO-Stempel sind.
   *
   * Die Kodierung bleibt trotzdem — sie kostet nichts und haengt nicht mehr an
   * dieser Argumentationskette. Wer hier ein Feld ERGAENZT oder eines auf
   * Freitext umstellt, muesste die Rechnung sonst neu fuehren und wuerde es
   * vergessen; kein Tor faende den Fehler, denn er sieht wie ein ausgebliebenes
   * Ruecksetzen aus.
   */
  const schluessel = JSON.stringify([
    ersteZeilen[0]?.id ?? null,
    ersterCursor?.ts ?? null,
    ersterCursor?.id ?? null,
    abrufFilter.q ?? null,
    abrufFilter.vorgang ?? null,
    abrufFilter.von ?? null,
    abrufFilter.bis ?? null,
    abrufFilter.artikelId ?? null,
    abrufFilter.lagerortId ?? null,
  ]);

  const [stand, setStand] = useState(() => ({
    schluessel,
    zeilen: ersteZeilen.map(anzeigeZeile),
    cursor: ersterCursor,
    fehler: null as string | null,
    /** IDA-380 — wie viele der geladenen Zeilen gerade stehen. */
    sichtbar: JOURNAL_SCHRITT,
  }));

  if (stand.schluessel !== schluessel) {
    setStand({
      schluessel,
      zeilen: ersteZeilen.map(anzeigeZeile),
      cursor: ersterCursor,
      fehler: null,
      sichtbar: JOURNAL_SCHRITT,
    });
  }

  const { zeilen, cursor, fehler, sichtbar } = stand;
  const gezeigt = zeilen.slice(0, sichtbar);

  const [erledigt, setErledigt] = useState<ReadonlySet<string>>(() => new Set());
  const spalten = useMemo(
    () => [...(SPALTEN ?? []), aktionsSpalte(erledigt, (ids) => {
      setErledigt((vorher) => new Set([...vorher, ...ids]));
    })],
    [erledigt],
  );

  const mehrLaden = useCallback(async () => {
    if (!cursor || laedt) return;
    /**
     * ⚠️ DIE ANTWORT WIRD GEGEN DEN SCHLUESSEL GEPRUEFT, UNTER DEM SIE LOSGESCHICKT
     * WURDE. Wechselt jemand den Filter, waehrend ein Nachschlag unterwegs ist,
     * laeuft der Abgleich in der Renderphase zuerst — und die eintreffende
     * Antwort haengte danach die Zeilen des ALTEN Filters an den neuen Stand.
     * Die Liste zeigte dann Buchungen, die der gewaehlte Filter ausschliesst,
     * und blaetterte mit dem alten Cursor weiter durch die alte Treffermenge.
     *
     * Jede Zustandsaenderung prueft deshalb `vorher.schluessel`: gehoert die
     * Antwort zu einer anderen Generation, faellt sie still weg. Ein `ref`
     * waere hier falsch — er kennt den Stand NACH dem Rendern, dieser Vergleich
     * braucht den Stand, auf den geschrieben wird.
     */
    const generation = schluessel;
    setLaedt(true);
    setStand((vorher) => (
      vorher.schluessel === generation ? { ...vorher, fehler: null } : vorher
    ));
    try {
      const antwort = await naechsteJournalSeite({ ...abrufFilter, cursor });
      if (!antwort.ok) {
        setStand((vorher) => (
          vorher.schluessel === generation ? { ...vorher, fehler: antwort.fehler } : vorher
        ));
        return;
      }
      // ⚠️ ANHAENGEN, NICHT ERSETZEN — und doppelte Kennungen abfangen. Der
      // Cursor ist stabil, aber ein doppelter `rowKey` waere in React ein
      // stiller Renderfehler, und er kostet nur einen Set-Aufbau.
      setStand((vorher) => {
        if (vorher.schluessel !== generation) return vorher;
        const bekannt = new Set(vorher.zeilen.map((z) => z.id));
        const neue = antwort.zeilen.filter((z) => !bekannt.has(z.id)).map(anzeigeZeile);
        return {
          ...vorher,
          zeilen: neue.length > 0 ? [...vorher.zeilen, ...neue] : vorher.zeilen,
          cursor: antwort.cursor,
        };
      });
    } catch {
      setStand((vorher) => (
        vorher.schluessel === generation ? { ...vorher, fehler: NACHLADE_FEHLER } : vorher
      ));
    } finally {
      setLaedt(false);
    }
  }, [cursor, laedt, abrufFilter, schluessel]);

  /**
   * IDA-380 — „WEITERE LADEN" STATT NACHLADEN BEIM SCROLLEN.
   *
   * ⚠️ BIS HIER LUD EIN BEOBACHTER AM FUSSENDE VON SELBST NACH, und die Liste
   * hatte damit kein Ende: am Telefon standen 97 Buchungen als gut 17 000 px
   * untereinander, und was unter der Liste kam, erreichte niemand. Jetzt
   * stehen `JOURNAL_SCHRITT` Zeilen, und jeder Druck zeigt die nächsten. Erst
   * wenn die geladene Portion aufgebraucht ist, fragt der Druck den Server
   * nach der nächsten — die Portionsgröße (`JOURNAL_GRENZE`) bleibt, wie sie
   * war, und mit ihr die Begründung für den Deckel.
   *
   * ⚠️ NACH EINEM FEHLER LÄDT NICHTS VON SELBST WEITER; „Erneut versuchen"
   * ist dann der einzige Weg. Das galt schon für den Beobachter und gilt hier
   * erst recht.
   */
  const weitere = () => {
    const naechste = sichtbar + JOURNAL_SCHRITT;
    setStand((vorher) => (
      vorher.schluessel === schluessel ? { ...vorher, sichtbar: naechste } : vorher
    ));
    if (naechste > zeilen.length && cursor) void mehrLaden();
  };
  const mehrDa = sichtbar < zeilen.length || cursor !== null;

  return (
    <>
      {/*
        ⚠️ DIE ZAHL GEHOERT HIERHER, NICHT IN DEN SEITENKOPF (DRK-331, vierte
        Reviewrunde). Dort entstand sie serverseitig aus der ERSTEN Seite und
        blieb danach stehen: „100 Treffer geladen — weitere beim Scrollen" bei
        300 sichtbaren Zeilen, und derselbe Satz noch, wenn der Cursor laengst
        leer war. Hier liegt der Stand, also auch die Aussage darueber. Dass
        `mehrVorhanden` am Cursor haengt, ist kein Zufall: genau der entscheidet
        auch, ob „Weitere laden" unten noch den Server fragt.
      */}
      <div style={{ ...SCHRIFT.neben, marginBlockEnd: SPACE.sm }} data-testid="journal-treffer">
        {deckelText(gezeigt.length, zeilen.length, cursor !== null)}
      </div>

      <Kartentabelle<JournalAnzeigeZeile>
        rowKey="id"
        aria-label="Buchungsjournal"
        dataSource={gezeigt}
        leer={{ nichts: leertext }}
        columns={spalten}
        /*
         * ⚠️ EINE ZAHL STATT DER VORGABE `max-content` (IDA-241). Unter
         * `max-content` bricht keine Zelle um: Artikel und Ort standen in voller
         * Laenge da, und bei 1440px lief die Tabelle 65px ueber ihre Flaeche —
         * Δ und Quelle nur waagerecht erreichbar. Mit einer Zahl misst rc-table
         * `width: 960px; min-width: 100%`: auf jeder breiteren Flaeche brechen
         * Artikel und Ort um, erst darunter scrollt die Tabelle in sich.
         */
        scroll={JOURNAL_SCROLL}
      />

      {fehler ? (
        <Flex gap={SPACE.md} align="center" wrap style={{ marginBlockStart: SPACE.md }}>
          {/* `type="warning"` statt `type="error"`: Rot traegt in diesem Modul
              fachliche Bedeutung (CLAUDE.md, Falle 3). */}
          <Alert type="warning" showIcon={false} title={fehler} />
          <Button onClick={() => void mehrLaden()}>Erneut versuchen</Button>
        </Flex>
      ) : null}

      {!fehler && mehrDa ? (
        <Flex justify="center" style={{ marginBlockStart: SPACE.md }}>
          <Button onClick={weitere} loading={laedt} data-testid="journal-weitere">
            Weitere laden
          </Button>
        </Flex>
      ) : null}

      {!mehrDa && !fehler && zeilen.length > 0 ? (
        <Flex justify="center" style={{ marginBlockStart: SPACE.md }}>
          <span style={SCHRIFT.neben}>Keine weiteren Buchungen.</span>
        </Flex>
      ) : null}
    </>
  );
}
