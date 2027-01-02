"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { FAHRZEUG_UMRISSE, istEigen, taschenBuchstabe, TASCHEN_UMRISSE, umrissLabel, type EigenerUmriss, type TaschenUmriss, type Umriss } from "../../_lib/domain/grundriss";
import { fachSchluessel } from "../../_lib/domain/laufweg";
import { jeOrt, kurzName, nameInTasche, voller } from "../../_lib/domain/taschen";
import type { BlattFach, FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import type { Verbunden } from "../../_lib/lesepfade/karten";
import { verschiebe } from "../../_lib/reihenfolge";
import { useAdressParameter } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/useAdressParameter";
import { Ikone } from "../ikonen";
import p from "../pillen.module.css";
import { FaecherVerschieben } from "./FaecherVerschieben";
import { FachInhalt } from "./FachInhalt";
import { Meldeleiste } from "./Meldeleiste";
import { PositionBlatt, type BlattBestand } from "./PositionBlatt";
import { Skizze } from "./Skizze";
import { teilKennung, Umlegen, type Teil } from "./Umlegen";
import { UmrissZeichnen } from "./UmrissZeichnen";
import { useFachpflege } from "./useFachpflege";
import { VerbundeneEinheiten } from "./VerbundeneEinheiten";
import s from "./fachblatt.module.css";

/** Steht in der Adresse (`?fach=`), wenn „Ohne Fach" offen ist. */
const OHNE = "-";
/** Das Fahrzeug selbst, solange alle seine Fächer in Taschen sind. */
const FAHRZEUG = "+";

const aufzaehlung = (namen: readonly string[]) =>
  namen.length > 3 ? `${namen.slice(0, 2).join(", ")} und ${namen.length - 2} weitere`
    : namen.length > 1 ? `${namen.slice(0, -1).join(", ")} und ${namen.at(-1)}` : namen[0] ?? "";

function mitNamen(daten: FachBlattDaten, von: string, zu: string): FachBlattDaten {
  // Heißt eine Tasche anders, heißen es ihre Fächer auch (IDA-540).
  const tasche = daten.faecher.find((f) => f.name === von)?.umriss ? von : null;
  const neu = new Map(daten.faecher.flatMap((f) => (f.name === von ? [[fachSchluessel(von), zu] as const]
    : tasche && f.tasche === tasche ? [[fachSchluessel(f.name), nameInTasche(zu, kurzName(f.name, tasche) ?? f.name)] as const] : [])));
  const name = (alt: string) => neu.get(fachSchluessel(alt)) ?? alt;
  const um = <T extends { fach: string | null }>(teile: T[]) => teile.map((t) => (t.fach === null ? t : { ...t, fach: name(t.fach) }));
  return {
    ...daten,
    faecher: daten.faecher.map((f) => ({ ...f, name: name(f.name), tasche: f.tasche === null ? null : name(f.tasche) })),
    positionen: um(daten.positionen), dinge: um(daten.dinge), plomben: um(daten.plomben),
    sortierbar: daten.sortierbar.map(name),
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
  /** IDA-545: der Umriss dieses Orts wird gezeichnet. */
  const [zeichnen, setZeichnen] = useState(false);
  /** IDA-542: die markierten Fächer, solange ganze Fächer umgehängt werden. */
  const [umhaengen, setUmhaengen] = useState<ReadonlySet<string> | null>(null);
  const [neu, setNeu] = useState<string | null>(null);
  const [position, setPosition] = useState<string | null>(null);

  const ohneFach: Teil[] = [
    ...daten.dinge.filter((d) => d.fach === null).map((d) => ({ art: d.art, id: d.id, name: d.name, neben: d.nr })),
    ...daten.plomben.filter((x) => x.fach === null && x.aktiv).map((x) => ({ art: "plombe" as const, id: x.id, name: x.bezeichnung, neben: "Plombe" })),
  ];
  const [wahl, setWahl] = useState<Set<string>>(() => new Set(ohneFach.slice(0, 1).map(teilKennung)));
  const gewaehlt = ohneFach.filter((t) => wahl.has(teilKennung(t)));

  const index = fachRoh === null ? -1 : daten.faecher.findIndex((f) => fachSchluessel(f.name) === fachSchluessel(fachRoh));
  const zeigOhne = ohneFach.length > 0 && !ordnen && !umhaengen && (fachRoh === OHNE || (fachRoh === null && daten.faecher.length === 0) || (fachRoh === null && ohneFach.length > 0));
  const fachIndex = zeigOhne || fachRoh === FAHRZEUG ? -1 : Math.max(0, index);
  const fach = fachIndex >= 0 ? daten.faecher[fachIndex] ?? null : null;
  const auch = daten.auchAuf.length > 0 ? `, auch auf ${aufzaehlung(daten.auchAuf)}` : "";
  const zeigListe = liste !== null && !ordnen && !umhaengen && (reiter === "liste" || reiter === "bestand" || (reiter === null && status !== null));
  const offen = position === null ? null : daten.positionen.find((x) => x.id === position) ?? null;

  /*
   * IDA-540 — DIE ORTE: das Fahrzeug und jede Tasche. Welcher gezeigt wird, folgt aus dem gewählten
   * Fach; die Tasche selbst steht für alles, was in ihr noch kein Fach hat.
   */
  const gefuellt = jeOrt(daten.faecher, (f) => f.tasche);
  const orte = gefuellt.some((o) => o.tasche === null) ? gefuellt : [{ tasche: null, faecher: [] }, ...gefuellt];
  const ort = fach?.tasche ?? null;
  const tasche = ort === null ? null : daten.faecher.find((f) => f.umriss && f.name === ort) ?? null;
  const imOrt = orte.find((o) => o.tasche === ort)?.faecher.filter((f) => !f.umriss) ?? [];
  const taschen = ort === null ? orte.flatMap((o) => o.faecher.filter((f) => f.umriss)) : [];
  // Der Grundriss behält gezogene Kästen, bis neue Daten da sind; er braucht dafür dieselbe Liste.
  const kaesten = useMemo(() => [
    ...daten.faecher.filter((f) => f.tasche === ort && !f.umriss).map((f) => ({ ...f, anzeige: kurzName(f.name, ort) ?? f.name })),
    ...(ort === null ? daten.faecher.filter((f) => f.umriss).map((f) => ({ ...f, hinweis: f.ganz?.hinweis ?? null, istTasche: true })) : []),
  ], [daten, ort]);
  /** Beim Anordnen: die angefasste Tasche. Sie zu ziehen öffnet sie nicht. */
  const [gegriffen, setGegriffen] = useState<string | null>(null);
  const fahrzeugZuerst = orte.findIndex((o) => o.tasche === null) <= 0;
  /** Die Fächer zum Hineinlegen: erst die von hier, dann die übrigen mit ihrem Ort. */
  const ziele = [
    ...imOrt.map((f, i) => ({ name: f.name, nr: i + 1, text: kurzName(f.name, ort) ?? f.name })),
    ...daten.faecher.filter((f) => f.tasche !== ort && !f.umriss).map((f) => ({ name: f.name, nr: null, text: voller(f.name, f.tasche) })),
  ];
  const ordne = (neu: typeof orte) => void pflege.tue({ art: "fach-folge", faecher: neu.flatMap((o) => o.faecher.map((f) => f.name)) }, `Reihenfolge geändert${auch}`);
  const schiebeFach = (i: number, richtung: -1 | 1) => ordne(orte.map((o) => (o.tasche !== ort ? o
    : { ...o, faecher: [...verschiebe(imOrt, i, richtung), ...o.faecher.filter((f) => f.umriss)] })));
  const ortIndex = (f: BlattFach) => orte.findIndex((o) => o.tasche === f.name);

  const waehle = (name: string) => { setNeu(null); setzeFach(name); };
  const anlegen = () => void pflege.tue({ art: "fach-neu", ...(ort === null ? {} : { tasche: ort }) }, (w) => `${kurzName(w.fach ?? "", ort)} angelegt${auch}`).then((w) => {
    if (!w?.fach) return;
    setNeu(w.fach);
    setzeFach(w.fach);
  });
  const lege = (ziel: string | null) => {
    if (gewaehlt.length === 0 || ziel === null) return;
    const rest = ohneFach.filter((t) => !wahl.has(teilKennung(t)));
    const wohin = daten.faecher.find((f) => f.name === ziel);
    void pflege.tue(
      { art: "legen", fach: ziel, dinge: gewaehlt.map(({ art, id }) => ({ art, id })) },
      `${gewaehlt.length === 1 ? gewaehlt[0]!.name : `${gewaehlt.length} Teile`} in ${voller(ziel, wohin?.tasche)}`,
    ).then((w) => {
      if (!w) return;
      setWahl(new Set(rest.slice(0, 1).map(teilKennung)));
      setzeFach(rest.length > 0 ? OHNE : ziel);
    });
  };

  const taschenZeilen = taschen.map((f) => (
    <li key={f.name}>
      <button type="button" className={s.fachKnopf} aria-current={f === fach || undefined} onClick={() => waehle(f.name)}>
        <span className={s.nr} data-tasche>{taschenBuchstabe(f.umriss!)}</span><span>{f.name}</span>
        <small className={f.ganz?.hinweis ? s.rot : undefined}>{f.ganz?.hinweis ?? (f.ganz?.anzahl || "leer")}</small>
      </button>
      {ordnen ? (
        <span className={s.pfeile}>
          {([[-1, "nach-oben", "früher"], [1, "nach-unten", "später"]] as const).map(([richtung, zeichen, wort]) => (
            <button
              key={wort} type="button" className={s.rund} aria-label={`${f.name} ${wort}`} disabled={!orte[ortIndex(f) + richtung]}
              onClick={() => ordne(verschiebe(orte, ortIndex(f), richtung))}
            ><Ikone name={zeichen} groesse={18} /></button>
          ))}
        </span>
      ) : null}
    </li>
  ));

  const giltAuch = daten.auchAuf.length > 0 ? (
    <div className={s.gilt} data-rolle="gilt-auch">
      <span>{`Gilt auch für ${aufzaehlung(daten.auchAuf)}`}</span>
      {istV ? null : <Button onClick={() => void pflege.tue({ art: "nur-hier" }, `${daten.name} hat jetzt eigene Fächer`)}>{`Nur ${daten.name} ändern`}</Button>}
    </div>
  ) : null;
  const umriss = tasche?.umriss ?? daten.umriss;
  const setzeUmriss = (u: Umriss) => pflege.tue(
    // Der Server prüft, dass eine Tasche nur den Umriss einer Tasche bekommt.
    tasche ? { art: "tasche-umriss", fach: tasche.name, umriss: u as TaschenUmriss | EigenerUmriss } : { art: "umriss", umriss: u },
    `${umrissLabel(u)}${auch}`,
  );
  const starteUmhaengen = (namen: string[]) => { pflege.schliesse(); setUmhaengen(new Set(namen)); };

  if (zeichnen) {
    return (
      <div data-rolle="fachblatt" aria-busy={pflege.laeuft || undefined}>
        {giltAuch}
        <UmrissZeichnen
          start={umriss} faecher={kaesten} laeuft={pflege.laeuft} onAbbrechen={() => setZeichnen(false)}
          onFertig={(u) => void setzeUmriss(u).then((w) => { if (w) setZeichnen(false); })}
        />
        <Meldeleiste pflege={pflege} />
      </div>
    );
  }

  return (
    <div data-rolle="fachblatt" aria-busy={pflege.laeuft || undefined}>
      {ordnen ? (
        <>
          <div className={s.ansicht}>
            <div className={p.pillen} role="group" aria-label="Umriss">
              {(tasche ? TASCHEN_UMRISSE : [...new Set<Umriss>([...(daten.istTasche ? TASCHEN_UMRISSE : FAHRZEUG_UMRISSE), ...(istEigen(daten.umriss) ? [] : [daten.umriss]), "ohne"])]).map((u) => (
                <button key={u} type="button" className={p.pille} aria-pressed={umriss === u} onClick={() => { if (umriss !== u) void setzeUmriss(u); }}>{umrissLabel(u)}</button>
              ))}
              <button type="button" className={p.pille} aria-pressed={istEigen(umriss)} disabled={pflege.laeuft} onClick={() => { pflege.schliesse(); setZeichnen(true); }}>Eigener Umriss</button>
            </div>
            <div className={s.taten}>
              {ort === null && imOrt.length > 1 ? <Button onClick={() => void pflege.tue({ art: "rundgang" }, `Als Rundgang geordnet${auch}`)}>Als Rundgang ordnen</Button> : null}
              <Button type="primary" onClick={() => setOrdnen(false)}>Fertig</Button>
            </div>
          </div>
          {giltAuch}
        </>
      ) : umhaengen ? giltAuch : (
        <div className={s.ansicht}>
          {liste === null ? <span /> : (
            <div className={p.pillen} role="group" aria-label="Ansicht">
              <button type="button" className={p.pille} aria-pressed={!zeigListe} onClick={() => setzeReiter(status === null ? null : "faecher")}>Fächer</button>
              <button type="button" className={p.pille} aria-pressed={zeigListe} onClick={() => { setPosition(null); setzeReiter("liste"); }}>Liste</button>
            </div>
          )}
          {zeigListe || daten.faecher.length === 0 ? null : (
            <div className={s.taten}>
              {daten.istTasche || daten.faecher.every((f) => f.umriss) ? null : (
                <Button icon={<Ikone name="auf-ab" groesse={16} />} onClick={() => starteUmhaengen([])}>Fächer verschieben</Button>
              )}
              <Button icon={<Icons8Ikone name="layout" groesse={18} />} onClick={() => { pflege.schliesse(); setOrdnen(true); }}>Anordnen</Button>
            </div>
          )}
        </div>
      )}
      {!zeigListe && orte.some((o) => o.tasche !== null) ? (
        <div className={`${p.pillen} ${s.orte}`} role="group" aria-label="Ort" data-rolle="orte">
          {orte.map((o) => o.tasche).map((o) => (
            <button
              key={o ?? ""} type="button" className={p.pille} aria-pressed={ort === o}
              onClick={() => waehle(o ?? daten.faecher.find((f) => f.tasche === null)?.name ?? FAHRZEUG)}
            >{o ?? daten.name}</button>
          ))}
        </div>
      ) : null}
      {zeigListe ? liste : (
        <div className={s.blatt}>
          <div className={s.links}>
            {daten.faecher.length > 0 ? (
              <Skizze
                faecher={kaesten}
                umriss={umriss} wahl={(ordnen && ort === null ? gegriffen : null) ?? fach?.name ?? null} markiert={umhaengen ?? undefined} titel={ort ?? "Grundriss"} ziel={zeigOhne && gewaehlt.length > 0}
                onWahl={(name) => {
                  const istTasche = taschen.some((f) => f.name === name);
                  setGegriffen(ordnen && istTasche ? name : null);
                  if (ordnen && istTasche) return;
                  if (umhaengen && !istTasche) {
                    const w = new Set(umhaengen);
                    if (!w.delete(name)) w.add(name);
                    setUmhaengen(w);
                    return;
                  }
                  if (zeigOhne && gewaehlt.length > 0) lege(name);
                  else waehle(name);
                }}
                onKasten={ordnen ? (name, kasten) => void pflege.tue({ art: "kasten", fach: name, kasten }, `${kurzName(name, ort) ?? name} verschoben${auch}`) : undefined}
              />
            ) : null}
            {umhaengen ? null : <ol className={s.faecher} data-ordnen={ordnen || undefined} aria-label="Fächer">
              {ohneFach.length > 0 && !ordnen && ort === null ? (
                <li>
                  <button type="button" className={`${s.fachKnopf} ${s.ohne}`} aria-current={zeigOhne || undefined} onClick={() => waehle(OHNE)}>
                    <span className={s.nr}>{ohneFach.length}</span><span>Ohne Fach</span>
                  </button>
                </li>
              ) : null}
              {tasche && !ordnen ? (
                <li>
                  <button type="button" className={`${s.fachKnopf} ${tasche.anzahl ? s.ohne : ""}`} aria-current={fach === tasche || undefined} onClick={() => waehle(tasche.name)}>
                    <span className={s.nr} data-tasche={tasche.anzahl ? undefined : true}>{tasche.anzahl || taschenBuchstabe(tasche.umriss!)}</span>
                    <span>{tasche.anzahl ? "Ohne Fach" : tasche.name}</span>
                  </button>
                </li>
              ) : null}
              {fahrzeugZuerst ? null : taschenZeilen}
              {imOrt.map((f, i) => (
                <li key={f.name}>
                  <button type="button" className={s.fachKnopf} aria-current={f === fach || undefined} onClick={() => waehle(f.name)}>
                    <span className={s.nr}>{i + 1}</span><span>{kurzName(f.name, ort) ?? f.name}</span>
                    <small className={f.hinweis ? s.rot : undefined}>{f.hinweis ?? (f.anzahl || "leer")}</small>
                  </button>
                  {ordnen ? (
                    <span className={s.pfeile}>
                      {([[-1, "nach-oben", "früher"], [1, "nach-unten", "später"]] as const).map(([richtung, zeichen, wort]) => (
                        <button
                          key={wort} type="button" className={s.rund} aria-label={`${kurzName(f.name, ort) ?? f.name} ${wort}`} disabled={!imOrt[i + richtung]}
                          onClick={() => schiebeFach(i, richtung)}
                        ><Ikone name={zeichen} groesse={18} /></button>
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
              {fahrzeugZuerst ? taschenZeilen : null}
              <li>
                <button type="button" className={s.fachKnopf} onClick={anlegen}><span className={s.plus}><Ikone name="plus" groesse={18} /></span><span>Fach</span></button>
              </li>
            </ol>}
          </div>
          <div className={s.rechts}>
            {umhaengen ? (
              <FaecherVerschieben
                daten={daten} wahl={umhaengen} onWahl={setUmhaengen} pflege={pflege} auch={auch}
                onFertig={(name) => { setUmhaengen(null); if (name) waehle(name); }}
              />
            ) : zeigOhne ? (
              <section className={s.inhalt} data-rolle="ohne-fach" aria-label="Ohne Fach">
                <header><h2>Ohne Fach</h2></header>
                <Umlegen teile={ohneFach} wahl={wahl} onWahl={setWahl} ziele={ziele} onZiel={lege} />
              </section>
            ) : fach ? (
              <FachInhalt
                key={fach.name} daten={daten} fach={fach} nr={imOrt.indexOf(fach) + 1} ziele={ziele.filter((z) => z.name !== fach.name)} ordnen={ordnen} neu={neu === fach.name} pflege={pflege} auch={auch}
                onPosition={(id) => { pflege.schliesse(); setPosition(id); }} onFach={(name) => { setNeu(null); setzeFach(name); }}
                onUmhaengen={() => starteUmhaengen([fach.name])}
                onName={(zu) => { setNeu(null); setUmbenannt({ von: fach.name, zu }); setzeFach(zu); }}
              />
            ) : (
              <section className={`${s.inhalt} ${s.leer}`}><h2>Noch kein Fach</h2><Button type="primary" icon={<Ikone name="plus" groesse={16} />} onClick={anlegen}>Fach anlegen</Button></section>
            )}
          </div>
        </div>
      )}
      {verbunden && !ordnen && !umhaengen ? <VerbundeneEinheiten daten={verbunden} pflege={pflege} /> : null}
      {offen ? (
        <PositionBlatt key={offen.id} daten={daten} position={offen} bestand={bestand} pflege={pflege} onSchliessen={() => setPosition(null)} onFach={setzeFach} />
      ) : null}
      <Meldeleiste pflege={pflege} />
    </div>
  );
}
