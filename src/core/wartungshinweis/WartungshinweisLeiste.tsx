"use client";

import { useSyncExternalStore } from "react";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { wartungshinweisKennung } from "./index";
import stil from "./wartungshinweis.module.css";

/** Je Gerät: die Kennung des zuletzt geschlossenen Textes. */
export const WARTUNGSHINWEIS_SPEICHER = "iuk-wartungshinweis-geschlossen";

// Das Schließen in einem Tab soll auch die anderen offenen Tabs dieses Geräts erreichen (`storage`).
const hoerer = new Set<() => void>();

function abonniere(melde: () => void): () => void {
  hoerer.add(melde);
  window.addEventListener("storage", melde);
  return () => {
    hoerer.delete(melde);
    window.removeEventListener("storage", melde);
  };
}

function geschlossenAufDiesemGeraet(): string | null {
  try {
    return window.localStorage.getItem(WARTUNGSHINWEIS_SPEICHER);
  } catch {
    return null; // Privater Modus ohne Speicher: dann eben jedes Mal zeigen.
  }
}

function merkeGeschlossen(kennung: string): void {
  try {
    window.localStorage.setItem(WARTUNGSHINWEIS_SPEICHER, kennung);
  } catch {
    // siehe oben
  }
  for (const melde of hoerer) melde();
}

/** Im Server-HTML und bis zur Hydration: unbekannt, also nichts zeigen. */
const UNBEKANNT = "\u0000";

/**
 * Die Leiste unten über jeder Seite der Suite. Schwebend statt im Fluss, weil die Hüllen der Module
 * mit `100dvh` rechnen: eine Zeile darüber schöbe überall die Seite unter den Rand.
 *
 * Erst nach dem Einhängen sichtbar: ob dieses Gerät den Text schon geschlossen hat, weiß nur der
 * Browser. Server-HTML mit Leiste ließe sie bei allen, die sie geschlossen haben, kurz aufblitzen.
 */
export function WartungshinweisLeiste({ text }: { text: string | null }) {
  const geschlossen = useSyncExternalStore(abonniere, geschlossenAufDiesemGeraet, () => UNBEKANNT);
  if (!text || geschlossen === UNBEKANNT) return null;
  const kennung = wartungshinweisKennung(text);
  if (geschlossen === kennung) return null;

  return (
    <div className={stil.leiste} role="status" data-testid="wartungshinweis">
      <span className={stil.zeichen}>
        <Icons8Ikone name="warning" groesse={20} />
      </span>
      <p className={stil.text}>{text}</p>
      <button
        type="button"
        className={stil.schliessen}
        onClick={() => merkeGeschlossen(kennung)}
        aria-label="Hinweis schließen"
      >
        <Icons8Ikone name="close" groesse={18} />
      </button>
    </div>
  );
}
