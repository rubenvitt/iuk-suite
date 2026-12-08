"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { wahlSchliessen } from "../../_actions/wahl";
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
