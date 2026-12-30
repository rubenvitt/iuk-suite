"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Input, InputNumber } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Rueckweg } from "@/core/shell/Seitenkopf";
import { randomId } from "@/core/zufallsId";
import { planLoeschenAction, planSpeichernAction } from "../_actions/verwaltung";
import { ART_IKONEN, KURZ_MAX } from "../_lib/eingabe";
import { WER_TEXT } from "../_lib/fristen";
import type { Fremd } from "../_lib/pruefplan";
import type { ArtDTO, PruefartDTO } from "../_lib/typen";
import { oft, planJahr } from "../_lib/wartungsplan";
import { planAusArt, planFuerServer, planKopie, type PlanPruefung, type PlanStand } from "./planBearbeiten";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import { Pillen, Tafel } from "./Tafel";
import { ArtZeichen } from "./teile";
import { usePlanAnlegen } from "./usePlanAnlegen";
import { useSpeicher } from "./useSpeicher";
import p from "./pult.module.css";

/** So lange nach dem letzten Tastendruck geht der Plan hinaus. */
const TIPP_MS = 700;

/** Ein Wartungsplan. Gespeichert wird beim Tun; „Rückgängig“ statt Nachfragen. */
export function PlanBlatt({ plan, katalog, geraete, heute }: { plan: ArtDTO; katalog: PruefartDTO[]; geraete: { id: string; name: string }[]; heute: string }) {
  const { message } = App.useApp();
  const router = useRouter();
  const { melde } = useRueckgaengig();
  const anlegen = usePlanAnlegen();
  const [stand, setStand] = useState<PlanStand>(() => planAusArt(plan, katalog));
  const [zeichen, setZeichen] = useState(false);
  const jetzt = useRef(stand);
  const server = useRef({ stand: plan.stand, plan: stand });
  const speicher = useSpeicher<PlanStand>({
    sende: (w) => planSpeichernAction(plan.id, planFuerServer(w, server.current.plan), server.current.stand),
    gespeichert: (w, r) => { server.current = { stand: r.stand ?? server.current.stand, plan: w }; },
    abgelehnt: (fehler) => {
      message.error(fehler);
      jetzt.current = server.current.plan;
      setStand(server.current.plan);
    },
  });

  const aendere = (neu: PlanStand, was?: string, ms = 0) => {
    const alt = jetzt.current;
    jetzt.current = neu;
    setStand(neu);
    speicher.plane(neu, ms);
    if (was) melde(was, () => aendere(alt));
  };
  const teil = (t: Partial<PlanStand>, was?: string, ms = 0) => aendere({ ...jetzt.current, ...t }, was, ms);
  const loeschen = async () => {
    await speicher.nochmal();
    const r = await planLoeschenAction(plan.id).catch(() => null);
    if (!r?.ok) return void message.error(r?.fehler ?? "Das Löschen ging nicht durch. Bitte noch einmal versuchen.");
    const alt = jetzt.current;
    melde(`${alt.name} gelöscht`, () => anlegen(alt, undefined, plan.id));
    router.push("/plaene");
  };

  return (
    <div className={p.pult}>
      <div>
        <Rueckweg titel="Wartungspläne" href="/plaene" />
        <header className={p.planKopf}>
          <button type="button" className={p.zeichen} aria-label="Zeichen ändern" aria-expanded={zeichen} onClick={() => setZeichen(!zeichen)}><ArtZeichen ikone={stand.ikone} groesse={28} /></button>
          <h1 className={p.planTitel}><input className={p.planName} value={stand.name} maxLength={KURZ_MAX} aria-label="Name" onChange={(e) => teil({ name: e.target.value }, undefined, TIPP_MS)} /></h1>
          {speicher.zustand === "fehler" && <Button danger onClick={() => void speicher.nochmal()}>Nicht gespeichert, noch einmal</Button>}
          <Button icon={<Icons8Ikone name="copy" groesse={16} />} onClick={() => anlegen(planKopie(jetzt.current, heute), `${stand.name} kopiert`)}>Kopieren</Button>
          {plan.geraete === 0 && <Button type="text" icon={<Icons8Ikone name="trash" groesse={16} />} onClick={loeschen}>Löschen</Button>}
        </header>
      </div>
      {zeichen && (
        <div className={p.chips} role="radiogroup" aria-label="Zeichen">
          {ART_IKONEN.map((i) => (
            <button key={i.name} type="button" role="radio" aria-checked={stand.ikone === i.name} aria-label={i.titel} onClick={() => { teil({ ikone: i.name }); setZeichen(false); }}><Icons8Ikone name={i.name} groesse={22} /></button>
          ))}
        </div>
      )}
      {geraete.length > 0 && <div className={p.chips} role="group" aria-label="Geräte">{geraete.map((g) => <Link key={g.id} href={`/geraete/${g.id}`}>{g.name}</Link>)}</div>}

      {stand.kiste ? <Durchzaehlen stand={stand} teil={teil} heute={heute} /> : (
        <Tafel
          schritte={stand.schritte} setSchritte={(schritte, was) => teil({ schritte }, was, was ? 0 : TIPP_MS)} termine={planJahr}
          platz="Schritt hinzufügen" heute={heute} mitStunden={stand.stundenPflicht}
        />
      )}
      <Fremde pruefungen={stand.pruefungen} katalog={katalog} mitStunden={stand.stundenPflicht} aendere={(pruefungen, was, ms) => teil({ pruefungen }, was, ms)} />

      <section className={p.teil}>
        <h2>Art des Geräts</h2>
        <div className={p.chips} role="group" aria-label="Art des Geräts">
          <button type="button" aria-pressed={stand.stundenPflicht} disabled={stand.kiste} onClick={() => teil({ stundenPflicht: !stand.stundenPflicht })}>Hat einen Betriebsstundenzähler</button>
          <button
            type="button" aria-pressed={stand.kiste}
            onClick={() => (stand.kiste
              ? teil({ kiste: false }, "Keine Materialkiste mehr")
              : teil({ kiste: true, stundenPflicht: false, schritte: [{ id: randomId(), text: "Durchzählen", hinweis: "", monate: 3, stunden: null, anlass: null, seit: heute }] }, "Materialkiste: wird durchgezählt"))}
          >
            Materialkiste mit Inhaltsliste
          </button>
        </div>
      </section>
    </div>
  );
}

