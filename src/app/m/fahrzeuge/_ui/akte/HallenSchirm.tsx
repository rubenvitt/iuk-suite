"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { zeitFormat } from "@/core/zeit";
import { ERREICHBAR_PFAD, GESPEICHERT_KOPF, TAFEL_KENNUNG } from "../../_lib/halle/kopie";
import { SeitenDauer } from "./HallenSeiten";
import { seiteNeuLaden } from "./seiteNeuLaden";
import s from "./akte.module.css";

/** Die Stände kommen vom Server; etwa jede Minute holt die Tafel sie neu. */
export const HALLE_TAKT_MS = 60_000;
/** Drei verpasste Takte, dann sagt die Tafel, dass ihre Termine alt sein können. */
export const HALLE_VERALTET_MS = 3 * HALLE_TAKT_MS;
/** So lange steht eine Ansicht mindestens, bevor die nächste kommt; blättert sie, dann bis zu ihrer letzten Seite. */
export const WECHSEL_MS = 30_000;
const UHR_TAKT_MS = 15_000;
const GEDULD_MS = 20_000;

/** Wann die gespeicherte Tafel vom Server kam (`_lib/halle/swQuelle.ts`); `null` ohne gespeicherte Tafel. */
async function gespeichertUm(): Promise<number | null> {
  const kopie = "caches" in window ? await caches.match(window.location.href) : undefined;
  return Number(kopie?.headers.get(GESPEICHERT_KOPF)) || null;
}

export interface Schirmansicht { id: string; titel: string; inhalt: ReactNode }

/**
 * Der Rahmen der Hallentafel: Titel, Uhr, Wechsel der Ansichten und der Takt. Zu bedienen gibt es hier nichts (IDA-502).
 * Die Uhr steht erst nach dem Laden da (leer im Server-HTML), damit Server und Browser nicht zwei verschiedene
 * Minuten schreiben; die Zone ist die der Suite (`zeitFormat`, je Aufruf).
 *
 * Ein Bildschirm ohne Tastatur bliebe auf jeder Fehlerseite stehen. Darum wechselt die Tafel ihr Bild nur gegen eines,
 * das sie vorher geprüft hat: erst antwortet der Server, dann liefert ein Probeabruf der eigenen Adresse eine fertige
 * Tafel. Sonst bleibt das letzte Bild, nach drei Takten mit einem Hinweis darüber.
 *
 * - Dieselbe Fassung der App (`revision`): `router.refresh()` holt die Stände.
 * - Eine neue Fassung: die Seite lädt ganz neu, aber erst, wenn sie in zwei Takten nacheinander antwortet. Während
 *   der Übergabe laufen alte und neue nebeneinander.
 * - Beim Start ist die App nicht da: dann steht hier die gespeicherte Tafel, sofort mit dem Hinweis (IDA-503).
 * - 404 (Link widerrufen) oder Umleitung (Sitzung abgelaufen) in zwei Takten nacheinander: dann zeigt sie das auch.
 */
export function HallenSchirm({ ansichten, revision }: { ansichten: Schirmansicht[]; revision: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [veraltetSeit, setVeraltetSeit] = useState<string | null>(null);
  const [nr, setNr] = useState(0);
  const [dauer, setDauer] = useState(0);
  // Wann zuletzt eine fertige Tafel kam (Laden der Seite zählt mit), in der Zeit des Browsers.
  const zuletzt = useRef(0);
  /** Beim Start war die App nicht da, und seither kam keine fertige Tafel. */
  const ohneApp = useRef(false);
  /** Was der vorige Takt vorfand und dieser bestätigen muss. */
  const vorher = useRef("");

  useEffect(() => {
    const format = (optionen: Intl.DateTimeFormatOptions, t: number) => zeitFormat("de-DE", optionen).format(t);
    const zeige = () => {
      const jetzt = Date.now();
      setText(format({ weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }, jetzt));
      const seit = zuletzt.current;
      const tag = (t: number) => format({ day: "2-digit", month: "2-digit" }, t);
      setVeraltetSeit(ohneApp.current || jetzt - seit > HALLE_VERALTET_MS
        ? `${tag(seit) === tag(jetzt) ? "" : `${tag(seit)}, `}${format({ hour: "2-digit", minute: "2-digit" }, seit)}`
        : null);
    };
    const bestaetigt = (fund: string): boolean => {
      const ja = vorher.current === fund;
      vorher.current = fund;
      return ja;
    };
    const hole = async () => {
      // Ein alter Bildschirm-Browser kennt `timeout` nicht; ohne Frist lädt er trotzdem weiter neu.
      const signal = AbortSignal.timeout?.(GEDULD_MS);
      const gesund = await fetch(ERREICHBAR_PFAD, { cache: "no-store", signal });
      if (!gesund.ok) return;
      const { revision: laeuft } = await gesund.json() as { revision?: string };
      const probe = await fetch(window.location.href, { cache: "no-store", redirect: "manual", signal });
      if (probe.status === 404 || probe.type === "opaqueredirect") {
        if (bestaetigt("gesperrt")) router.refresh();
        return;
      }
      if (!probe.ok || !(await probe.text()).includes(TAFEL_KENNUNG)) return;
      zuletzt.current = Date.now();
      ohneApp.current = false;
      zeige();
      if (!laeuft || laeuft === revision) {
        vorher.current = "";
        router.refresh();
      } else if (bestaetigt(`neu ${laeuft}`)) seiteNeuLaden();
    };
    const pruefeStart = async () => {
      const geladen = zuletzt.current;
      const da = await fetch(ERREICHBAR_PFAD, { cache: "no-store", signal: AbortSignal.timeout?.(GEDULD_MS) }).then((a) => a.ok, () => false);
      if (da) return;
      const stand = await gespeichertUm().catch(() => null);
      // Ein Takt kann inzwischen eine fertige Tafel geholt haben.
      if (zuletzt.current !== geladen) return;
      ohneApp.current = true;
      zuletzt.current = stand ?? geladen;
      zeige();
    };
    if (zuletzt.current === 0) {
      zuletzt.current = Date.now();
      void pruefeStart();
    }
    zeige();
    const uhr = setInterval(zeige, UHR_TAKT_MS);
    const takt = setInterval(() => { hole().catch(() => {}); }, HALLE_TAKT_MS);
    return () => { clearInterval(uhr); clearInterval(takt); };
  }, [router, revision]);

  const anzahl = ansichten.length;
  useEffect(() => {
    if (anzahl < 2) return;
    const t = setTimeout(() => { setNr((n) => (n + 1) % anzahl); setDauer(0); }, Math.max(WECHSEL_MS, dauer));
    return () => clearTimeout(t);
  }, [anzahl, nr, dauer]);

  const ansicht = ansichten[nr % anzahl];
  return (
    <main className={s.halle} data-rolle="hallentafel" data-ansicht={ansicht.id}>
      <div className={s.halleKopf}>
        <h1 className={s.halleTitel}>{ansicht.titel}</h1>
        <span className={s.uhr} data-rolle="hallen-uhr">{text}</span>
        {veraltetSeit ? (
          <p className={s.halleVeraltet} role="status">
            Keine Verbindung seit {veraltetSeit} Uhr. Die Angaben können veraltet sein; die Tafel versucht es weiter.
          </p>
        ) : null}
      </div>
      {/* Der Hinweis nimmt Platz weg: mit ihm misst die Ansicht neu. */}
      <SeitenDauer value={setDauer}><Fragment key={`${ansicht.id} ${veraltetSeit !== null}`}>{ansicht.inhalt}</Fragment></SeitenDauer>
    </main>
  );
}
