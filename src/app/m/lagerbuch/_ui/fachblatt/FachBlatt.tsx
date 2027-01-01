"use client";

import { useState, type ReactNode } from "react";
import { Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { UMRISS_LABEL, UMRISSE } from "../../_lib/domain/grundriss";
import { fachSchluessel } from "../../_lib/domain/laufweg";
import type { FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import type { Verbunden } from "../../_lib/lesepfade/karten";
import { verschiebe } from "../../_lib/reihenfolge";
import { useAdressParameter } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/useAdressParameter";
import { Ikone } from "../ikonen";
import p from "../pillen.module.css";
import { FachInhalt } from "./FachInhalt";
import { Meldeleiste } from "./Meldeleiste";
import { PositionBlatt, type BlattBestand } from "./PositionBlatt";
import { Skizze } from "./Skizze";
import { teilKennung, Umlegen, type Teil } from "./Umlegen";
import { useFachpflege } from "./useFachpflege";
import { VerbundeneEinheiten } from "./VerbundeneEinheiten";
import s from "./fachblatt.module.css";

/** Steht in der Adresse (`?fach=`), wenn „Ohne Fach" offen ist. */
const OHNE = "-";

const aufzaehlung = (namen: readonly string[]) =>
  namen.length > 3 ? `${namen.slice(0, 2).join(", ")} und ${namen.length - 2} weitere`
    : namen.length > 1 ? `${namen.slice(0, -1).join(", ")} und ${namen.at(-1)}` : namen[0] ?? "";

function mitNamen(daten: FachBlattDaten, von: string, zu: string): FachBlattDaten {
  const um = <T extends { fach: string | null }>(teile: T[]) => teile.map((t) => (t.fach !== null && fachSchluessel(t.fach) === fachSchluessel(von) ? { ...t, fach: zu } : t));
  return {
    ...daten,
    faecher: daten.faecher.map((f) => (f.name === von ? { ...f, name: zu } : f)),
    positionen: um(daten.positionen), dinge: um(daten.dinge), plomben: um(daten.plomben),
    sortierbar: daten.sortierbar.map((f) => (f === von ? zu : f)),
  };
}

/**
 * IDA-538 — DAS FACHBLATT: links der Grundriss mit den Fächern, rechts, was im gewählten Fach ist.
 * Ein Fahrzeug, eine Tasche und eine Vorlage werden hier gleich gepflegt. Gespeichert wird beim Tun;
 * die Meldung unten trägt „Rückgängig" und „Für alle".
 *
 * `liste` ist die zweite Ansicht derselben Einheit: alles in einer durchsuchbaren Tabelle.
 */
export function FachBlatt({ daten: geladen, bestand = null, liste = null, verbunden = null }: {
  daten: FachBlattDaten; bestand?: BlattBestand | null; liste?: ReactNode;
  /** Nur an einer Vorlage: wer sie nutzt. */
  verbunden?: Verbunden | null;
}) {
  // Ein Name gilt ab dem Speichern, nicht erst, wenn das Blatt neu geladen ist: sonst träfe der nächste Griff das alte Fach.
  const [umbenannt, setUmbenannt] = useState<{ von: string; zu: string } | null>(null);
  if (umbenannt && geladen.faecher.some((f) => f.name === umbenannt.zu)) setUmbenannt(null);
  const daten = umbenannt ? mitNamen(geladen, umbenannt.von, umbenannt.zu) : geladen;
  const istV = daten.ziel.art === "vorlage";
  const pflege = useFachpflege(daten.ziel, daten.vorlage ? { name: daten.vorlage.name, geteilt: daten.vorlageGeteilt } : null);
  const [reiter, setzeReiter] = useAdressParameter("reiter", "neuer-eintrag");
  const [status] = useAdressParameter("status", "ersetzen");
  const [fachRoh, setzeFach] = useAdressParameter("fach", "ersetzen");
  const [ordnen, setOrdnen] = useState(false);
  const [neu, setNeu] = useState<string | null>(null);
  const [position, setPosition] = useState<string | null>(null);

  const ohneFach: Teil[] = [
    ...daten.dinge.filter((d) => d.fach === null).map((d) => ({ art: d.art, id: d.id, name: d.name, neben: d.nr })),
    ...daten.plomben.filter((x) => x.fach === null && x.aktiv).map((x) => ({ art: "plombe" as const, id: x.id, name: x.bezeichnung, neben: "Plombe" })),
  ];
  const [wahl, setWahl] = useState<Set<string>>(() => new Set(ohneFach.slice(0, 1).map(teilKennung)));
  const gewaehlt = ohneFach.filter((t) => wahl.has(teilKennung(t)));

  const index = fachRoh === null ? -1 : daten.faecher.findIndex((f) => fachSchluessel(f.name) === fachSchluessel(fachRoh));
  const zeigOhne = ohneFach.length > 0 && !ordnen && (fachRoh === OHNE || (fachRoh === null && daten.faecher.length === 0) || (fachRoh === null && ohneFach.length > 0));
  const fachIndex = zeigOhne ? -1 : Math.max(0, index);
  const fach = fachIndex >= 0 ? daten.faecher[fachIndex] ?? null : null;
  const auch = daten.auchAuf.length > 0 ? `, auch auf ${aufzaehlung(daten.auchAuf)}` : "";
  const zeigListe = liste !== null && !ordnen && (reiter === "liste" || reiter === "bestand" || (reiter === null && status !== null));
  const offen = position === null ? null : daten.positionen.find((x) => x.id === position) ?? null;

  const waehle = (name: string) => { setNeu(null); setzeFach(name); };
  const anlegen = () => void pflege.tue({ art: "fach-neu" }, (w) => `${w.fach} angelegt${auch}`).then((w) => {
    if (!w?.fach) return;
    setNeu(w.fach);
    setzeFach(w.fach);
  });
  const lege = (ziel: string | null) => {
    if (gewaehlt.length === 0 || ziel === null) return;
    const rest = ohneFach.filter((t) => !wahl.has(teilKennung(t)));
    void pflege.tue(
      { art: "legen", fach: ziel, dinge: gewaehlt.map(({ art, id }) => ({ art, id })) },
      `${gewaehlt.length === 1 ? gewaehlt[0]!.name : `${gewaehlt.length} Teile`} in ${ziel}`,
    ).then((w) => {
      if (!w) return;
      setWahl(new Set(rest.slice(0, 1).map(teilKennung)));
      setzeFach(rest.length > 0 ? OHNE : ziel);
    });
  };

  return (
    <div data-rolle="fachblatt" aria-busy={pflege.laeuft || undefined}>
      {ordnen ? (
        <>
          <div className={s.ansicht}>
            <div className={p.pillen} role="group" aria-label="Umriss">
              {UMRISSE.map((u) => (
                <button key={u} type="button" className={p.pille} aria-pressed={daten.umriss === u} onClick={() => { if (daten.umriss !== u) void pflege.tue({ art: "umriss", umriss: u }, `${UMRISS_LABEL[u]}${auch}`); }}>{UMRISS_LABEL[u]}</button>
              ))}
            </div>
            <div className={s.taten}>
              {daten.faecher.length > 1 ? <Button onClick={() => void pflege.tue({ art: "rundgang" }, `Als Rundgang geordnet${auch}`)}>Als Rundgang ordnen</Button> : null}
              <Button type="primary" onClick={() => setOrdnen(false)}>Fertig</Button>
            </div>
          </div>
          {daten.auchAuf.length > 0 ? (
            <div className={s.gilt} data-rolle="gilt-auch">
              <span>{`Gilt auch für ${aufzaehlung(daten.auchAuf)}`}</span>
              {istV ? null : <Button onClick={() => void pflege.tue({ art: "nur-hier" }, `${daten.name} hat jetzt eigene Fächer`)}>{`Nur ${daten.name} ändern`}</Button>}
            </div>
          ) : null}
        </>
      ) : (
        <div className={s.ansicht}>
          {liste === null ? <span /> : (
            <div className={p.pillen} role="group" aria-label="Ansicht">
              <button type="button" className={p.pille} aria-pressed={!zeigListe} onClick={() => setzeReiter(status === null ? null : "faecher")}>Fächer</button>
              <button type="button" className={p.pille} aria-pressed={zeigListe} onClick={() => { setPosition(null); setzeReiter("liste"); }}>Liste</button>
            </div>
          )}
          {zeigListe || daten.faecher.length === 0 ? null : (
            <Button icon={<Icons8Ikone name="layout" groesse={18} />} onClick={() => { pflege.schliesse(); setOrdnen(true); }}>Anordnen</Button>
          )}
        </div>
      )}
      {zeigListe ? liste : (
        <div className={s.blatt}>
          <div className={s.links}>
            {daten.faecher.length > 0 ? (
              <Skizze
                faecher={daten.faecher} umriss={daten.umriss} wahl={fach?.name ?? null} ziel={zeigOhne && gewaehlt.length > 0}
                onWahl={(name) => (zeigOhne && gewaehlt.length > 0 ? lege(name) : waehle(name))}
                onKasten={ordnen ? (name, kasten) => void pflege.tue({ art: "kasten", fach: name, kasten }, `${name} verschoben${auch}`) : undefined}
              />
            ) : null}
            <ol className={s.faecher} data-ordnen={ordnen || undefined} aria-label="Fächer">
              {ohneFach.length > 0 && !ordnen ? (
                <li>
                  <button type="button" className={`${s.fachKnopf} ${s.ohne}`} aria-current={zeigOhne || undefined} onClick={() => waehle(OHNE)}>
                    <span className={s.nr}>{ohneFach.length}</span><span>Ohne Fach</span>
                  </button>
                </li>
              ) : null}
              {daten.faecher.map((f, i) => (
                <li key={f.name}>
                  <button type="button" className={s.fachKnopf} aria-current={i === fachIndex || undefined} onClick={() => waehle(f.name)}>
                    <span className={s.nr}>{i + 1}</span><span>{f.name}</span>
                    <small className={f.hinweis ? s.rot : undefined}>{f.hinweis ?? (f.anzahl || "leer")}</small>
                  </button>
                  {ordnen ? (
                    <span className={s.pfeile}>
                      {([[-1, "nach-oben", "früher"], [1, "nach-unten", "später"]] as const).map(([richtung, zeichen, wort]) => (
                        <button
                          key={wort} type="button" className={s.rund} aria-label={`${f.name} ${wort}`} disabled={!daten.faecher[i + richtung]}
                          onClick={() => void pflege.tue({ art: "fach-folge", faecher: verschiebe(daten.faecher.map((x) => x.name), i, richtung) }, `Reihenfolge geändert${auch}`)}
                        ><Ikone name={zeichen} groesse={18} /></button>
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
              <li>
                <button type="button" className={s.fachKnopf} onClick={anlegen}><span className={s.plus}><Ikone name="plus" groesse={18} /></span><span>Fach</span></button>
              </li>
            </ol>
          </div>
          <div className={s.rechts}>
            {zeigOhne ? (
              <section className={s.inhalt} data-rolle="ohne-fach" aria-label="Ohne Fach">
                <header><h2>Ohne Fach</h2></header>
                <Umlegen teile={ohneFach} wahl={wahl} onWahl={setWahl} ziele={daten.faecher.map((f, i) => ({ name: f.name, nr: i + 1 }))} onZiel={lege} />
              </section>
            ) : fach ? (
              <FachInhalt
                key={fach.name} daten={daten} fach={fach} nr={fachIndex + 1} ordnen={ordnen} neu={neu === fach.name} pflege={pflege} auch={auch}
                onPosition={(id) => { pflege.schliesse(); setPosition(id); }} onFach={(name) => { setNeu(null); setzeFach(name); }}
                onName={(zu) => { setNeu(null); setUmbenannt({ von: fach.name, zu }); setzeFach(zu); }}
              />
            ) : (
              <section className={`${s.inhalt} ${s.leer}`}><h2>Noch kein Fach</h2><Button type="primary" icon={<Ikone name="plus" groesse={16} />} onClick={anlegen}>Fach anlegen</Button></section>
            )}
          </div>
        </div>
      )}
      {verbunden && !ordnen ? <VerbundeneEinheiten daten={verbunden} pflege={pflege} /> : null}
      {offen ? (
        <PositionBlatt key={offen.id} daten={daten} position={offen} bestand={bestand} pflege={pflege} onSchliessen={() => setPosition(null)} onFach={setzeFach} />
      ) : null}
      <Meldeleiste pflege={pflege} />
    </div>
  );
}
