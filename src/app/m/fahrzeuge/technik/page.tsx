import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { Result } from "antd";
import { getDb } from "../_db/client";
import { fahrzeugTitel } from "../_lib/akte/anzeige";
import { listeFahrzeuge } from "../_lib/daten";
import { requireFahrzeugeHost } from "../_lib/host";
import { ladeCheckKontext } from "../_lib/technik/check";
import { leseSitzung, TECHNIK_COOKIE } from "../_lib/technik/sitzung";
import { darfPruefen, namensVorschlag, technikZugriff } from "../_lib/technik/zugriff";
import { TechnikCheck } from "../_ui/check/TechnikCheck";
import s from "../_ui/check/check.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Technischer Check",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const einWert = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? v[0] : v) ?? null;

/**
 * Der technische Check am Fahrzeug (IDA-490, Etappe 2), äußerer Pfad `/technik`. Zwei Wege hinein: angemeldet
 * mit Zugang zum Modul (jedes Fahrzeug, `?fahrzeug=<id>`), oder die Sitzung aus dem Übergang des Lagerbuchs (genau
 * ihr Fahrzeug; ein `?fahrzeug=` ändert daran nichts). Zugehörigkeit aus der Datenbank, nie aus der Adresse.
 */
export default async function TechnikSeite({ searchParams }: { searchParams: Promise<{ fahrzeug?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  const cookie = (await cookies()).get(TECHNIK_COOKIE)?.value;
  const zugriff = await technikZugriff(cookie);
  if (!zugriff || !darfPruefen(zugriff)) {
    return (
      <div className={s.telefon}>
        <section className={s.karte} data-rolle="ohne-zugang">
          <Result status="info" title="Deine Sitzung ist abgelaufen" subTitle="Scanne den QR-Code am Fahrzeug erneut." extra={<a href="/login?callbackUrl=%2Ftechnik">Anmelden</a>} />
        </section>
      </div>
    );
  }
  const db = getDb();
  const gewuenscht = einWert((await searchParams).fahrzeug);
  let stammId: string | null;
  let fahrzeuge: { id: string; titel: string }[] | null = null;
  if (zugriff.art === "konto") {
    fahrzeuge = listeFahrzeuge(db).filter((f) => f.aktiv).map((f) => ({ id: f.id, titel: fahrzeugTitel(f) }));
    const ausSitzung = (await leseSitzung(cookie))?.stammId ?? null;
    const alle = new Set(listeFahrzeuge(db).map((f) => f.id));
    stammId = gewuenscht && alle.has(gewuenscht) ? gewuenscht : ausSitzung && alle.has(ausSitzung) ? ausSitzung : null;
    if (!stammId) {
      return (
        <div className={s.telefon}>
          <section className={s.karte}>
            <h1 className={s.titel}>Technischer Check</h1>
            <ul className={s.wahlListe} data-rolle="fahrzeugwahl">
              {fahrzeuge.map((f) => <li key={f.id}><Link href={`/technik?${new URLSearchParams({ fahrzeug: f.id })}`}>{f.titel}</Link></li>)}
            </ul>
          </section>
        </div>
      );
    }
  } else {
    stammId = zugriff.sitzung.stammId;
  }
  const kontext = ladeCheckKontext(db, stammId);
  if (!kontext) {
    return (
      <div className={s.telefon}>
        <section className={s.karte}><Result status="warning" title="Dieses Fahrzeug gibt es nicht mehr." /></section>
      </div>
    );
  }
  return <TechnikCheck key={kontext.stammId} kontext={kontext} name={namensVorschlag(zugriff)} fahrzeuge={fahrzeuge} angemeldet={zugriff.art === "konto"} />;
}
