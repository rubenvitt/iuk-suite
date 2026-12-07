"use client";

import { erinnerungsSatz, vergiss } from "../_lib/ueberbestand";
import { useUeberbestand } from "./useUeberbestand";
import { Ikone } from "./ikonen";
import s from "./helfer.module.css";

/**
 * DIE ERINNERUNG AN ÜBERBESTAND — IDA-444, auf den Startseiten des Helfer-Zweigs.
 *
 * „Auf RTW 1 liegen seit gestern 3 × Kühlkompresse zu viel." Die Zeilen kommen nur von diesem
 * Gerät (`_lib/ueberbestand.ts`) und verfallen nach 48 Stunden; „Erledigt" nimmt eine sofort weg.
 * Ohne Eintrag steht hier nichts, auch kein leerer Kasten.
 *
 * Eine Client-Insel: die Merkliste liegt im Browser. Auf dem Server und im ersten Bild ist sie
 * leer, die Zeilen erscheinen nach der Hydration.
 */
export function UeberbestandErinnerung() {
  const { eintraege, jetzt } = useUeberbestand();
  if (jetzt === null || eintraege.length === 0) return null;
  const folge = [...eintraege].sort((a, b) =>
    a.fahrzeugName.localeCompare(b.fahrzeugName, "de", { numeric: true }) || a.seit - b.seit);
  return (
    <section
      className={`${s.karte} ${s.ueberbestand}`}
      data-rolle="ueberbestand-erinnerung"
      aria-labelledby="ueberbestand-kopf"
    >
      <div className={s.scanHinweisKopf} id="ueberbestand-kopf">
        <span className={s.scanHinweisZeichen}><Ikone name="warnung" /></span>
        Zu viel an Bord
      </div>
      {folge.map((e) => (
        <div className={s.ueberbestandZeile} key={`${e.fahrzeugId}:${e.sollPositionId}`} data-rolle="ueberbestand-zeile">
          <div className={s.zeileHaupt}>
            <div className={s.ueberbestandSatz}>{erinnerungsSatz(e, jetzt)}</div>
            <div className={s.zeileMeta}>
              <span className={s.fach}>{e.fachLabel}</span>
            </div>
          </div>
          <button
            type="button"
            className={`${s.knopf} ${s.knopfGeist}`}
            aria-label={`Erledigt: ${e.artikelName}, ${e.fahrzeugName}, ${e.fachLabel}`}
            onClick={() => vergiss(e, Date.now())}
            data-rolle="ueberbestand-erledigt"
          >
            Erledigt
          </button>
        </div>
      ))}
    </section>
  );
}
