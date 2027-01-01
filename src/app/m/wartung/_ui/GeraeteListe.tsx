"use client";

import { useState } from "react";
import { Button, Input } from "antd";
import { Filterchips } from "@/core/filterchips/Filterchips";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Ruhezustand } from "@/core/ruhe/Ruhezustand";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { STUFE_TEXT, ZUSTAND_TEXT } from "../_lib/fristen";
import { passtGeraet, type GeraeteFilter } from "../_lib/geraeteFilter";
import type { FahrzeugWahl } from "../_lib/fahrzeugsuche";
import type { BekannteOrte, GeraetZeile } from "../_lib/typen";
import { GeraetKachel, nachOrt } from "./bausteine";
import type { ArtAuswahl } from "./auswahl";
import { GeraetAnlegen } from "./GeraetAnlegen";
import { GruppenFilter } from "./GruppenFilter";
import { LagerbuchUebernahme, type UebernehmbaresGeraet } from "./LagerbuchUebernahme";
import p from "./pult.module.css";

const LAGEN = ["alle", "ueberfaellig", "bald", "mangel", "defekt", "unterwegs"] as const;
type Lage = (typeof LAGEN)[number];
const LAGE_TEXT: Record<Lage, string> = {
  alle: "Alle", ueberfaellig: STUFE_TEXT.ueberfaellig, bald: "Bald fällig", mangel: "Mit Mangel", defekt: ZUSTAND_TEXT.defekt, unterwegs: "Unterwegs",
};
const FILTER: Record<Exclude<Lage, "alle" | "unterwegs">, GeraeteFilter> = {
  ueberfaellig: { frist: "ueberfaellig", zustand: null }, bald: { frist: "bald", zustand: null },
  mangel: { frist: null, zustand: "mangel" }, defekt: { frist: null, zustand: "defekt" },
};
const passt = (g: GeraetZeile, l: Lage): boolean => (l === "alle" ? true : l === "unterwegs" ? g.unterwegs || g.imEinsatz : passtGeraet(g, FILTER[l]));

/** Schreibt die Auswahl in die Adresse, ohne die Seite neu zu laden; `gruppe` bleibt. */
function inAdresse(l: Lage) {
  const q = new URLSearchParams(window.location.search);
  q.delete("frist");
  q.delete("zustand");
  if (l === "ueberfaellig" || l === "bald") q.set("frist", l);
  if (l === "mangel" || l === "defekt") q.set("zustand", l);
  const s = q.toString();
  window.history.replaceState(null, "", s ? `${window.location.pathname}?${s}` : window.location.pathname);
}

/** Alle Geräte nach ihrem Ort (IDA-520). Verwalter öffnen die Akte, alle anderen die Seite am Gerät. */
export function GeraeteListe({ zeilen, arten, gruppen, orte, fahrzeuge, verwalter, gruppenWahl, gewaehlt, filter, lagerbuch = [] }: {
  zeilen: GeraetZeile[];
  arten: ArtAuswahl[];
  /** Gruppen, die diese Person verwaltet — leer heißt: nur ansehen und warten. */
  gruppen: { id: string; name: string }[];
  orte: BekannteOrte;
  fahrzeuge: FahrzeugWahl[];
  verwalter: boolean;
  gruppenWahl: { id: string; name: string }[];
  gewaehlt: string | null;
  /** Aus `?frist=` und `?zustand=` (IDA-381). */
  filter: GeraeteFilter;
  /** IDA-477: Geräte des Lagerbuchs ohne Akte, die sich übernehmen lassen (nur für Verwaltende). */
  lagerbuch?: UebernehmbaresGeraet[];
}) {
  const [dialog, setDialog] = useState<"neu" | "lagerbuch" | null>(null);
  const [suche, setSuche] = useState("");
  const [lage, setLage] = useState<Lage>(filter.frist ?? (filter.zustand === "ok" ? null : filter.zustand) ?? "alle");
  const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (g: GeraetZeile) => [g.name, g.ort, g.fach, g.kurz, g.gruppeName, g.artEinzahl, g.hersteller, g.typ, g.seriennr, g.hiorgId].join(" ").toLowerCase();
  const liste = zeilen.filter((g) => passt(g, lage) && worte.every((w) => text(g).includes(w)));
  const lagen = LAGEN.filter((l) => l === "alle" || l === lage || zeilen.some((g) => passt(g, l)));

  return (
    <div className={p.pult}>
      <Seitenkopf
        titel="Geräte"
        aktionen={(
          <>
            {zeilen.length > 0 && <Input className={p.suche} allowClear prefix={<Icons8Ikone name="search" groesse={16} />} placeholder="Gerät suchen" aria-label="Gerät suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />}
            {lagerbuch.length > 0 && <Button icon={<Icons8Ikone name="download" groesse={16} />} onClick={() => setDialog("lagerbuch")}>Aus dem Lagerbuch</Button>}
            {verwalter && gruppen.length > 0 && <Button type="primary" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => setDialog("neu")}>Gerät anlegen</Button>}
          </>
        )}
      />
      {dialog === "lagerbuch" && <LagerbuchUebernahme geraete={lagerbuch} gruppen={gruppen} arten={arten} gewaehlt={gewaehlt} onSchliessen={() => setDialog(null)} />}
      {dialog === "neu" && <GeraetAnlegen gruppen={gruppen} gewaehlt={gewaehlt} arten={arten} orte={orte} fahrzeuge={fahrzeuge} onSchliessen={() => setDialog(null)} />}
      {(gruppenWahl.length > 1 || lagen.length > 1) && (
        <div>
          <GruppenFilter wahl={gruppenWahl} gewaehlt={gewaehlt} />
          {lagen.length > 1 && (
            <Filterchips<Lage>
              aria-label="Zustand und Frist" wert={lage}
              onChange={(l) => { setLage(l); inAdresse(l); }}
              optionen={lagen.map((l) => ({ wert: l, label: LAGE_TEXT[l], anzahl: l === "alle" ? undefined : zeilen.filter((g) => passt(g, l)).length }))}
            />
          )}
        </div>
      )}
      {liste.length === 0 && (zeilen.length === 0 ? <Ruhezustand figur="wartung" titel="Noch keine Geräte" /> : <p className={p.leise}>Keine Geräte mit dieser Auswahl.</p>)}
      {nachOrt(liste).map((o) => (
        <section key={`${o.ortArt} ${o.ort}`} className={p.teil} aria-label={o.ort}>
          <h2><Icons8Ikone name={o.ortArt === "fahrzeug" ? "truck" : "warehouse"} groesse={20} /> {o.ort}</h2>
          <div className={p.gitter}>{o.geraete.map((g) => <GeraetKachel key={g.id} g={g} href={verwalter ? `/geraete/${g.id}` : `/g/${g.id}`} von="geraete" />)}</div>
        </section>
      ))}
    </div>
  );
}
