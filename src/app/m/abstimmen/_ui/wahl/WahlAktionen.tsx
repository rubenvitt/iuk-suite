"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { wahlLoeschen, wahlSchliessen } from "../../_actions/wahl";
import { kopiere } from "../zwischenablage";

/**
 * „Wahl schließen“ — ein geplanter Schritt, kein Notausgang: Knopf `primary` (Tinte), Rückfrage im Dialog.
 * Danach kann niemand mehr abstimmen; ausgezählt wird mit dem Auszählschlüssel.
 */
export function SchliessenKnopf({ wahlId, abgegeben }: { wahlId: string; abgegeben: number }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [laeuft, setLaeuft] = useState(false);
  return (
    <Button type="primary" loading={laeuft} onClick={() =>
      modal.confirm({
        title: "Wahl schließen?",
        content: `Danach kann niemand mehr abstimmen. ${abgegeben === 1 ? "1 Stimme liegt" : `${abgegeben} Stimmen liegen`} in der Urne; ausgezählt wird mit dem Auszählschlüssel.`,
        okText: "Schließen",
        cancelText: "Abbrechen",
        onOk: async () => {
          setLaeuft(true);
          const r = await wahlSchliessen(wahlId).catch(() => null);
          setLaeuft(false);
          if (!r?.ok) { void message.warning(r?.fehler ?? "Das ging nicht. Bitte lade die Seite neu."); return; }
          router.refresh();
        },
      })
    }>
      Wahl schließen
    </Button>
  );
}

/**
 * „Wahl löschen“ — nur im Entwurf und nach der Auszählung (der Server prüft selbst). Optik und Wörter wie
 * „Umfrage löschen“: Textknopf `danger`, Rückfrage mit roter Bestätigung (Falle 3: nie Primäraktion).
 * Nach der Auszählung sagt die Rückfrage, dass auch das Ergebnis geht, und bietet vorher das Ergebnisbild an.
 */
export function LoeschenKnopf({ wahlId, ausgezaehlt, bild }: { wahlId: string; ausgezaehlt: boolean; bild?: string }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [laeuft, setLaeuft] = useState(false);
  const inhalt = ausgezaehlt ? (
    <>
      <p style={{ margin: 0 }}>
        Löscht die Wahl mit Ergebnis und Stimmzetteln unwiderruflich. Hier bleibt kein Protokoll — halte das Ergebnis
        vorher im Protokoll der Versammlung fest. Beamer und Ergebnislink führen danach ins Leere.
      </p>
      {bild ? (
        <p style={{ margin: "12px 0 0" }}>
          <a href={bild} download>Ergebnisbild herunterladen</a>
        </p>
      ) : null}
    </>
  ) : "Löscht den Entwurf mit Titel und Kandidierenden unwiderruflich.";
  return (
    <Button danger type="text" loading={laeuft} icon={<Icons8Ikone name="trash" groesse={16} />} onClick={() =>
      modal.confirm({
        title: "Wahl löschen?",
        content: inhalt,
        okText: "Löschen",
        okButtonProps: { danger: true },
        cancelText: "Abbrechen",
        onOk: async () => {
          setLaeuft(true);
          const r = await wahlLoeschen(wahlId).catch(() => null);
          setLaeuft(false);
          if (!r?.ok) { void message.warning(r?.fehler ?? "Das ging nicht. Bitte lade die Seite neu."); return; }
          void message.success("Wahl gelöscht.");
          router.push("/wahlen");
        },
      })
    }>
      Wahl löschen
    </Button>
  );
}

/** Eine Adresse zum Kopieren (Beamer-Adresse). */
export function KopierZeile({ text, beschriftung }: { text: string; beschriftung: string }) {
  const { message } = App.useApp();
  return (
    <Button icon={<Icons8Ikone name="copy" groesse={16} />} aria-label={beschriftung} onClick={() => {
      void kopiere(text).then((r) => {
        if (r === "kopiert") void message.success("Adresse kopiert.");
        else void message.warning("Kopieren ging nicht. Markiere die Adresse und kopiere sie selbst.");
      });
    }}>
      Kopieren
    </Button>
  );
}
