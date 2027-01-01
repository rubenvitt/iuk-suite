"use client";

import { useState } from "react";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { BlattVorrat } from "../../_lib/lesepfade/fachblatt";
import { fachSchluessel } from "../../_lib/domain/laufweg";
import s from "./fachblatt.module.css";

/**
 * Ein Feld für alles: tippen, antippen, liegt im Fach. Ohne Text stehen zuerst die Geräte da, die
 * noch kein Fach haben.
 */
export function DazuFeld({ fach, vorrat, imFach, nurMaterial, onArtikel, onDing, onNeu }: {
  fach: string; vorrat: BlattVorrat;
  /** Artikel, die hier schon liegen. */
  imFach: ReadonlySet<string>;
  nurMaterial: boolean;
  onArtikel: (a: { id: string; name: string }) => void;
  onDing: (d: BlattVorrat["dinge"][number]) => void;
  onNeu: (name: string) => void;
}) {
  const [text, setText] = useState("");
  const [offen, setOffen] = useState(false);
  const t = text.trim().toLocaleLowerCase("de");
  const dinge = nurMaterial ? [] : vorrat.dinge
    .filter((d) => d.fach === null || fachSchluessel(d.fach) !== fachSchluessel(fach))
    .filter((d) => (t ? `${d.name} ${d.nr ?? ""}`.toLocaleLowerCase("de").includes(t) : d.hier && d.fach === null))
    .sort((a, b) => Number(b.hier) - Number(a.hier)).slice(0, 5);
  const artikel = t
    ? vorrat.artikel.filter((a) => !imFach.has(a.id) && a.name.toLocaleLowerCase("de").includes(t))
      .sort((a, b) => Number(b.name.toLocaleLowerCase("de").startsWith(t)) - Number(a.name.toLocaleLowerCase("de").startsWith(t))).slice(0, 6)
    : [];
  const genau = vorrat.artikel.some((a) => a.name.trim().toLocaleLowerCase("de") === t);
  const aehnlich = t !== "" && vorrat.artikel.some((a) => a.name.toLocaleLowerCase("de").includes(t));
  const leere = () => { setText(""); setOffen(false); };
  const wahl: { key: string; zeichen: "heart-pulse" | "wind" | "package" | "plus"; name: string; neben: string; tu: () => void }[] = [
    ...dinge.map((d) => ({
      key: `${d.art}-${d.id}`, zeichen: d.art === "flasche" ? "wind" as const : "heart-pulse" as const, name: [d.name, d.nr].filter(Boolean).join(" "),
      neben: d.hier ? d.fach ?? "ohne Fach" : d.ort, tu: () => onDing(d),
    })),
    ...artikel.map((a) => ({ key: a.id, zeichen: "package" as const, name: a.name, neben: "", tu: () => onArtikel(a) })),
    ...(t && !genau ? [{ key: "neu", zeichen: "plus" as const, name: `„${text.trim()}“ neu anlegen`, neben: "", tu: () => onNeu(text.trim()) }] : []),
  ];
  const nimm = (w: (typeof wahl)[number]) => { w.tu(); leere(); };
  return (
    <div className={s.dazu} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOffen(false); }}>
      <Icons8Ikone name="plus" groesse={18} />
      <input
        value={text} aria-label={nurMaterial ? "Material hinzufügen" : "Material oder Gerät hinzufügen"}
        placeholder={nurMaterial ? "Material hinzufügen" : "Material oder Gerät hinzufügen"} autoComplete="off"
        onFocus={() => setOffen(true)}
        onChange={(e) => { setText(e.target.value); setOffen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") leere();
          // Enter legt nichts Neues an, solange ein ähnlicher Artikel da ist, auch wenn er hier schon liegt.
          if (e.key === "Enter" && wahl[0]) { e.preventDefault(); if (wahl[0].key !== "neu" || !aehnlich) nimm(wahl[0]); }
        }}
      />
      {offen && wahl.length > 0 ? (
        <div className={s.vorschlag} data-rolle="vorschlaege">
          {wahl.map((w) => (
            <button key={w.key} type="button" onClick={() => nimm(w)}>
              <Icons8Ikone name={w.zeichen} groesse={18} /><span>{w.name}</span>{w.neben ? <small>{w.neben}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
