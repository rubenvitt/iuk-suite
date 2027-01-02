"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Dropdown } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { taschenBuchstabe, TASCHEN_UMRISSE, UMRISS_LABEL } from "../../_lib/domain/grundriss";
import { fachSchluessel, seiteTragbar } from "../../_lib/domain/laufweg";
import { kurzName } from "../../_lib/domain/taschen";
import type { BlattFach, BlattPosition, FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import { verschiebe } from "../../_lib/reihenfolge";
import { PlombeAktionen, PlombeDialog } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/Plomben";
import { Ikone } from "../ikonen";
import p from "../pillen.module.css";
import { DazuFeld } from "./DazuFeld";
import { teilKennung, Umlegen, type Teil } from "./Umlegen";
import type { Fachpflege } from "./useFachpflege";
import { Zaehler } from "./Zaehler";
import s from "./fachblatt.module.css";

/** Der Inhalt eines Fachs: Name, Plomben, Material mit Soll, Geräte und das Feld zum Hinzufügen. */
export function FachInhalt({ daten, fach, nr, ziele, ordnen, neu, pflege, auch, onPosition, onFach, onName, onUmhaengen }: {
  daten: FachBlattDaten; fach: BlattFach; /** 0: die Tasche selbst. */ nr: number; ordnen: boolean;
  /** Wohin der Inhalt verschoben werden kann. */
  ziele: readonly { name: string; nr: number | null; text: string }[];
  /** Gerade angelegt: der Name ist gleich zum Tippen bereit. */
  neu: boolean;
  pflege: Fachpflege;
  /** „, auch auf RTW 2", wenn eine Änderung am Fach dort mitgilt. */
  auch: string;
  onPosition: (id: string) => void; onFach: (name: string | null) => void;
  /** Das Fach heißt jetzt anders. */
  onName: (name: string) => void;
  /** Dieses Fach mit anderen in eine Tasche oder zurück ans Fahrzeug (IDA-542). */
  onUmhaengen: () => void;
}) {
  const [raeumen, setRaeumen] = useState<Set<string> | null>(null);
  const [plombeNeu, setPlombeNeu] = useState(false);
  const [umrissFrage, setUmrissFrage] = useState(false);
  /** IDA-540: die Tasche selbst; was hier liegt, hat in ihr noch kein Fach. */
  const istTasche = fach.umriss !== null;
  const titelText = kurzName(fach.name, fach.tasche) ?? fach.name;
  const kannTasche = fach.tasche === null && !daten.istTasche;
  const istV = daten.ziel.art === "vorlage";
  const hier = (f: string | null) => f !== null && fachSchluessel(f) === fachSchluessel(fach.name);
  const positionen = daten.positionen.filter((p) => hier(p.fach));
  const gestrichen = daten.gestrichen.filter((g) => hier(g.fach));
  const dinge = daten.dinge.filter((d) => hier(d.fach));
  const plomben = daten.plomben.filter((p) => hier(p.fach));
  const wartung = daten.wartung.filter((w) => hier(w.fach)).flatMap((w) => w.namen);
  const sortierbar = ordnen && daten.sortierbar.includes(fach.name);
  const faecherNamen = daten.faecher.map((f) => f.name);
  const teile: Teil[] = [
    ...positionen.map((p) => ({ art: "soll" as const, id: p.id, name: p.name, neben: null })),
    ...dinge.map((d) => ({ art: d.art, id: d.id, name: d.name, neben: d.nr })),
    ...plomben.map((p) => ({ art: "plombe" as const, id: p.id, name: p.bezeichnung, neben: "Plombe" })),
  ];

  function umbenennen(feld: HTMLInputElement) {
    const name = feld.value.trim();
    if (!name || name === titelText) {
      feld.value = titelText;
      return;
    }
    void pflege.tue({ art: "fach-name", fach: fach.name, name }, `Heißt jetzt ${name}${auch}`).then((w) => {
      if (w) onName(w.fach ?? name);
      else feld.value = titelText;
    });
  }

  const titel = (
    <header>
      <span className={s.nr} data-tasche={istTasche || undefined}>{istTasche ? taschenBuchstabe(fach.umriss!) : nr}</span>
      <input
        key={fach.name} className={s.titelFeld} aria-label={istTasche ? "Name der Tasche" : "Name des Fachs"} defaultValue={titelText} maxLength={80} autoComplete="off"
        autoFocus={neu} onFocus={(e) => { if (neu) e.target.select(); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = titelText; e.currentTarget.blur(); } }}
        onBlur={(e) => umbenennen(e.currentTarget)}
      />
      {raeumen ? <Button onClick={() => setRaeumen(null)}>Fertig</Button> : (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              ...(istV ? [] : [{ key: "plombe", icon: <Icons8Ikone name="lock" groesse={16} />, label: "Plombe anlegen" }]),
              ...(kannTasche ? [{ key: "tasche", icon: <Icons8Ikone name="layout" groesse={16} />, label: "Als Tasche einrichten" }] : []),
              ...(istTasche ? [{ key: "aufloesen", icon: <Icons8Ikone name="layout" groesse={16} />, label: "Tasche auflösen" }] : []),
              ...(!istTasche && teile.length > 0 && (faecherNamen.length > 1 || dinge.length + plomben.length > 0) ? [{ key: "raeumen", icon: <Ikone name="auf-ab" groesse={16} />, label: "Inhalt verschieben" }] : []),
              ...(!istTasche && !daten.istTasche ? [{ key: "umhaengen", icon: <Ikone name="auf-ab" groesse={16} />, label: "Fach verschieben" }] : []),
              { key: "weg", icon: <Ikone name="papierkorb" groesse={16} />, label: istTasche ? "Tasche löschen" : "Fach löschen" },
            ],
            onClick: ({ key }) => {
              if (key === "plombe") setPlombeNeu(true);
              if (key === "tasche") setUmrissFrage(true);
              if (key === "aufloesen") void pflege.tue({ art: "tasche-weg", fach: fach.name }, `${fach.name} aufgelöst${auch}`);
              if (key === "umhaengen") onUmhaengen();
              if (key === "raeumen") setRaeumen(new Set());
              if (key === "weg") void pflege.tue({ art: "fach-weg", fach: fach.name }, `${titelText} gelöscht${auch}`).then((w) => { if (w) onFach(null); });
            },
          }}
        >
          <button type="button" className={s.rund} aria-label={`Aktionen für ${titelText}`}><Icons8Ikone name="more" groesse={18} /></button>
        </Dropdown>
      )}
    </header>
  );

  if (raeumen) {
    const nurDinge = [...raeumen].every((w) => !w.startsWith("soll:"));
    return (
      <section className={s.inhalt} data-rolle="fach-inhalt" aria-label={fach.name}>
        {titel}
        <Umlegen
          teile={teile} wahl={raeumen} onWahl={setRaeumen}
          ziele={[
            ...ziele,
            ...(nurDinge && dinge.length + plomben.length > 0 ? [{ name: null, nr: null }] : []),
          ]}
          onZiel={(ziel) => {
            const gewaehlt = teile.filter((t) => raeumen.has(teilKennung(t)));
            const was = gewaehlt.length === 1 ? gewaehlt[0]!.name : `${gewaehlt.length} Teile`;
            void pflege.tue({ art: "legen", fach: ziel, dinge: gewaehlt.map(({ art, id }) => ({ art, id })) }, ziel ? `${was} in ${ziele.find((z) => z.name === ziel)?.text ?? ziel}` : `${was} ohne Fach`)
              .then((w) => { if (w) setRaeumen(gewaehlt.length === teile.length ? null : new Set()); });
          }}
        />
      </section>
    );
  }

  return (
    <section className={s.inhalt} data-rolle="fach-inhalt" aria-label={titelText}>
      {titel}
      {kannTasche && !umrissFrage && !ordnen && seiteTragbar(fach.name) ? (
        <div><Button icon={<Icons8Ikone name="layout" groesse={18} />} onClick={() => setUmrissFrage(true)}>Als Tasche einrichten</Button></div>
      ) : null}
      {istTasche && !ordnen && positionen.length + dinge.length > 0 && ziele.length > 0 ? (
        <div><Button icon={<Ikone name="auf-ab" groesse={16} />} onClick={() => setRaeumen(new Set())}>Auf Fächer verteilen</Button></div>
      ) : null}
      {umrissFrage ? (
        <div className={p.pillen} role="group" aria-label="Umriss der Tasche">
          {TASCHEN_UMRISSE.map((u) => (
            <button
              key={u} type="button" className={p.pille}
              onClick={() => void pflege.tue({ art: "tasche-neu", fach: fach.name, umriss: u }, (w) => `${w.fach} ist jetzt eine Tasche${auch}`).then((w) => { if (w?.fach) { setUmrissFrage(false); if (teile.length > 0) setRaeumen(new Set()); onFach(w.fach); } })}
            >{UMRISS_LABEL[u]}</button>
          ))}
          <button type="button" className={p.pille} onClick={onUmhaengen}>Aus mehreren Fächern</button>
        </div>
      ) : null}
      {plomben.length > 0 ? (
        <div className={s.liste}>
          {plomben.map((p) => (
            <div key={p.id} className={s.zeile} data-rolle="plombe">
              <Icons8Ikone name="lock" groesse={18} />
              <span className={s.haupt}><strong>{p.bezeichnung}</strong><span>{!p.aktiv ? "stillgelegt" : p.nummer ?? "nicht gesetzt"}</span></span>
              <PlombeAktionen lagerortId={daten.ziel.id} zeile={{ id: p.id, bezeichnung: p.bezeichnung, fachLabel: p.fach, aktiv: p.aktiv }} faecher={faecherNamen} />
            </div>
          ))}
        </div>
      ) : null}
      {positionen.length > 0 && !ordnen ? (
        <div className={s.spalten} aria-hidden="true">{istV ? null : <span>da</span>}<span>Soll</span></div>
      ) : null}
      <div className={s.liste}>
        {positionen.map((p, i) => (
          <PositionZeile
            key={p.id} p={p} vorlage={daten.vorlage?.name ?? null} ordnen={ordnen} pflege={pflege} onOeffnen={() => onPosition(p.id)}
            pfeile={sortierbar ? (richtung) => void pflege.tue({ art: "folge", ids: verschiebe(positionen.map((x) => x.id), i, richtung) }, "Reihenfolge geändert") : null}
            erste={i === 0} letzte={i === positionen.length - 1}
          />
        ))}
        {ordnen ? null : gestrichen.map((g) => (
          <div key={g.templatePositionId} className={s.zeile} data-rolle="gestrichen">
            <span className={s.haupt}><strong>{g.name}</strong><span>{`hier gestrichen, ${daten.vorlage?.name}: ${g.soll}`}</span></span>
            <Button onClick={() => void pflege.tue({ art: "angleichen", templatePositionId: g.templatePositionId }, `${g.name} ist wieder dabei`)}>Zurückholen</Button>
          </div>
        ))}
        {dinge.map((d) => (
          <Link key={`${d.art}-${d.id}`} href={d.href} className={s.zeile} data-rolle="geraet">
            <span className={s.haupt}>
              <strong>{d.name}</strong>
              {d.hinweis ? <span className={d.hinweis.rot ? s.rot : s.fest}>{d.hinweis.text}</span> : null}
            </span>
            {d.nr ? <small>{d.nr}</small> : null}
            <Ikone name="chevron-rechts" groesse={16} />
          </Link>
        ))}
        {wartung.map((name) => (
          <div key={name} className={s.zeile} data-rolle="wartungsgeraet"><span className={s.haupt}><strong>{name}</strong></span><small>Gerätewartung</small></div>
        ))}
      </div>
      {positionen.length + gestrichen.length + dinge.length + wartung.length === 0 ? <p className={s.ruhe}>Noch leer</p> : null}
      {ordnen ? null : (
        <DazuFeld
          key={`dazu-${fach.name}`} fach={fach.name} vorrat={daten.vorrat} nurMaterial={istV} imFach={new Set(positionen.map((p) => p.artikelId))}
          onArtikel={(a) => void pflege.tue({ art: "dazu", fach: fach.name, artikelId: a.id }, `${a.name} in ${fach.name}`)}
          onDing={(d) => void pflege.tue({ art: "legen", fach: fach.name, dinge: [{ art: d.art, id: d.id }] }, d.hier ? `${d.name} liegt in ${fach.name}` : `${d.name} liegt in ${fach.name}, vorher ${d.ort}`)}
          onNeu={(name) => void pflege.tue({ art: "dazu-neu", fach: fach.name, name }, `${name} angelegt`)}
        />
      )}
      {plombeNeu ? <PlombeDialog lagerortId={daten.ziel.id} faecher={faecherNamen} fach={fach.name} onSchliessen={() => setPlombeNeu(false)} /> : null}
    </section>
  );
}

