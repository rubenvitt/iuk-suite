import { headers } from "next/headers";
import Link from "next/link";
import { Card, Empty } from "antd";
import { Statuschip } from "@/core/status/Statuschip";
import { getDb } from "../_db/client";
import { requireAbstimmenHost } from "../_lib/host";
import { umfragenFuer } from "../_lib/umfrage/abfragen";
import { antwortenText, UMFRAGE_STATUS_TITEL, UMFRAGE_STATUS_TON } from "../_lib/umfrage/oberflaeche";
import { wahlenFuer } from "../_lib/wahl/abfragen";
import { STATUS_TITEL, STATUS_TON } from "../_lib/wahl/oberflaeche";
import { akteurAus, requireAbstimmenZugang } from "../_lib/zugang";
import s from "../_ui/abstimmen.module.css";
import { NeueUmfrageKnopf } from "../_ui/umfrage/UmfrageListe";

export const dynamic = "force-dynamic";
export const metadata = { title: "Abstimmen" };

const KURZLISTE = 5;

/** Übersicht: zwei Abschnitte, Wahlen und Umfragen, je die neuesten fünf. */
export default async function AbstimmenStart() {
  requireAbstimmenHost(await headers());
  const viewer = await requireAbstimmenZugang();
  const akteur = akteurAus(viewer);
  const wahlen = wahlenFuer(getDb(), akteur);
  const umfragen = umfragenFuer(getDb(), akteur);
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
      <Card title="Umfragen" extra={<NeueUmfrageKnopf primaer={false} />}>
        {umfragen.length === 0 ? (
          <Empty description="Noch keine Umfrage angelegt." />
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {umfragen.slice(0, KURZLISTE).map((u) => (
              <div key={u.id} className={s.reihe} style={{ justifyContent: "space-between" }}>
                <Link href={`/umfragen/${u.id}`}>{u.titel}</Link>
                <span className={s.reihe}>
                  <span className={s.neben}>{antwortenText(u.antworten)}</span>
                  <Statuschip ton={UMFRAGE_STATUS_TON[u.status]}>{UMFRAGE_STATUS_TITEL[u.status]}</Statuschip>
                </span>
              </div>
            ))}
            {umfragen.length > KURZLISTE ? <Link href="/umfragen">Alle {umfragen.length} Umfragen</Link> : null}
          </div>
        )}
      </Card>
    </div>
  );
}
