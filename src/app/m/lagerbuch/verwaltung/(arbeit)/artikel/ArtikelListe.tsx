"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button } from "antd";
import { blatt } from "@/core/export";
import { xlsxHerunterladen } from "@/core/export/client";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { setArtikelAktiv } from "../../../_actions/artikel";
import { setzeAusgeblendeteKategorien } from "../../../_actions/kategorien";
import { artikelSichtbar, type ArtikelFilterZeile } from "../../../_lib/artikelFilter";
import { bestandExportDateiname, bestandExportZeilen } from "../../../_lib/bestandExport";
import { EXCEL_BLATTNAME, EXCEL_FEHLERTEXT, EXCEL_SPALTEN } from "../../../_lib/bestandExportSpalten";
import { kategorieOptionen, kategorieSchluessel, nachKategorie } from "../../../_lib/kategorie";
import type { Einheitenart } from "../../../_lib/konstanten";
import { falte, trifft } from "../../../_lib/suche";
import { ArtikelDrawer } from "../../../_ui/ArtikelDrawer";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { WeitereTaten } from "../../../_ui/fachblatt/WeitereTaten";
import { Ikone } from "../../../_ui/ikonen";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import { SammelDrawer } from "../../../_ui/SammelDrawer";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useTat } from "../../../_ui/useTat";
import { NeuArtikel } from "./NeuArtikel";

/**
 * IDA-538 — DAS HANDLAGER ALS LISTE, nach Kategorie. Vorher fünf Spalten mit je eigenem Filter und
 * Sortierpfeil; gefragt wird hier aber „wie viel ist da, und reicht es?". Was fehlt und was abläuft,
 * hat eigene Ansichten (`LagerKopf`), Einzelheiten stehen im Blatt des Artikels.
 */
export type ArtikelAnzeigeZeile = ArtikelFilterZeile & {
  id: string;
  einheit: string;
  mindestbestand: number;
  /** Zur nächsten Charge; die Liste zeigt ihn nur bei `chargeKritisch`, die Excel-Liste immer. */
  naechsteAblaufText: string | null;
};

type Fahrzeug = { id: string; name: string; kennung: string | null; einheitenart: Einheitenart | null };

const KATEGORIEN_FEHLER = "Die Auswahl konnte nicht gespeichert werden. Versuch es bitte noch einmal.";
const keinAbo = () => () => {};

