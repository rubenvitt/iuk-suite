"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button, Progress } from "antd";
import s from "../abstimmen.module.css";

/** 5 s, solange die Wahl offen ist (Brief Task 4; Vorbild `feedback/_ui/Aktualisierer.tsx`). */
export const BETEILIGUNG_TAKT_MS = 5_000;

/**
 * „12 von 20 Stimmen abgegeben“ — die einzige Zahl, die eine offene Wahl zeigt: verbrauchte Codes, kein Inhalt.
 * `live`: alle 5 s `router.refresh()`, nur bei sichtbarem Dokument. Darunter immer „Stand: …“ (serverseitig
 * formatiert), damit eine stehende Zahl nicht wie eine gemessene aussieht.
 */
export function Beteiligung({ abgegeben, ausgegeben, stand, live }: { abgegeben: number; ausgegeben: number; stand: string; live: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!live) return;
    const takt = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, BETEILIGUNG_TAKT_MS);
    return () => clearInterval(takt);
  }, [live, router]);

  const anteil = ausgegeben > 0 ? Math.min(100, Math.round((abgegeben / ausgegeben) * 100)) : 0;
  return (
    <div data-rolle="beteiligung">
      <div className={s.zahlZeile}>
        <span className={s.grosseZahl}>{abgegeben}</span>
        <span>von {ausgegeben} {ausgegeben === 1 ? "Stimme" : "Stimmen"} abgegeben</span>
      </div>
      <Progress percent={anteil} showInfo={false} aria-label="Beteiligung" />
      <div className={s.reihe} style={{ justifyContent: "space-between" }}>
        <p className={s.neben} aria-live="polite">{anteil} % · Stand: {stand}</p>
        {live ? <Button type="text" onClick={() => router.refresh()}>Aktualisieren</Button> : null}
      </div>
    </div>
  );
}
