"use client";

import { useState } from "react";
import { App, Select } from "antd";
import { hallenlinkAnlegenAction, hallenlinkAnzeigeAction, hallenlinkWiderrufenAction } from "../../_actions/verwaltung";
import type { HallenlinkDTO } from "../../_lib/hallenlink";
import { LinkKarte } from "./LinkKarte";
import s from "./akte.module.css";

type Ansichten = { value: string; label: string }[];

/** Was der Bildschirm zeigt (IDA-502); mehrere Ansichten wechseln sich ab. Gespeichert wird sofort. */
function Anzeige({ link, ansichten }: { link: HallenlinkDTO; ansichten: Ansichten }) {
  const { message } = App.useApp();
  const bekannt = (link.anzeige ?? []).filter((x) => ansichten.some((a) => a.value === x));
  const [wahl, setWahl] = useState(bekannt);
  const [laeuft, setLaeuft] = useState(false);
  const id = `anzeige-${link.id}`;
  const setze = (neu: string[]) => {
    if (neu.length === 0) return void message.warning("Wähl mindestens eine Ansicht.");
    const alt = wahl;
    const scheitert = (text: string) => { setWahl(alt); void message.warning(text); };
    setWahl(neu);
    setLaeuft(true);
    void hallenlinkAnzeigeAction(link.id, neu)
      .then((r) => { if (r.ok) void message.success("Gespeichert. Der Bildschirm zeigt es in etwa einer Minute."); else scheitert(r.fehler); })
      .catch(() => scheitert("Speichern ist fehlgeschlagen. Bitte noch einmal versuchen."))
      .finally(() => setLaeuft(false));
  };
  return (
    <div className={s.anzeige}>
      <label htmlFor={id} className={s.klein}>Zeigt</label>
      <Select id={id} aria-label={`Ansichten für ${link.bezeichnung}`} mode="multiple" value={wahl} options={ansichten} loading={laeuft} optionFilterProp="label" placeholder="wie am Bildschirm geöffnet" onChange={setze} />
    </div>
  );
}

/** Links für einen Bildschirm in der Fahrzeughalle ohne Anmeldung (IDA-409). */
export function HallenLinks({ liste, ansichten }: { liste: HallenlinkDTO[]; ansichten: Ansichten }) {
  return (
    <LinkKarte
      liste={liste}
      pfad="/hallentafel"
      anlegenAction={hallenlinkAnlegenAction}
      widerrufenAction={hallenlinkWiderrufenAction}
      jeLink={(l) => <Anzeige link={l} ansichten={ansichten} />}
      texte={{
        titel: "Hallentafel ohne Anmeldung",
        hinweis: "Für einen Bildschirm in der Fahrzeughalle: Wer den Link öffnet, sieht die Hallentafel ohne Konto, bis du den Link widerrufst.",
        naechster: "Öffne ihn auf dem Bildschirm in der Halle, am besten als Startseite:",
        widerrufen: "Der Bildschirm mit diesem Link zeigt die Tafel danach nicht mehr.",
        platzhalter: "zum Beispiel Bildschirm Halle",
        liste: "Hallenlinks",
        testId: "neuer-hallenlink",
      }}
    />
  );
}
