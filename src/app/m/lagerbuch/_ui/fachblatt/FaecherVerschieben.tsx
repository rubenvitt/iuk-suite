"use client";

import { useState } from "react";
import { Button, Form, Input } from "antd";
import { TASCHEN_UMRISSE, UMRISS_LABEL, type TaschenUmriss } from "../../_lib/domain/grundriss";
import { kurzName, taschenName, umrissAusName } from "../../_lib/domain/taschen";
import type { FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import { Ikone } from "../ikonen";
import p from "../pillen.module.css";
import { teilKennung, Umlegen } from "./Umlegen";
import type { Fachpflege } from "./useFachpflege";
import s from "./fachblatt.module.css";

/** IDA-542 — ganze Fächer umhängen: markieren, dann ans Fahrzeug, in eine Tasche oder in eine neue. */
export function FaecherVerschieben({ daten, wahl, onWahl, pflege, auch, onFertig }: {
  daten: FachBlattDaten;
  /** Die Namen der markierten Fächer. */
  wahl: ReadonlySet<string>; onWahl: (w: Set<string>) => void;
  pflege: Fachpflege; auch: string;
  /** Mit dem Fach, das danach offen ist; `null`: nichts getan. */
  onFertig: (fach: string | null) => void;
}) {
  const [neu, setNeu] = useState(false);
  const faecher = daten.faecher.filter((f) => !f.umriss);
  const gewaehlt = faecher.filter((f) => wahl.has(f.name));
  const namen = gewaehlt.map((f) => f.name);
  const taschen = daten.faecher.filter((f) => f.umriss).map((f) => f.name);
  const was = gewaehlt.length === 1 ? kurzName(namen[0]!, gewaehlt[0]!.tasche) ?? namen[0]! : `${gewaehlt.length} Fächer`;
  const orte = [{ tasche: null, text: daten.name }, ...taschen.map((t) => ({ tasche: t, text: t }))]
    .filter((o) => gewaehlt.length === 0 || gewaehlt.some((f) => f.tasche !== o.tasche))
    .filter((o) => o.tasche !== null || taschen.length > 0);
  const vorschlag = taschenName(namen);

  const verschiebe = (tasche: string | null) => void pflege
    .tue({ art: "fach-umhaengen", faecher: namen, tasche }, `${was} ${tasche === null ? "aus der Tasche genommen" : `in ${tasche}`}${auch}`)
    .then((w) => { if (w) onFertig(w.fach); });

  return (
    <section className={s.inhalt} data-rolle="faecher-verschieben" aria-label="Fächer verschieben">
      <header><h2>Fächer verschieben</h2><Button onClick={() => onFertig(null)}>Fertig</Button></header>
      <Umlegen
        teile={faecher.map((f) => ({ art: "fach", id: f.name, name: kurzName(f.name, f.tasche) ?? f.name, neben: f.tasche }))}
        wahl={new Set(namen.map((id) => teilKennung({ art: "fach", id })))}
        onWahl={(w) => onWahl(new Set(faecher.map((f) => f.name).filter((id) => w.has(teilKennung({ art: "fach", id })))))}
        frage={gewaehlt.length > 1 ? `${gewaehlt.length} Fächer wohin?` : "Wohin?"}
        ziele={orte.map((o) => ({ name: o.tasche, nr: null, text: o.text }))} onZiel={verschiebe}
        dazu={(
          <button type="button" disabled={gewaehlt.length === 0} aria-pressed={neu} onClick={() => setNeu(!neu)}>
            <Ikone name="plus" groesse={18} /><span>Neue Tasche</span>
          </button>
        )}
      />
      {neu && gewaehlt.length > 0 ? (
        <NeueTasche
          vorschlag={vorschlag !== null && !taschen.includes(vorschlag) ? vorschlag : ""}
          onAnlegen={(name, umriss) => void pflege
            .tue({ art: "tasche-aus", faecher: namen, name, umriss }, (w) => `${w.fach} ist jetzt eine Tasche${auch}`)
            .then((w) => { if (w) onFertig(w.fach); })}
        />
      ) : null}
    </section>
  );
}

function NeueTasche({ vorschlag, onAnlegen }: { vorschlag: string; onAnlegen: (name: string, umriss: TaschenUmriss) => void }) {
  const [form] = Form.useForm<{ name: string }>();
  const name = Form.useWatch("name", form) ?? vorschlag;
  const [gewaehlt, setGewaehlt] = useState<TaschenUmriss | null>(null);
  const umriss = gewaehlt ?? umrissAusName(name);
  return (
    <Form form={form} layout="vertical" initialValues={{ name: vorschlag }} onFinish={(w) => onAnlegen(w.name.trim(), umriss)}>
      <Form.Item name="name" label="Name der Tasche" rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}>
        <Input maxLength={80} autoComplete="off" autoFocus />
      </Form.Item>
      <Form.Item>
        <div className={p.pillen} role="group" aria-label="Umriss der Tasche">
          {TASCHEN_UMRISSE.map((u) => (
            <button key={u} type="button" className={p.pille} aria-pressed={umriss === u} onClick={() => setGewaehlt(u)}>{UMRISS_LABEL[u]}</button>
          ))}
        </div>
      </Form.Item>
      <Button type="primary" htmlType="submit">Tasche anlegen</Button>
    </Form>
  );
}
