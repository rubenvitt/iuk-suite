"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { App, Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Ruhezustand } from "@/core/ruhe";
import { Zeilenaktionen } from "@/core/tabelle";
import { bereichLoeschenAction, bereicheSortierenAction } from "../_actions/wiki";
import { bereichPfad } from "../_lib/pfade";
import { BereichDialog } from "./BereichDialog";
import { useWiki } from "./kontext";
import s from "./wiki.module.css";

export interface BereichZeile {
  id: string;
  name: string;
  slug: string;
  lesenAlle: boolean;
  /** Namen der Wiki-Gruppen. */
  lesen: string[];
  schreiben: string[];
  freigabeAktiv: boolean;
  seiten: number;
  imPapierkorb: number;
}

/** Die Bereiche als Liste mit Zustand (Seiten, Zugriff, Freigabelink) und Aktionen je Zeile. */
export function BereicheVerwaltung({ bereiche }: { bereiche: BereichZeile[] }) {
  const { message } = App.useApp();
  const { oeffneFlyin, neuerBereich } = useWiki();
  const [umbenennen, setUmbenennen] = useState<BereichZeile | null>(null);
  const [laeuft, starte] = useTransition();

  function verschiebe(i: number, um: -1 | 1) {
    const ids = bereiche.map((b) => b.id);
    const j = i + um;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    starte(async () => {
      const r = await bereicheSortierenAction(ids);
      if (!r.ok) message.error(r.fehler);
    });
  }

  async function loeschen(b: BereichZeile) {
    const r = await bereichLoeschenAction(b.id);
    if (!r.ok) message.error(r.fehler);
    else message.success("Bereich gelöscht");
  }

  return (
    <>
      <div className={s.kopfzeile}>
        <h1 className={s.titel}>Bereiche</h1>
        <Button type="primary" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={neuerBereich}>Bereich anlegen</Button>
      </div>
      {bereiche.length === 0 ? (
        <Ruhezustand figur="wiki" titel="Noch keine Bereiche" />
      ) : (
        <ul className={s.liste} aria-label="Bereiche">
          {bereiche.map((b, i) => (
            <li key={b.id} className={s.zeile} data-testid="wiki-bereich-zeile">
              <span className={s.zeileName}>
                <Link href={bereichPfad(b.slug)}>{b.name}</Link>
                <span className={s.neben}>
                  {b.seiten === 1 ? "1 Seite" : `${b.seiten} Seiten`}
                  {b.imPapierkorb > 0 ? `, ${b.imPapierkorb} im Papierkorb` : ""}
                </span>
              </span>
              <span className={s.zeileAktionen}>
                <span className={`${s.chip} ${s.chipLang}`}>Lesen: {b.lesenAlle ? "alle" : b.lesen.length ? b.lesen.join(", ") : "nur Admins"}</span>
                <span className={`${s.chip} ${s.chipLang}`}>Schreiben: {b.schreiben.length ? b.schreiben.join(", ") : "nur Admins"}</span>
                {b.freigabeAktiv && <span className={s.chip}><Icons8Ikone name="link" groesse={12} />Freigabelink aktiv</span>}
              </span>
              <Zeilenaktionen
                name={b.name}
                laeuft={laeuft}
                aktionen={[
                  { key: "umbenennen", label: "Umbenennen", ikone: "pencil", onClick: () => setUmbenennen(b) },
                  { key: "link", label: "Freigabelink", ikone: "link", onClick: () => oeffneFlyin(b.id, "link") },
                  { key: "zugriff", label: "Zugriff", ikone: "lock", onClick: () => oeffneFlyin(b.id, "zugriff") },
                  { key: "hoch", label: "Nach oben", ikone: "arrow-up", sichtbar: i > 0, onClick: () => verschiebe(i, -1) },
                  { key: "runter", label: "Nach unten", ikone: "arrow-down", sichtbar: i < bereiche.length - 1, onClick: () => verschiebe(i, 1) },
                  {
                    key: "loeschen",
                    label: "Löschen",
                    ikone: "trash",
                    danger: true,
                    sichtbar: b.seiten === 0 && b.imPapierkorb === 0,
                    bestaetigen: { titel: `„${b.name}“ löschen?`, text: "Der Freigabelink des Bereichs funktioniert danach nicht mehr.", ok: "Löschen" },
                    onClick: () => loeschen(b),
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {umbenennen && <BereichDialog key={umbenennen.id} offen bereich={umbenennen} zu={() => setUmbenennen(null)} />}
    </>
  );
}
