"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { StatistikDaten } from "../../../_lib/lesepfade/statistik";
import {
  bestandsverlauf,
  gefilterteArtikel,
  KEIN_FILTER,
  werteAus,
  type Filter as StatistikFilter,
  type TopArtikel,
} from "../../../_lib/statistik/auswertung";
import { ZEITRAEUME, type Zeitraum } from "../../../_lib/statistik/zeitraum";
import f from "../../../_ui/fachblatt/fachblatt.module.css";
import { Abschnitt, Gruppe, Leiste, Nichts, Taten, Wahlen, Zeile } from "../../../_ui/fachblatt/Liste";
import { Filter, FilterFeld, SuchWahl } from "../../../_ui/Filter";
import { Pillen, type Pille } from "../../../_ui/Pillen";
import { useUrlFilter } from "../../../_ui/useUrlFilter";
import st from "./statistik.module.css";

/**
 * IDA-261 — DIE STATISTIKFLAECHE. Client-Insel, weil recharts und die Filter
 * es sind; die Seite darueber bleibt eine Server Component und reicht nur
 * serialisierbare Daten herein (Falle 9).
 *
 * DER ZEITRAUM GEHT UEBER DIE URL, Kategorie und Artikel NICHT. Ein anderer
 * Zeitraum braucht andere Zeilen vom Server; ein Filter ist nur eine andere
 * Summe ueber dieselben (`_lib/statistik/auswertung.ts`).
 *
 * ⚠️ FARBEN ALS `var(--st-*)`/`var(--lb-*)`, NIE aus antds Theme-Hook: der
 * naheliegende Token dort ist die Primaerfarbe = Suite-Rot, also Rot auf einer
 * Datenflaeche (Falle 3). `core/charts` faerbt genau so und ist deshalb hier
 * nicht der Baustein.
 */

const ZAHL = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const zahl = (n: number) => ZAHL.format(n);
const mitVorzeichen = (n: number) => (n > 0 ? `+${zahl(n)}` : zahl(n));

const ACHSE = { stroke: "var(--lb-linie)", tick: { fill: "var(--lb-stahl)", fontSize: 12 } } as const;
const TOOLTIP = {
  contentStyle: {
    background: "var(--st-tooltip)",
    border: "1px solid var(--lb-linie)",
    borderRadius: 6,
    color: "var(--lb-tinte)",
  },
  labelStyle: { color: "var(--lb-tinte)", fontWeight: 600 },
  itemStyle: { color: "var(--lb-tinte)" },
  cursor: { fill: "var(--lb-papier)" },
  formatter: (wert: unknown) => zahl(Number(wert)),
} as const;
const LEGENDE_STIL = { color: "var(--lb-tinte)", fontSize: 12 } as const;

const OHNE_KATEGORIE = "";

const ALLE = "__alle__";
type Ansicht = "verbrauch" | "artikel" | "einheiten" | "aussonderung" | "verfall" | "bestand";
const ANSICHTEN: readonly Pille<Ansicht>[] = [
  { wert: "verbrauch", text: "Verbrauch" }, { wert: "artikel", text: "Artikel" }, { wert: "einheiten", text: "Fahrzeuge" },
  { wert: "aussonderung", text: "Ausgesondert" }, { wert: "verfall", text: "Läuft ab" }, { wert: "bestand", text: "Bestand" },
];

type Serie = { schluessel: string; name: string; farbe: string };

/** Eine Legende, deren Eintraege eine Reihe aus- und wieder einblenden. */
function useAusblenden() {
  const [aus, setAus] = useState<ReadonlySet<string>>(new Set());
  const umschalten = (schluessel: string) =>
    setAus((vorher) => {
      const neu = new Set(vorher);
      if (neu.has(schluessel)) neu.delete(schluessel);
      else neu.add(schluessel);
      return neu;
    });
  return { aus, umschalten };
}


