"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card } from "antd";
import type { Aufgabenliste } from "../../_lib/technik/fuhrpark";
import s from "./technik.module.css";

/** So viele Einträge zeigt eine Liste, bevor der Rest aufgeklappt wird. */
const KURZ = 3;

/** Die Aufgaben für den Fuhrpark über der Fahrzeugliste (IDA-490, Etappe 4). Ohne Aufgaben steht hier nichts. */
export function Aufgaben({ listen }: { listen: Aufgabenliste[] }) {
  if (listen.length === 0) return null;
  return (
    <section className={s.aufgaben} aria-label="Aufgaben" data-rolle="aufgaben">
      {listen.map((l) => <Liste key={l.schluessel} liste={l} />)}
    </section>
  );
}

function Liste({ liste: l }: { liste: Aufgabenliste }) {
  const [alle, setAlle] = useState(false);
  return (
    <Card title={l.titel} extra={<span className={s.ziffern}>{l.eintraege.length}</span>} data-aufgaben={l.schluessel}>
      <ul className={s.liste}>
        {(alle ? l.eintraege : l.eintraege.slice(0, KURZ)).map((a) => (
          <li key={a.id}>
            <Link href={a.href}>{a.titel}</Link>
            {a.text ? <span className={s.unter}>{a.text}</span> : null}
          </li>
        ))}
      </ul>
      {l.eintraege.length > KURZ && <Button type="link" style={{ paddingInline: 0 }} onClick={() => setAlle(!alle)}>{alle ? "Weniger anzeigen" : "Alle anzeigen"}</Button>}
    </Card>
  );
}
