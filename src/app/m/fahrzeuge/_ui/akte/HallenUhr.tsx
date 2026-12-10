"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zeitFormat } from "@/core/zeit";

/** Die Stände kommen vom Server; etwa jede Minute holt die Tafel sie neu. */
export const HALLE_TAKT_MS = 60_000;
/** Drei verpasste Takte, dann sagt die Tafel, dass ihre Termine alt sein können. */
export const HALLE_VERALTET_MS = 3 * HALLE_TAKT_MS;
const UHR_TAKT_MS = 15_000;
/** Ohne Anmeldung erreichbar (`core/routing.ts`) und 503, wenn die Datenbank des Moduls fehlt. */
const ERREICHBAR_PFAD = "/api/health/fahrzeuge";

/**
 * Uhr und Takt der Hallentafel. Die Uhr steht erst nach dem Laden da (leer im Server-HTML), damit Server
 * und Browser nicht zwei verschiedene Minuten schreiben; die Zone ist die der Suite (`zeitFormat`, je
 * Aufruf). `router.refresh()` rendert die Server-Seite neu, ohne die Seite zu laden.
 *
 * Vor jedem `refresh()` fragt die Tafel, ob der Server antwortet (IDA-409): scheitert der RSC-Abruf, fällt
 * Next auf einen harten Seitenaufruf zurück (`fetch-server-response.js`, `doMpaNavigation`), und ein
 * Bildschirm ohne Tastatur bliebe auf der Fehlerseite des Browsers stehen, etwa nach einem Deploy. Ist die
 * Sitzung abgelaufen, leitet `proxy.ts` den Abruf auf `/login` um: die Tafel zeigt dann die Anmeldung.
 * Antwortet der Server drei Takte lang nicht, steht ein Hinweis über der Tabelle.
 */
export function HallenUhr({ className, hinweisKlasse }: { className?: string; hinweisKlasse?: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [veraltetSeit, setVeraltetSeit] = useState<string | null>(null);
  // Wann der Server zuletzt geantwortet hat (Laden der Seite zählt mit), in der Zeit des Browsers.
  const zuletzt = useRef(0);

  useEffect(() => {
    const format = (optionen: Intl.DateTimeFormatOptions, t: number) => zeitFormat("de-DE", optionen).format(t);
    const zeige = () => {
      const jetzt = Date.now();
      setText(format({ weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }, jetzt));
      setVeraltetSeit(jetzt - zuletzt.current > HALLE_VERALTET_MS ? format({ hour: "2-digit", minute: "2-digit" }, zuletzt.current) : null);
    };
    zuletzt.current = Date.now();
    zeige();
    const uhr = setInterval(zeige, UHR_TAKT_MS);
    const takt = setInterval(() => {
      fetch(ERREICHBAR_PFAD, { cache: "no-store" }).then((r) => {
        if (!r.ok) return;
        zuletzt.current = Date.now();
        zeige();
        router.refresh();
      }, () => {});
    }, HALLE_TAKT_MS);
    return () => { clearInterval(uhr); clearInterval(takt); };
  }, [router]);

  return (
    <>
      <span className={className} data-rolle="hallen-uhr">{text}</span>
      {veraltetSeit ? (
        <p className={hinweisKlasse} role="status">
          Keine Verbindung seit {veraltetSeit} Uhr. Die Termine können veraltet sein; die Tafel versucht es weiter.
        </p>
      ) : null}
    </>
  );
}
