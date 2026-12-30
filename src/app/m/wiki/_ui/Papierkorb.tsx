"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App } from "antd";
import { Zeilenaktionen } from "@/core/tabelle";
import { seiteEndgueltigLoeschenAction, seiteWiederherstellenAction } from "../_actions/wiki";
import s from "./wiki.module.css";

/** Die gelöschten Seiten je Bereich; „Wiederherstellen“ holt die Seite mit allem zurück, was mit ihr gelöscht wurde. */
export function Papierkorb({ bereiche, admin }: { admin: boolean; bereiche: { id: string; name: string; seiten: { id: string; titel: string; geloescht: string }[] }[] }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [laeuft, setLaeuft] = useState<string | null>(null);

  async function zurueck(id: string) {
    setLaeuft(id);
    const r = await seiteWiederherstellenAction(id);
    setLaeuft(null);
    if (!r.ok) {
      message.error(r.fehler);
      return;
    }
    message.success("Wiederhergestellt");
    router.push(r.wert.pfad);
  }

  async function weg(id: string) {
    setLaeuft(id);
    const r = await seiteEndgueltigLoeschenAction(id);
    setLaeuft(null);
    if (!r.ok) message.error(r.fehler);
    else message.success(r.wert === 1 ? "Endgültig gelöscht" : `${r.wert} Seiten endgültig gelöscht`);
  }

  return (
    <>
      {bereiche.map((b) => (
        <section key={b.id} className={s.abschnitt} aria-label={b.name}>
          <h2 className={s.abschnittTitel}>{b.name}</h2>
          <ul className={s.liste}>
            {b.seiten.map((p) => (
              <li key={p.id} className={s.zeile} data-testid="wiki-papierkorb-zeile">
                <span className={s.zeileName}>
                  <span>{p.titel}</span>
                  <span className={s.neben}>gelöscht {p.geloescht}</span>
                </span>
                <Zeilenaktionen
                  name={p.titel}
                  aktionen={[{
                    key: "weg",
                    label: "Endgültig löschen",
                    ikone: "trash",
                    danger: true,
                    sichtbar: admin,
                    bestaetigen: { titel: `„${p.titel}“ endgültig löschen?`, text: "Mitgelöschte Unterseiten, alle Fassungen und Dateien sind danach weg.", ok: "Endgültig löschen" },
                    onClick: () => weg(p.id),
                  }]}
                  haupt={{ key: "zurueck", label: "Wiederherstellen", ikone: "undo", onClick: () => zurueck(p.id) }}
                  laeuft={laeuft === p.id}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