/** `?artikel=` mitführen, ohne die Seite neu zu laden: der offene Artikel bleibt verlinkbar. */
function adresseSetzen(wert: string | null): void {
  const url = new URL(window.location.href);
  if (url.searchParams.get("artikel") === wert) return;
  if (wert === null) url.searchParams.delete("artikel");
  else url.searchParams.set("artikel", wert);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function ArtikelListe({ zeilen, fahrzeuge, ausgeblendeteKategorien = [], startArtikel }: {
  zeilen: ArtikelAnzeigeZeile[];
  fahrzeuge: Fahrzeug[];
  ausgeblendeteKategorien?: string[];
  startArtikel?: string;
}) {
  const router = useRouter();
  const { tue, sage, leiste } = useTat();
  const [suche, setSuche] = useState("");
  const [offen, setOffen] = useState<string | null>(startArtikel ?? null);
  const [gewuenscht, setGewuenscht] = useState(startArtikel);
  const [neu, setNeu] = useState(false);
  const [neuAngelegt, setNeuAngelegt] = useState<string | null>(null);
  const [aus, setAus] = useState<string[]>(ausgeblendeteKategorien);
  const [kategorienOffen, setKategorienOffen] = useState(false);
  // `null`: kein Auswählen. Sonst die Gewählten, auch über eine neue Suche hinweg.
  const [wahl, setWahl] = useState<ReadonlySet<string> | null>(null);
  const [sammelOffen, setSammelOffen] = useState(false);
  const imBrowser = useSyncExternalStore(keinAbo, () => true, () => false);

  // „Springen zu" wechselt nur den Parameter, die Liste bleibt stehen.
  if (gewuenscht !== startArtikel) {
    setGewuenscht(startArtikel);
    if (startArtikel) setOffen(startArtikel);
  }
  useEffect(() => { adresseSetzen(offen); }, [offen]);

  const kategorien = useMemo(() => kategorieOptionen(zeilen.map((z) => z.kategorie)), [zeilen]);
  const ausMenge = useMemo(() => new Set(aus), [aus]);
  const sichtbar = useMemo(() => zeilen.filter((z) => artikelSichtbar(z, ausMenge)), [zeilen, ausMenge]);
  const gezeigt = useMemo(
    () => sichtbar.filter((z) => trifft(`${z.name} ${z.fach} ${z.kategorie ?? ""} ${z.naechsteCharge?.chargenNr ?? ""}`, suche)),
    [sichtbar, suche],
  );
  const gruppen = useMemo(() => nachKategorie(gezeigt.filter((z) => z.aktiv)), [gezeigt]);
  const ausserDienst = gezeigt.filter((z) => !z.aktiv);
  const verborgen = zeilen.length - sichtbar.length;

  function kategorienSetzen(liste: string[]): void {
    const vorher = aus;
    setAus(liste);
    void setzeAusgeblendeteKategorien({ kategorien: liste })
      .then((r) => { if (!r.ok) { setAus(vorher); sage(r.fehler, true); } })
      .catch(() => { setAus(vorher); sage(KATEGORIEN_FEHLER, true); });
  }

  function excel(): void {
    const inFolge = [...gruppen.flatMap((g) => g.zeilen), ...ausserDienst];
    void xlsxHerunterladen(bestandExportDateiname(new Date()), [blatt(EXCEL_BLATTNAME, EXCEL_SPALTEN, bestandExportZeilen(inFolge))])
      .catch(() => sage(EXCEL_FEHLERTEXT, true));
  }

  function umschalten(id: string): void {
    const w = new Set(wahl);
    if (!w.delete(id)) w.add(id);
    setWahl(w);
  }

  const zurueckholen = (z: ArtikelAnzeigeZeile) => tue(
    () => setArtikelAktiv({ id: z.id, aktiv: true }), `${z.name} ist wieder da`,
    () => () => setArtikelAktiv({ id: z.id, aktiv: false }),
  );

  const zeile = (z: ArtikelAnzeigeZeile) => (
    <Zeile
      key={z.id} id={z.id} name={z.name} neben={falte(z.fach) === falte(z.kategorie ?? "") ? null : z.fach}
      offen={!wahl && z.chargeKritisch ? z.naechsteAblaufText : null} offenRot={z.naechsteAblaufText?.startsWith("abgelaufen")}
      wert={`${z.bestand} ${z.einheit}`.trim()} rot={z.aktiv && z.unterMindest}
      klein={z.mindestbestand > 0 ? `mindestens ${z.mindestbestand}` : undefined}
      {...(wahl ? { an: wahl.has(z.id), onAn: () => umschalten(z.id) } : { onOeffnen: () => setOffen(z.id) })}
    >
      {z.aktiv ? null : <Button aria-label={`${z.name} zurückholen`} onClick={() => zurueckholen(z)}>Zurückholen</Button>}
    </Zeile>
  );

  const alleGewaehlt = wahl !== null && gezeigt.length > 0 && gezeigt.every((z) => wahl.has(z.id));
  const ausgewaehlt = wahl === null ? [] : zeilen.filter((z) => wahl.has(z.id));

  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel, Fach oder Charge" breite={400} />
        {wahl ? (
          <Taten>
            <Button type="primary" disabled={wahl.size === 0} onClick={() => setSammelOffen(true)}>{`${wahl.size} Artikel ändern`}</Button>
            <Button onClick={() => setWahl(alleGewaehlt ? new Set() : new Set([...wahl, ...gezeigt.map((z) => z.id)]))}>{alleGewaehlt ? "Keine" : "Alle"}</Button>
            <Button onClick={() => setWahl(null)}>Abbrechen</Button>
          </Taten>
        ) : (
          <Taten>
            <LinkKnopf href="/auffuellen">Auffüllen</LinkKnopf>
            <LinkKnopf href="/helfer">Entnehmen</LinkKnopf>
            <LinkKnopf href="/verwaltung/inventur">Inventur</LinkKnopf>
            <WeitereTaten
              punkte={[
                { key: "neu", text: "Neuer Artikel", ikone: <Ikone name="plus" groesse={16} />, onClick: () => setNeu(true) },
                { key: "mehrere", text: "Mehrere ändern", ikone: <Icons8Ikone name="edit-note" groesse={16} />, disabled: zeilen.length === 0, onClick: () => setWahl(new Set()) },
                { key: "kategorien", text: "Kategorien ausblenden", ikone: <Icons8Ikone name="eye" groesse={16} />, disabled: kategorien.length === 0, onClick: () => setKategorienOffen(true) },
                { key: "excel", text: "Excel-Liste", ikone: <Ikone name="tabelle" groesse={16} />, disabled: gezeigt.length === 0, onClick: excel },
              ]}
            />
          </Taten>
        )}
      </Leiste>

      {gruppen.map((g) => <Gruppe key={g.schluessel} titel={g.titel}>{g.zeilen.map(zeile)}</Gruppe>)}
      {ausserDienst.length > 0 ? <Gruppe titel="Außer Dienst">{ausserDienst.map(zeile)}</Gruppe> : null}
      {gezeigt.length === 0 ? <Nichts>{zeilen.length === 0 ? "Noch keine Artikel" : "Kein Treffer"}</Nichts> : null}
      {verborgen > 0 ? (
        <div data-testid="kategorien-hinweis">
          <Button onClick={() => kategorienSetzen([])}>{`${verborgen} ausgeblendete zeigen`}</Button>
        </div>
      ) : null}

      <NeuArtikel
        offen={neu} onSchliessen={() => setNeu(false)} kategorien={kategorien.map((o) => o.label)}
        onAngelegt={(id) => { setNeuAngelegt(id); setOffen(id); }}
      />
      {kategorienOffen ? (
        <Blatt titel="Kategorien zeigen" onZu={() => setKategorienOffen(false)}>
          <div>
            {kategorien.map((o) => {
              const an = !ausMenge.has(o.schluessel);
              const zahl = zeilen.filter((z) => z.kategorie && kategorieSchluessel(z.kategorie) === o.schluessel).length;
              return (
                <Zeile
                  key={o.schluessel} name={o.label} klein={`${zahl} Artikel`} an={an}
                  onAn={() => kategorienSetzen(an ? [...aus, o.schluessel] : aus.filter((k) => k !== o.schluessel))}
                />
              );
            })}
          </div>
        </Blatt>
      ) : null}
      {sammelOffen ? (
        <SammelDrawer
          zeilen={ausgewaehlt.map(({ id, name, kategorie, fach, aktiv }) => ({ id, name, kategorie, fach, aktiv }))}
          kategorien={kategorien.map((o) => o.label)}
          onSchliessen={() => setSammelOffen(false)}
          onFertig={(n) => { setSammelOffen(false); setWahl(null); sage(`${n} Artikel geändert`); router.refresh(); }}
        />
      ) : null}
      {offen && imBrowser ? (
        <ArtikelDrawer
          key={offen} id={offen} fahrzeuge={fahrzeuge} kategorien={kategorien.map((o) => o.label)}
          {...(offen === neuAngelegt ? { startReiter: "buchen" as const } : {})}
          onSchliessen={() => { setOffen(null); setNeuAngelegt(null); }}
        />
      ) : null}
      {leiste}
    </>
  );
}
