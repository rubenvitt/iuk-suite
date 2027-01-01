"use client";

import { useCallback, useState } from "react";
import { Alert, Button, Popconfirm } from "antd";
import { zeitFormat } from "@/core/zeit";
import { gegenbucheVorgang, naechsteJournalSeite } from "../../../_actions/journal";
import type { JournalZeileDTO } from "../../../_lib/journalDTO";
import { journalZeile } from "../../../_lib/journalZeile";
import type { Vorgangsart } from "../../../_lib/vorgang";
import { Gruppe, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { Ikone } from "../../../_ui/ikonen";
import { useTat } from "../../../_ui/useTat";
import { JOURNAL_SCHRITT } from "./journalFilterLogik";

export type JournalAnzeigeZeile = {
  id: string; tag: string; uhr: string; artikelName: string; ort: string;
  vorgang: string; kommentar: string | null; menge: string; quelle: string; quelleId: string;
  gegenbuchbar: boolean; gegengebucht: boolean;
};

export type JournalCursor = { ts: string; id: string };

/** Die Filter der ersten Seite; `von`/`bis` als ISO-Stempel, weil sie an die Action gehen. */
export type JournalAbrufFilter = {
  q?: string;
  vorgang?: Vorgangsart;
  von?: string;
  bis?: string;
  artikelId?: string;
  lagerortId?: string;
};

export function anzeigeZeile(zeile: JournalZeileDTO): JournalAnzeigeZeile {
  const wann = new Date(zeile.ts);
  const darstellung = journalZeile({ typ: zeile.typ, menge: zeile.menge, referenz: zeile.referenz });
  return {
    id: zeile.id,
    tag: zeitFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }).format(wann),
    uhr: zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit" }).format(wann),
    artikelName: zeile.artikelName, ort: zeile.ortName, vorgang: darstellung.typText, kommentar: zeile.kommentar,
    menge: darstellung.mengeText, quelle: zeile.quelleName, quelleId: zeile.quelleId,
    gegenbuchbar: zeile.gegenbuchbar, gegengebucht: zeile.gegengebucht,
  };
}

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
  const tat = useTat();
  const zurueck = (id: string) => tat.tue(() => gegenbucheVorgang({ zeilenIds: [id] }), ({ ids }) => {
    setErledigt((vorher) => new Set([...vorher, ...ids]));
    return "Rückgängig gemacht";
  });
  const tage = [...new Set(gezeigt.map((z) => z.tag))];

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

  if (zeilen.length === 0) return <Nichts>{leertext}</Nichts>;
  return (
    <>
      {tage.map((tag) => (
        <Gruppe key={tag} titel={tag}>
          {gezeigt.filter((z) => z.tag === tag).map((z) => {
            const erledigtJetzt = z.gegengebucht || erledigt.has(z.id);
            return (
              <Zeile
                key={z.id} id={z.id} name={z.artikelName} eng
                neben={(
                  // Die rohe Kennung (bei Zugangscodes der Code) bleibt im Tooltip nachlesbar.
                  <span title={z.quelleId}>{[z.ort, z.uhr, z.quelle, z.kommentar, erledigtJetzt && "rückgängig gemacht"].filter(Boolean).join(", ")}</span>
                )}
                wert={z.menge} klein={z.vorgang}
              >
                {z.gegenbuchbar && !erledigtJetzt ? (
                  <Popconfirm
                    title="Rückgängig machen?" description="Gilt für alle Artikel dieses Vorgangs." okText="Rückgängig" cancelText="Abbrechen"
                    onConfirm={() => zurueck(z.id)}
                  >
                    <Button
                      data-rolle="journal-gegenbuchen" disabled={tat.laeuft} aria-label={`${z.artikelName}, ${z.uhr}: rückgängig machen`}
                      icon={<Ikone name="zuruecksetzen" groesse={16} />}
                    />
                  </Popconfirm>
                ) : null}
              </Zeile>
            );
          })}
        </Gruppe>
      ))}
      {fehler ? (
        <Taten>
          <Alert type="warning" showIcon={false} title={fehler} />
          <Button onClick={() => void mehrLaden()}>Erneut versuchen</Button>
        </Taten>
      ) : mehrDa ? (
        <Button onClick={weitere} loading={laedt} data-testid="journal-weitere">Ältere anzeigen</Button>
      ) : null}
      {tat.leiste}
    </>
  );
}
