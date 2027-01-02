"use client";

import { useMemo, useState } from "react";
import { Button } from "antd";
import { eigenerUmriss, freierPlatz, HOECHSTENS_TEILE, teileZumZeichnen, type EigenerUmriss, type Kasten, type Umriss } from "../../_lib/domain/grundriss";
import { Ikone } from "../ikonen";
import { Skizze } from "./Skizze";
import s from "./fachblatt.module.css";

const nameVon = (i: number) => `Teil ${i + 1}`;
const indexVon = (name: string) => Number(name.slice("Teil ".length)) - 1;

/**
 * IDA-545 — DER UMRISS AUS RECHTECKEN. Ein Entwurf, der erst mit „Übernehmen“ gespeichert wird: der
 * Umriss ist EIN Wert, und zwei schnelle Züge überschrieben sich sonst.
 */
export function UmrissZeichnen({ start, faecher, laeuft, onFertig, onAbbrechen }: {
  start: Umriss; faecher: readonly { kasten: Kasten | null }[]; laeuft: boolean;
  onFertig: (umriss: EigenerUmriss) => void; onAbbrechen: () => void;
}) {
  const [teile, setTeile] = useState(() => teileZumZeichnen(start));
  const [wahl, setWahl] = useState(0);
  // `Skizze` verwirft Gezogenes, sobald sie eine neue Liste bekommt.
  const kaesten = useMemo(() => teile.map((kasten, i) => ({ name: nameVon(i), kasten })), [teile]);

  return (
    <section data-rolle="umriss-zeichnen" aria-label="Umriss zeichnen">
      <div className={s.ansicht}>
        <div className={s.taten}>
          <Button
            icon={<Ikone name="plus" groesse={16} />} disabled={teile.length >= HOECHSTENS_TEILE}
            onClick={() => { setTeile([...teile, freierPlatz(teile)]); setWahl(teile.length); }}
          >Teil</Button>
          <Button disabled={teile.length < 2} onClick={() => { setTeile(teile.filter((_, i) => i !== wahl)); setWahl(0); }}>{`${nameVon(wahl)} löschen`}</Button>
        </div>
        <div className={s.taten}>
          <Button onClick={onAbbrechen}>Abbrechen</Button>
          <Button type="primary" loading={laeuft} onClick={() => onFertig(eigenerUmriss(teile))}>Übernehmen</Button>
        </div>
      </div>
      <Skizze
        faecher={kaesten} umriss={eigenerUmriss(teile)} wahl={nameVon(wahl)} sofort titel="Umriss"
        schatten={faecher.flatMap((f) => (f.kasten ? [f.kasten] : []))}
        onWahl={(name) => setWahl(indexVon(name))}
        onKasten={(name, kasten) => setTeile((alt) => alt.map((t, i) => (i === indexVon(name) ? kasten : t)))}
      />
    </section>
  );
}
