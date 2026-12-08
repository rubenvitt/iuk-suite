import { headers } from "next/headers";
import Link from "next/link";
import { Card, Empty } from "antd";
import { Statuschip } from "@/core/status/Statuschip";
import { getDb } from "../_db/client";
import { requireAbstimmenHost } from "../_lib/host";
import { wahlenFuer } from "../_lib/wahl/abfragen";
import { STATUS_TITEL, STATUS_TON } from "../_lib/wahl/oberflaeche";
import { akteurAus, requireAbstimmenZugang } from "../_lib/zugang";
import s from "../_ui/abstimmen.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Abstimmen" };

const KURZLISTE = 5;

/** Übersicht: zwei Abschnitte, Wahlen und Umfragen. Die Umfragen füllt eine spätere Aufgabe. */
export default async function AbstimmenStart() {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  const wahlen = wahlenFuer(getDb(), akteurAus(viewer));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Card title="Wahlen" extra={<Link href="/wahlen/neu">Wahl anlegen</Link>}>
        {wahlen.length === 0 ? (
          <Empty description="Noch keine Wahl angelegt." />
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {wahlen.slice(0, KURZLISTE).map((w) => (
              <div key={w.id} className={s.reihe} style={{ justifyContent: "space-between" }}>
                <Link href={`/wahlen/${w.id}`}>{w.titel}</Link>
                <Statuschip ton={STATUS_TON[w.status]}>{STATUS_TITEL[w.status]}</Statuschip>
              </div>
            ))}
            {wahlen.length > KURZLISTE ? <Link href="/wahlen">Alle {wahlen.length} Wahlen</Link> : null}
          </div>
        )}
      </Card>
      <Card title="Umfragen" extra={<Link href="/umfragen">Umfrage anlegen</Link>}>
        <Empty description="Noch keine Umfrage angelegt." />
      </Card>
    </div>
  );
}
