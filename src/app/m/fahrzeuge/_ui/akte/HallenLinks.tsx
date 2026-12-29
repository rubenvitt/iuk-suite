"use client";

import { hallenlinkAnlegenAction, hallenlinkWiderrufenAction } from "../../_actions/verwaltung";
import type { HallenlinkDTO } from "../../_lib/hallenlink";
import { LinkKarte } from "./LinkKarte";

/** Links für einen Bildschirm in der Fahrzeughalle ohne Anmeldung (IDA-409). */
export function HallenLinks({ liste }: { liste: HallenlinkDTO[] }) {
  return (
    <LinkKarte
      liste={liste}
      pfad="/hallentafel"
      anlegenAction={hallenlinkAnlegenAction}
      widerrufenAction={hallenlinkWiderrufenAction}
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