function PositionZeile({ p, vorlage, ordnen, pflege, pfeile, erste, letzte, onOeffnen }: {
  p: BlattPosition; vorlage: string | null; ordnen: boolean; pflege: Fachpflege;
  pfeile: ((richtung: -1 | 1) => void) | null; erste: boolean; letzte: boolean; onOeffnen: () => void;
}) {
  const wenig = p.da !== null && p.da < p.sollGesamt;
  return (
    <div className={s.zeile} data-rolle="position">
      <button type="button" className={s.haupt} onClick={onOeffnen}>
        <strong>{p.name} <span className={s.weiter}><Ikone name="chevron-rechts" groesse={14} /></span></strong>
        {p.verfall && p.verfall.ton !== "ok" ? <span className={p.verfall.ton === "rot" ? s.rot : s.fest}>{p.verfall.text}</span> : null}
        {p.faecher > 1 && p.da !== null ? <span className={wenig ? s.rot : undefined}>{`Insgesamt ${p.da} von ${p.sollGesamt} da, verteilt auf ${p.faecher} Fächer`}</span> : null}
        {p.sollMax !== null ? <span>{`OK bis ${p.sollMax}`}</span> : null}
        {p.vorlage ? <span>{`${vorlage}: ${p.vorlage}`}</span> : null}
      </button>
      {/* Der Bestand gilt für die ganze Einheit: neben dem Soll EINES Fachs stünde er falsch. */}
      {p.da === null ? null : <span className={s.da} data-rot={wenig || undefined}>{p.faecher > 1 ? null : p.da}</span>}
      {ordnen ? (pfeile ? (
        <span className={s.pfeile}>
          <button type="button" className={s.rund} aria-label={`${p.name} höher`} disabled={erste} onClick={() => pfeile(-1)}><Ikone name="nach-oben" groesse={18} /></button>
          <button type="button" className={s.rund} aria-label={`${p.name} tiefer`} disabled={letzte} onClick={() => pfeile(1)}><Ikone name="nach-unten" groesse={18} /></button>
        </span>
      ) : null) : (
        <Zaehler wert={p.soll} name={`Soll ${p.name}`} onWert={(soll) => void pflege.tue({ art: "soll", id: p.id, soll }, `${p.name}: Soll ${soll}`)} />
      )}
    </div>
  );
}