/** Eine Materialkiste hat keine Schritte, sondern ihre Inhaltsliste: hier steht nur, wie oft. */
function Durchzaehlen({ stand, teil, heute }: { stand: PlanStand; teil: (t: Partial<PlanStand>, was?: string) => void; heute: string }) {
  const frist = stand.schritte.find((s) => !s.anlass);
  const danach = stand.schritte.some((s) => s.anlass === "rueckkehr");
  const setze = (monate: number | null) => {
    if (!monate) return;
    const neu = { id: frist?.id ?? randomId(), text: frist?.text ?? "Durchzählen", hinweis: "", monate, stunden: null, anlass: null, seit: heute };
    teil({ schritte: [neu, ...stand.schritte.filter((s) => s.anlass)] }, `Durchzählen: ${oft(neu)}`);
  };
  return (
    <section className={p.teil}>
      <h2>Durchzählen</h2>
      <Pillen monate={frist?.monate ?? null} setMonate={setze} name="Wie oft" />
      <div className={p.chips}>
        <button
          type="button" aria-pressed={danach}
          onClick={() => teil({
            schritte: danach ? stand.schritte.filter((s) => s.anlass !== "rueckkehr")
              : [...stand.schritte, { id: randomId(), text: "Durchzählen", hinweis: "", monate: null, stunden: null, anlass: "rueckkehr", seit: heute }],
          }, danach ? "Nicht mehr nach jeder Benutzung" : "Auch nach jeder Benutzung")}
        >
          Auch nach jeder Benutzung
        </button>
      </div>
    </section>
  );
}

const FREMDE: readonly Fremd[] = ["fachfirma", "elektrofachkraft"];

