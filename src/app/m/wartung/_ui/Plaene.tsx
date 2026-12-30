"use client";

import { useState } from "react";
import Link from "next/link";
import { Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { zahlwort } from "../_lib/geraeteFilter";
import type { ArtDTO, PruefartDTO } from "../_lib/typen";
import { BEREICHE, VORLAGEN, type Vorlage } from "../_lib/vorlagen";
import { jeText, planJahr, umfang, type PlanSchritt } from "../_lib/wartungsplan";
import { Stapel } from "./bausteine";
import { LEERER_PLAN, planAusArt, planAusVorlageNeu, planKopie } from "./planBearbeiten";
import { ArtZeichen } from "./teile";
import { usePlanAnlegen } from "./usePlanAnlegen";
import p from "./pult.module.css";

/** Ein kleines Bild des Jahres, oder was sonst im Plan steht. */
function Inhalt({ schritte, pruefungen, kiste }: { schritte: readonly (Pick<PlanSchritt, "id" | "monate" | "stunden">)[]; pruefungen: readonly string[]; kiste: boolean }) {
  const jahr = kiste ? [] : planJahr(schritte).slice(0, 4);
  if (jahr.length) return <span className={p.miniJahr}>{jahr.map((t) => <Stapel key={t.titel} schritte={t.schritte} />)}</span>;
  return <span className={p.leise}>{kiste ? `Durchzählen: ${umfang(schritte)}` : pruefungen.join(", ") || (schritte.length ? `${schritte.length} ${zahlwort(schritte.length, "Schritt", "Schritte")}` : "Noch leer")}</span>;
}

/** Eine Vorlage ansehen; erst „Übernehmen“ legt daraus einen Plan an. */
function VorlageAnsehen({ v, onZu, onNimm }: { v: Vorlage; onZu: () => void; onNimm: () => Promise<void> }) {
  const [laeuft, setLaeuft] = useState(false);
  const takte = [...new Set(v.schritte.map((s) => s.monate!))];
  const nimm = async () => { setLaeuft(true); await onNimm(); setLaeuft(false); };
  return (
    <Modal open title={v.name} okText="Übernehmen" cancelText="Abbrechen" confirmLoading={laeuft} onCancel={onZu} onOk={nimm}>
      <div className={p.ansehen}>
        {takte.map((m) => <section key={m}><h3>{jeText(m)}</h3><ul>{v.schritte.filter((s) => s.monate === m).map((s) => <li key={s.text}>{s.text}</li>)}</ul></section>)}
        {v.pruefungen.length > 0 && <section><h3>Macht jemand anderes</h3><ul>{v.pruefungen.map((x) => <li key={x.name}>{x.name}, {jeText(x.monate)}</li>)}</ul></section>}
      </div>
    </Modal>
  );
}

/** Alle Wartungspläne und darunter die Vorlagen, die es noch nicht als Plan gibt. Jeder eigene Plan ist selbst eine Vorlage: „Kopieren“. */
export function Plaene({ plaene, katalog, heute }: { plaene: ArtDTO[]; katalog: PruefartDTO[]; heute: string }) {
  const [bereich, setBereich] = useState<string | null>(null);
  const [offeneVorlage, setOffeneVorlage] = useState<Vorlage | null>(null);
  const anlegen = usePlanAnlegen();
  const name = new Map(katalog.map((k) => [k.id, k.name]));
  const da = new Set(plaene.map((a) => a.name));
  const offen = VORLAGEN.filter((v) => !da.has(v.name));
  const sicht = offen.filter((v) => v.bereich === bereich);
  return (
    <div className={p.pult}>
      <section>
        <Seitenkopf titel="Wartungspläne" />
        <div className={p.gitter}>
          {plaene.map((a) => (
            <div key={a.id} className={`${p.kachel} ${p.plan}`} data-plan={a.id}>
              <Link href={`/plaene/${a.id}`} className={p.flaeche} aria-label={a.name} />
              <div className={p.oben}>
                <ArtZeichen ikone={a.ikone} groesse={28} />
                <button type="button" className={p.rund} aria-label={`${a.name} kopieren`} onClick={() => anlegen(planKopie(planAusArt(a, katalog), heute), `${a.name} kopiert`)}><Icons8Ikone name="copy" groesse={18} /></button>
              </div>
              <strong className={p.gross}>{a.name}</strong>
              <Inhalt schritte={a.schritte} pruefungen={a.pruefungen.map((x) => name.get(x.pruefartId) ?? "")} kiste={a.kiste} />
              <span className={p.leise}>{a.geraete ? `${a.geraete} ${zahlwort(a.geraete, "Gerät", "Geräte")}` : "Noch kein Gerät"}</span>
            </div>
          ))}
          <button type="button" className={`${p.kachel} ${p.leer}`} onClick={() => anlegen(LEERER_PLAN, "Wartungsplan angelegt")}><Icons8Ikone name="plus" groesse={24} /> Leer beginnen</button>
        </div>
      </section>
      <section className={p.teil}>
        <h2>Vorlagen</h2>
        <div className={p.chips} role="radiogroup" aria-label="Bereich">
          {[null, ...BEREICHE.filter((b) => offen.some((v) => v.bereich === b))].map((b) => <button key={b ?? ""} type="button" role="radio" aria-checked={b === (sicht.length ? bereich : null)} onClick={() => setBereich(b)}>{b ?? "Alle"}</button>)}
        </div>
        <div className={p.gitter}>
          {(sicht.length ? sicht : offen).map((v) => {
            const schritte = v.schritte.map((s, i) => ({ ...s, id: String(i) }));
            return (
              <button key={v.id} type="button" className={`${p.kachel} ${p.plan}`} data-vorlage={v.id} onClick={() => setOffeneVorlage(v)}>
                <span className={p.oben}><ArtZeichen ikone={v.ikone} groesse={28} /></span>
                <strong className={p.gross}>{v.name}</strong>
                <Inhalt schritte={schritte} pruefungen={v.pruefungen.map((x) => x.name)} kiste={v.kiste} />
                <span className={p.leise}>{v.schritte.length ? umfang(v.schritte) : jeText(v.pruefungen[0].monate)}</span>
              </button>
            );
          })}
        </div>
      </section>
      {offeneVorlage && <VorlageAnsehen v={offeneVorlage} onZu={() => setOffeneVorlage(null)} onNimm={() => anlegen(planAusVorlageNeu(offeneVorlage, heute), `${offeneVorlage.name} angelegt`)} />}
    </div>
  );
}
