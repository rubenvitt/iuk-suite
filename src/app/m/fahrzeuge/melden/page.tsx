import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { Result } from "antd";
import { moduleUrl } from "@/core/shell/moduleUrl";
import { turnstileSiteKey } from "@/core/turnstile/server";
import { getDb } from "../_db/client";
import { requireFahrzeugeHost } from "../_lib/host";
import { ladeMeldeKontext, meldeFahrzeuge } from "../_lib/technik/direkt";
import { leseSitzung, TECHNIK_COOKIE } from "../_lib/technik/sitzung";
import { meldeZugriff, namensVorschlag } from "../_lib/technik/zugriff";
import { ladeRahmen } from "../_lib/technik/rahmen";
import { CheckRahmen } from "../_ui/check/CheckRahmen";
import { MangelMelden } from "../_ui/check/MangelMelden";
import s from "../_ui/check/check.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mangel melden",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const einWert = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? v[0] : v) ?? null;

/**
 * Mangel am Fahrzeug melden (IDA-490, Etappe 3), äußerer Pfad `/melden`. Drei Wege hinein: angemeldet mit Zugang zum
 * Modul und der Meldelink (`?k=`) wählen das Fahrzeug (`?fahrzeug=`), die Sitzung aus dem Lagerbuch hat genau eines.
 * Über den Meldelink stehen bekannte Mängel nur mit ihrer Kurzfassung (`ladeMeldeKontext`).
 */
export default async function MeldenSeite({ searchParams }: { searchParams: Promise<{ k?: string | string[]; fahrzeug?: string | string[] }> }) {
  requireFahrzeugeHost(await headers());
  const roh = await searchParams;
  const k = einWert(roh.k);
  const cookie = (await cookies()).get(TECHNIK_COOKIE)?.value;
  const zugriff = await meldeZugriff(cookie, k);
  if (!zugriff) {
    return (
      <CheckRahmen aktiv="mangel" daten={await ladeRahmen(zugriff, null, null)}><div className={s.telefon}>
        <section className={s.karte} data-rolle="ohne-zugang">
          <Result status="info" title="Dein Zugang gilt nicht mehr" subTitle="Scanne den QR-Code erneut." extra={<a href="/login?callbackUrl=%2Fmelden">Anmelden</a>} />
        </section>
      </div></CheckRahmen>
    );
  }
  const db = getDb();
  const sitzung = zugriff.art === "link" ? null : await leseSitzung(cookie);
  const ohneBindung = zugriff.art !== "sitzung";
  const fahrzeuge = ohneBindung ? meldeFahrzeuge(db) : null;
  const meldelink = zugriff.art === "link" ? k : null;
  const gewuenscht = einWert(roh.fahrzeug);
  let stammId: string | null;
  if (zugriff.art === "sitzung") stammId = zugriff.sitzung.stammId;
  else if (zugriff.art === "link") stammId = fahrzeuge!.some((f) => f.id === gewuenscht) ? gewuenscht : null;
  else stammId = gewuenscht ?? sitzung?.stammId ?? null;

  const kontext = stammId ? ladeMeldeKontext(db, stammId, zugriff.art === "link") : null;
  if (!kontext) {
    if (!ohneBindung) {
      return (
        <CheckRahmen aktiv="mangel" daten={await ladeRahmen(zugriff, null, null)}><div className={s.telefon}>
          <section className={s.karte}><Result status="warning" title="Dieses Fahrzeug gibt es nicht mehr." /></section>
        </div></CheckRahmen>
      );
    }
    return (
      <CheckRahmen aktiv="mangel" daten={await ladeRahmen(zugriff, null, null)}><div className={s.telefon}>
        <section className={s.karte}>
          <h1 className={s.titel}>Mangel melden</h1>
          <ul className={s.wahlListe} data-rolle="fahrzeugwahl">
            {fahrzeuge!.map((f) => (
              <li key={f.id}><Link href={`/melden?${new URLSearchParams({ ...(meldelink ? { k: meldelink } : {}), fahrzeug: f.id })}`} prefetch={false}>{f.titel}</Link></li>
            ))}
          </ul>
        </section>
      </div></CheckRahmen>
    );
  }
  // Nur für das Fahrzeug, von dessen Lagerbuch-Einheit es herging.
  const einheit = sitzung?.stammId === kontext.stammId ? sitzung.einheit : null;
  const lagerbuch = einheit ? moduleUrl("lagerbuch") : null;
  const rahmen = await ladeRahmen(zugriff, sitzung, kontext.stammId);
  return (
    <CheckRahmen aktiv="mangel" daten={rahmen}>
      <MangelMelden
        key={kontext.stammId}
        kontext={kontext}
        name={zugriff.art === "link" ? "" : namensVorschlag(zugriff)}
        fahrzeuge={rahmen.art === "lagerbuch" ? null : fahrzeuge}
        meldelink={meldelink}
        turnstile={zugriff.art === "link" ? turnstileSiteKey() : null}
        ausruestung={lagerbuch ? `${lagerbuch}/helfer/mangel?${new URLSearchParams({ ort: einheit! })}` : null}
        andererOrt={lagerbuch ? `${lagerbuch}/helfer/mangel?wahl=1` : null}
        zurueck={lagerbuch
          ? { href: `${lagerbuch}/helfer/fahrzeug?${new URLSearchParams({ fz: einheit! })}`, text: "Zurück zum Check" }
          : zugriff.art === "konto" ? { href: `/fahrzeug/${encodeURIComponent(kontext.stammId)}`, text: "Zum Fahrzeug" } : null}
      />
    </CheckRahmen>
  );
}
