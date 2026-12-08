import { headers } from "next/headers";
import Link from "next/link";
import { Card, Empty } from "antd";
import { requireAbstimmenHost } from "../_lib/host";
import { requireAbstimmenZugang } from "../_lib/zugang";

export const dynamic = "force-dynamic";

/** Übersicht: zwei Abschnitte, Wahlen und Umfragen. Die Listen füllen die späteren Aufgaben; jetzt nur das Gerüst. */
export default async function AbstimmenStart() {
  requireAbstimmenHost(await headers());
  await requireAbstimmenZugang();
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Card title="Wahlen" extra={<Link href="/wahlen/neu">Wahl anlegen</Link>}>
        <Empty description="Noch keine Wahl angelegt." />
      </Card>
      <Card title="Umfragen" extra={<Link href="/umfragen">Umfragen</Link>}>
        <Empty description="Noch keine Umfrage angelegt." />
      </Card>
    </div>
  );
}

export const metadata = { title: "Abstimmen" };