function GestapelteMonate({
  daten, reihen, hoehe = 280,
}: {
  daten: Record<string, string | number>[];
  reihen: Serie[];
  hoehe?: number;
}) {
  const { aus, umschalten } = useAusblenden();
  return (
    <ResponsiveContainer width="100%" height={hoehe}>
      <BarChart data={daten} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--lb-linie)" />
        <XAxis dataKey="label" {...ACHSE} />
        <YAxis allowDecimals={false} width={44} {...ACHSE} />
        <Tooltip {...TOOLTIP} />
        {reihen.length > 1 ? (
          <Legend
            wrapperStyle={{ ...LEGENDE_STIL, cursor: "pointer" }}
            onClick={(eintrag) => umschalten(String(eintrag.dataKey))}
            formatter={(name, eintrag) => (
              <span style={{ color: "var(--lb-tinte)", opacity: aus.has(String(eintrag.dataKey)) ? 0.4 : 1 }}>
                {name}
              </span>
            )}
          />
        ) : null}
        {reihen.map((r) => (
          <Bar
            key={r.schluessel}
            dataKey={r.schluessel}
            name={r.name}
            stackId="s"
            fill={r.farbe}
            hide={aus.has(r.schluessel)}
            maxBarSize={48}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function StatistikFlaeche({
  daten, zeitraum,
}: {
  daten: StatistikDaten;
  zeitraum: Zeitraum;
}) {
  const setzeUrl = useUrlFilter();
  const [filter, setFilter] = useState<StatistikFilter>(KEIN_FILTER);
  const auswertung = useMemo(() => werteAus(daten, filter), [daten, filter]);
  const verlauf = useMemo(
    () => (filter.artikelId ? bestandsverlauf(daten, filter.artikelId) : []),
    [daten, filter.artikelId],
  );
  const gewaehlt = filter.artikelId ? daten.artikel.find((a) => a.id === filter.artikelId) : undefined;
  const k = auswertung.kennzahlen;

  const artikelOptionen = useMemo(
    () => gefilterteArtikel(daten.artikel, { ...filter, artikelId: null })
      .map((a) => ({ wert: a.id, text: a.aktiv ? a.name : `${a.name}, außer Dienst` })),
    [daten.artikel, filter],
  );
  const kategorieOptionen = useMemo(() => {
    const optionen = daten.kategorien.map((o) => ({ wert: o.schluessel, text: o.label }));
    return daten.artikel.some((a) => a.kategorieSchluessel === null)
      ? [...optionen, { wert: OHNE_KATEGORIE, text: "Ohne Kategorie" }]
      : optionen;
  }, [daten]);

  const waehleArtikel = (artikelId: string | null) => setFilter((f) => ({ ...f, artikelId }));
  const [ansicht, setAnsicht] = useState<Ansicht>("verbrauch");
  const einheit = gewaehlt?.einheit;
  const mengeText = (n: number) => (einheit ? `${zahl(n)} ${einheit}` : zahl(n));
  const kategorie = kategorieOptionen.find((o) => o.wert === filter.kategorie);

  return (
    <div className={st.flaeche}>
      <Wahlen>
        <Pillen<Ansicht> name="Statistik" wert={ansicht} werte={ANSICHTEN} onWert={setAnsicht} />
      </Wahlen>
      <Leiste>
        <Taten>
          <Filter
            aktiv={[
              ...(kategorie ? [{ text: kategorie.text, weg: () => setFilter({ kategorie: null, artikelId: null }) }] : []),
              ...(gewaehlt ? [{ text: gewaehlt.name, weg: () => waehleArtikel(null) }] : []),
            ]}
          >
            <FilterFeld titel="Zeitraum">
              <Pillen
                name="Zeitraum" wert={String(zeitraum)} werte={ZEITRAEUME.map((m) => ({ wert: String(m), text: `${m} Monate` }))}
                onWert={(monate) => setzeUrl({ monate })}
              />
            </FilterFeld>
            <FilterFeld titel="Kategorie">
              <Pillen
                name="Kategorie" wert={filter.kategorie ?? ALLE} werte={[{ wert: ALLE, text: "Alle" }, ...kategorieOptionen]}
                onWert={(wert) => setFilter({ kategorie: wert === ALLE ? null : wert, artikelId: null })}
              />
            </FilterFeld>
            <SuchWahl titel="Artikel" wert={filter.artikelId ?? ""} werte={artikelOptionen} onWert={(wert) => waehleArtikel(wert || null)} />
          </Filter>
        </Taten>
      </Leiste>

      {ansicht === "verbrauch" ? (
        <>
          <Abschnitt titel={`Verbrauch, ${zeitraum} Monate`}>
            {auswertung.verbrauchJeMonat.some((m) => m.regal + m.einheit > 0) ? (
              <GestapelteMonate
                daten={auswertung.verbrauchJeMonat}
                reihen={[
                  { schluessel: "regal", name: "am Regal entnommen", farbe: "var(--st-serie-1)" },
                  { schluessel: "einheit", name: "beim Check gefehlt", farbe: "var(--st-serie-2)" },
                ]}
              />
            ) : <Nichts>Nichts verbraucht</Nichts>}
          </Abschnitt>
          <Gruppe titel={auswertung.gemischteEinheiten ? "Summen, alle Einheiten zusammen" : "Summen"}>
            <Zeile name="Verbraucht" wert={mengeText(k.verbrauch)} />
            <Zeile name="Geliefert" wert={mengeText(k.zugang)} />
            <Zeile name="Ausgesondert" wert={mengeText(k.aussonderung)} />
            <Zeile name="Inventurdifferenz" wert={einheit ? `${mitVorzeichen(k.inventur)} ${einheit}` : mitVorzeichen(k.inventur)} />
          </Gruppe>
        </>
      ) : null}

      {ansicht === "artikel" ? <TopListe top={auswertung.top} zeitraum={zeitraum} onWahl={(id) => { waehleArtikel(id); setAnsicht("bestand"); }} /> : null}

      {ansicht === "bestand" ? (
        gewaehlt ? <Abschnitt titel={`${gewaehlt.name}, ${zeitraum} Monate`}><VerlaufDiagramm zeilen={verlauf} /></Abschnitt> : (
          <div className={st.wahl}>
            <SuchWahl titel="Artikel" wert="" werte={artikelOptionen} onWert={(wert) => waehleArtikel(wert || null)} />
          </div>
        )
      ) : null}

      {ansicht === "einheiten" ? (
        <Abschnitt titel={`Nachschub und Fehlmengen, ${zeitraum} Monate`}>
          {auswertung.jeEinheit.length === 0 ? <Nichts>Nichts nachgefüllt</Nichts> : <EinheitenDiagramm zeilen={auswertung.jeEinheit} />}
        </Abschnitt>
      ) : null}

      {ansicht === "aussonderung" ? (
        <Abschnitt titel={`Ausgesondert, ${zeitraum} Monate`}>
          {auswertung.aussonderungJeMonat.some((m) => m.menge > 0) ? (
            <GestapelteMonate
              daten={auswertung.aussonderungJeMonat} reihen={[{ schluessel: "menge", name: "ausgesondert", farbe: "var(--st-serie-1)" }]}
            />
          ) : <Nichts>Nichts ausgesondert</Nichts>}
        </Abschnitt>
      ) : null}

      {ansicht === "verfall" ? (
        <>
          <Abschnitt titel="Läuft im Handlager ab">
            {auswertung.verfallVorschau.some((m) => m.menge > 0) ? <VerfallDiagramm zeilen={auswertung.verfallVorschau} /> : <Nichts>Nichts in den nächsten 12 Monaten</Nichts>}
          </Abschnitt>
          {daten.einheitenVerfallWarnend > 0 ? (
            <Gruppe><Zeile name="Auf Fahrzeugen und in Taschen" wert={daten.einheitenVerfallWarnend} klein="abgelaufen oder bald" href="/verwaltung/verfall" /></Gruppe>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Was am meisten verbraucht wird, mit der Reichweite; ein Tipp zeigt den Bestand des Artikels. */
function TopListe({ top, zeitraum, onWahl }: { top: TopArtikel[]; zeitraum: number; onWahl: (id: string) => void }) {
  const [nach, setNach] = useState<"verbrauch" | "reichweite">("verbrauch");
  const max = Math.max(1, ...top.map((z) => z.verbrauch));
  const sortiert = nach === "verbrauch" ? top : [...top].sort((a, b) => (a.reichweite ?? Infinity) - (b.reichweite ?? Infinity));
  if (top.length === 0) return <Nichts>Nichts verbraucht</Nichts>;
  return (
    <Gruppe
      titel={`Am meisten verbraucht, ${zeitraum} Monate`}
      tat={(
        <Pillen<"verbrauch" | "reichweite">
          name="Reihenfolge" wert={nach} onWert={setNach} werte={[{ wert: "verbrauch", text: "Meist verbraucht" }, { wert: "reichweite", text: "Zuerst leer" }]}
        />
      )}
    >
      {sortiert.map((z) => (
        <Zeile
          key={z.id} id={z.id} name={z.name} onOeffnen={() => onWahl(z.id)}
          neben={`${zahl(z.jeMonat)} ${z.einheit} im Monat, ${zahl(z.handlager)} im Handlager`}
          wert={`${zahl(z.verbrauch)} ${z.einheit}`} klein={z.reichweite === null ? undefined : `reicht ${reichweiteText(z.reichweite)}`}
        >
          <span className={f.balken}><span style={{ inlineSize: `${(z.verbrauch / max) * 100}%` }} /></span>
        </Zeile>
      ))}
    </Gruppe>
  );
}

function reichweiteText(r: number | null): string {
  if (r === null) return "–";
  return r >= 24 ? "über 2 Jahre" : `${zahl(r)} Monate`;
}


function EinheitenDiagramm({ zeilen }: { zeilen: { label: string; nachschub: number; fehlmenge: number }[] }) {
  const { aus, umschalten } = useAusblenden();
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, zeilen.length * 44 + 60)}>
      <BarChart data={zeilen} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke="var(--lb-linie)" />
        <XAxis type="number" allowDecimals={false} {...ACHSE} />
        <YAxis
          type="category"
          dataKey="label"
          width={150}
          {...ACHSE}
          tickFormatter={(name: string) => (name.length > 22 ? `${name.slice(0, 21)}…` : name)}
        />
        <Tooltip {...TOOLTIP} />
        <Legend
          wrapperStyle={{ ...LEGENDE_STIL, cursor: "pointer" }}
          onClick={(eintrag) => umschalten(String(eintrag.dataKey))}
          formatter={(name, eintrag) => (
            <span style={{ color: "var(--lb-tinte)", opacity: aus.has(String(eintrag.dataKey)) ? 0.4 : 1 }}>
              {name}
            </span>
          )}
        />
        <Bar dataKey="nachschub" name="Nachschub" fill="var(--st-serie-1)" hide={aus.has("nachschub")} maxBarSize={16} />
        <Bar dataKey="fehlmenge" name="Fehlmenge beim Check" fill="var(--st-serie-2)" hide={aus.has("fehlmenge")} maxBarSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function VerlaufDiagramm({ zeilen }: { zeilen: { label: string; handlager: number; einheiten: number }[] }) {
  const { aus, umschalten } = useAusblenden();
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={zeilen} margin={{ top: 8, right: 24, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--lb-linie)" />
        <XAxis dataKey="label" {...ACHSE} />
        <YAxis allowDecimals={false} width={44} {...ACHSE} />
        <Tooltip {...TOOLTIP} cursor={{ stroke: "var(--lb-linie)" }} />
        <Legend
          wrapperStyle={{ ...LEGENDE_STIL, cursor: "pointer" }}
          onClick={(eintrag) => umschalten(String(eintrag.dataKey))}
          formatter={(name, eintrag) => (
            <span style={{ color: "var(--lb-tinte)", opacity: aus.has(String(eintrag.dataKey)) ? 0.4 : 1 }}>
              {name}
            </span>
          )}
        />
        <Line
          type="stepAfter" dataKey="handlager" name="Handlager" stroke="var(--st-serie-1)" strokeWidth={2}
          dot={{ r: 3, fill: "var(--st-serie-1)" }} hide={aus.has("handlager")}
        />
        <Line
          type="stepAfter" dataKey="einheiten" name="auf Einheiten" stroke="var(--st-serie-2)" strokeWidth={2}
          strokeDasharray="6 4" dot={{ r: 3, fill: "var(--st-serie-2)" }} hide={aus.has("einheiten")}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function VerfallDiagramm({ zeilen }: { zeilen: { label: string; menge: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={zeilen} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--lb-linie)" />
        <XAxis dataKey="label" {...ACHSE} interval={0} angle={-35} textAnchor="end" height={52} />
        <YAxis allowDecimals={false} width={44} {...ACHSE} />
        <Tooltip {...TOOLTIP} />
        <Bar dataKey="menge" name="läuft ab" maxBarSize={36}>
          {zeilen.map((z, i) => (
            <Cell key={z.label} fill={i === 0 ? "var(--lb-ampel-rot-text)" : "var(--st-serie-1)"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
