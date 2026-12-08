"use client";

import { Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { ART_INFO, ARTEN_REIHENFOLGE } from "../../_lib/umfrage/baukasten";
import type { FrageArt } from "../../_lib/umfrage/fragen";
import s from "./baukasten.module.css";

/**
 * DIE ARTWAHL: eine Kachel je Art, mit Zeichen und einem Satz, was sie tut. Dieselbe Wahl fügt eine Frage an
 * („Frage hinzufügen“) und wechselt die Art einer Karte („Art wechseln“, dann ist die aktuelle markiert).
 *
 * `focusable={{ focusTriggerAfterClose: false }}`: der Baukasten setzt den Fokus selbst in die neue oder geänderte Karte.
 * Gäbe der Dialog ihn nach der Schließanimation an den auslösenden Knopf zurück, landete das nächste Tippen
 * dort (wie Falle 24 bei der Drawer).
 */
export function ArtWahl({
  offen,
  titel,
  aktuell,
  onWahl,
  onAbbrechen,
}: {
  offen: boolean;
  titel: string;
  aktuell?: FrageArt;
  onWahl: (art: FrageArt) => void;
  onAbbrechen: () => void;
}) {
  return (
    <Modal open={offen} title={titel} footer={null} onCancel={onAbbrechen} width={720} destroyOnHidden focusable={{ focusTriggerAfterClose: false }}>
      <div className={s.kacheln} role="list">
        {ARTEN_REIHENFOLGE.map((art) => {
          const info = ART_INFO[art];
          return (
            <div role="listitem" key={art}>
              <button
                type="button"
                className={s.kachel}
                data-rolle="art-kachel"
                data-art={art}
                aria-current={art === aktuell ? "true" : undefined}
                onClick={() => onWahl(art)}
              >
                <Icons8Ikone name={info.ikone} groesse={24} className={s.kachelZeichen} />
                <span className={s.kachelTitel}>{info.titel}{art === aktuell ? " (aktuell)" : ""}</span>
                <span className={s.kachelSatz}>{info.satz}</span>
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
