"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Button } from "antd";
import { QR_OPTIONS } from "@/core/qr";
import { SPACE } from "@/core/theme/tokens";
import { meldelinkAnlegenAction, meldelinkWiderrufenAction } from "../../_actions/verwaltung";
import type { MeldelinkDTO } from "../../_lib/meldelink";
import { LinkKarte } from "../akte/LinkKarte";

/** Der QR-Code des neuen Links zum Ausdrucken; den Schlüssel gibt es nur jetzt, deshalb als Datei aus dem Browser. */
function LinkQr({ bezeichnung, adresse }: { bezeichnung: string; adresse: string }) {
  const [bild, setBild] = useState<string | null>(null);
  useEffect(() => {
    let da = true;
    void QRCode.toDataURL(adresse, { ...QR_OPTIONS, width: 1024 }).then((x) => { if (da) setBild(x); }).catch(() => undefined);
    return () => { da = false; };
  }, [adresse]);
  if (!bild) return null;
  return (
    <div style={{ display: "flex", gap: SPACE.md, flexWrap: "wrap", alignItems: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- im Browser erzeugt, eine Data-URL */}
      <img src={bild} alt={`QR-Code: ${bezeichnung}`} width={180} height={180} />
      <Button href={bild} download={`Mangel melden ${bezeichnung}.png`}>QR-Code herunterladen</Button>
    </div>
  );
}

/** Meldelinks (IDA-490, Etappe 3): Mängel an Fahrzeugen melden ohne Anmeldung, als QR-Code in der Halle. */
export function MeldeLinks({ liste }: { liste: MeldelinkDTO[] }) {
  return (
    <LinkKarte
      liste={liste}
      pfad="/melden"
      anlegenAction={meldelinkAnlegenAction}
      widerrufenAction={meldelinkWiderrufenAction}
      zusatz={(l) => <LinkQr {...l} />}
      texte={{
        titel: "Mangel melden ohne Anmeldung",
        hinweis: "Wer den Link öffnet, kann an jedem Fahrzeug im Dienst einen Mangel melden, bis du den Link widerrufst.",
        naechster: null,
        widerrufen: "Mit diesem Link und seinem QR-Code lässt sich danach nichts mehr melden.",
        platzhalter: "zum Beispiel Aushang Halle",
        liste: "Meldelinks",
        testId: "neuer-meldelink",
      }}
    />
  );
}
