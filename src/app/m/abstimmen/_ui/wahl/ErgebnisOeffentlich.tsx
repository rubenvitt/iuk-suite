"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Switch } from "antd";
import { ergebnisOeffentlichSetzen } from "../../_actions/wahl";
import s from "../abstimmen.module.css";
import { KopierZeile } from "./WahlAktionen";

/**
 * Der Schalter „Öffentlicher Ergebnislink“ (Spec Teil 1, standardmäßig aus). An: unter `/ergebnis/<geheimnis>`
 * steht das Ergebnis mit Bild ohne Anmeldung. Die Adresse trägt ein eigenes Zeichen (`ergebnisZeichen` in
 * `abfragen.ts`), nicht das Beamer-Geheimnis; aus schaltet sie wirklich ab.
 */
export function ErgebnisOeffentlich({ wahlId, an, adresse }: { wahlId: string; an: boolean; adresse: string }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [laeuft, setLaeuft] = useState(false);

  async function setze(neu: boolean) {
    setLaeuft(true);
    const r = await ergebnisOeffentlichSetzen(wahlId, neu).catch(() => null);
    setLaeuft(false);
    if (!r?.ok) { void message.warning(r?.fehler ?? "Das ging nicht. Bitte lade die Seite neu."); return; }
    router.refresh();
  }

  return (
    <div className={s.spalte} style={{ gap: 12 }}>
      <label className={s.reihe} style={{ gap: 12 }}>
        <Switch checked={an} loading={laeuft} onChange={(neu) => void setze(neu)} />
        <span>Ergebnis über einen Link ohne Anmeldung zeigen</span>
      </label>
      {an ? (
        <div className={s.linkzelle}>
          <span className={s.link}>{adresse}</span>
          <KopierZeile text={adresse} beschriftung="Ergebnislink kopieren" />
        </div>
      ) : (
        <p className={s.neben}>Aus: Das Ergebnis steht nur hier und auf dem Beamer.</p>
      )}
    </div>
  );
}