/** Was eine Fachfirma oder Elektrofachkraft macht (MTK, Elektroprüfung …). */
function Fremde({ pruefungen, katalog, mitStunden, aendere }: {
  pruefungen: PlanPruefung[];
  katalog: PruefartDTO[];
  mitStunden: boolean;
  aendere: (l: PlanPruefung[], was?: string, ms?: number) => void;
}) {
  const [offen, setOffen] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const setze = (id: string, t: Partial<PlanPruefung>, was?: string, ms = 0) => aendere(pruefungen.map((x) => (x.id === id ? { ...x, ...t } : x)), was, ms);
  const dazu = (x: PlanPruefung, weiter: boolean) => {
    aendere([...pruefungen, x], x.name ? `${x.name} hinzugefügt` : undefined);
    setNeu(false);
    setOffen(weiter ? x.id : null);
  };
  const da = new Set(pruefungen.map((x) => x.id));
  const wahl = katalog.filter((k) => !da.has(k.id));
  const eigene = (): PlanPruefung => ({ id: randomId(), name: "", wer: "fachfirma", monate: 12, stunden: null });
  return (
    <section className={p.teil}>
      <h2>Macht jemand anderes</h2>
      <div className={p.gitter}>
        {pruefungen.map((x) => (offen === x.id ? (
          <div key={x.id} className={`${p.kachel} ${p.kleinKachel} ${p.auf}`}>
            <Input value={x.name} autoFocus={!x.name} maxLength={KURZ_MAX} placeholder="Welche Prüfung?" aria-label="Prüfung" onChange={(e) => setze(x.id, { name: e.target.value }, undefined, TIPP_MS)} />
            <div className={p.pillen} role="radiogroup" aria-label="Wer macht das?">
              {FREMDE.map((w) => <button key={w} type="button" role="radio" aria-checked={x.wer === w} onClick={() => setze(x.id, { wer: w })}>{WER_TEXT[w]}</button>)}
            </div>
            <Pillen monate={x.monate} setMonate={(monate) => setze(x.id, { monate })} name="Wie oft" abwaehlbar={x.stunden !== null} />
            {(mitStunden || x.stunden !== null) && (
              <InputNumber
                min={1} max={100_000} precision={0} prefix="Alle" suffix="Betriebsstunden" aria-label="Alle … Betriebsstunden" style={{ width: "100%" }}
                value={x.stunden} onChange={(h) => (h || x.monate) && setze(x.id, { stunden: h || null }, undefined, TIPP_MS)}
              />
            )}
            <div className={p.paar}>
              <Button type="text" icon={<Icons8Ikone name="trash" groesse={16} />} onClick={() => { setOffen(null); aendere(pruefungen.filter((y) => y.id !== x.id), `${x.name || "Prüfung"} entfernt`); }}>Entfernen</Button>
              <Button onClick={() => { setOffen(null); if (!x.name.trim()) aendere(pruefungen.filter((y) => y.id !== x.id)); }}>Fertig</Button>
            </div>
          </div>
        ) : (
          <button key={x.id} type="button" className={`${p.kachel} ${p.kleinKachel}`} onClick={() => setOffen(x.id)}>
            <strong>{x.name || "Prüfung"}</strong>
            <span className={p.leise}>{WER_TEXT[x.wer]}, {oft(x)}</span>
          </button>
        )))}
        {!neu && <button type="button" className={`${p.kachel} ${p.leer}`} onClick={() => (wahl.length ? setNeu(true) : dazu(eigene(), true))}><Icons8Ikone name="plus" groesse={18} /> Prüfung hinzufügen</button>}
      </div>
      {neu && (
        <div className={p.chips} role="group" aria-label="Prüfung hinzufügen">
          {wahl.map((k) => <button key={k.id} type="button" onClick={() => dazu({ id: k.id, name: k.name, wer: k.wer, monate: k.monate, stunden: k.stunden }, false)}>{k.name}</button>)}
          <button type="button" onClick={() => dazu(eigene(), true)}><Icons8Ikone name="plus" groesse={16} /> Andere</button>
          <Button type="text" onClick={() => setNeu(false)}>Abbrechen</Button>
        </div>
      )}
    </section>
  );
}
