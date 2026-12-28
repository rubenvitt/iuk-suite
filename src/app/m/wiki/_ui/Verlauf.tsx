"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Drawer, Popconfirm } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { flyinBreite } from "@/core/theme/flyin";
import { fassungenAction, revisionWiederherstellenAction } from "../_actions/wiki";
import { wann } from "../_lib/anzeige";
import { zeilenVergleich, type VergleichsZeile } from "../_lib/markdown/vergleich";
import type { RevisionDTO } from "../_lib/typen";
import s from "./wiki.module.css";

type Zeile = VergleichsZeile | { art: "luecke"; zeile: string };

/** Nur die geänderten Zeilen mit je einer Zeile Umfeld; dazwischen eine Lücke. */
export function verdichte(v: readonly VergleichsZeile[], umfeld = 1): Zeile[] {
  const nah = (i: number) => v.slice(Math.max(0, i - umfeld), i + umfeld + 1).some((z) => z.art !== "gleich");
  const raus: Zeile[] = [];
  v.forEach((z, i) => {
    if (z.art !== "gleich" || nah(i)) raus.push(z);
    else if (raus.at(-1)?.art !== "luecke") raus.push({ art: "luecke", zeile: "…" });
  });
  return raus;
}

/**
 * DER VERLAUF EINER SEITE (Entwurf „Verlauf"): Fassungen, neueste zuerst, und der zeilenweise Vergleich der
 * gewählten mit der davor. Eine ältere Fassung lässt sich wiederherstellen — als neue Fassung, der Verlauf bleibt.
 */
export function Verlauf({ seiteId, revisionen, aktuell, darfSchreiben, zu }: {
  seiteId: string;
  revisionen: RevisionDTO[];
  aktuell: number;
  darfSchreiben: boolean;
  zu: () => void;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [offen, setOffen] = useState(true);
  const [wahl, setWahl] = useState(revisionen[0]?.nr ?? aktuell);
  const [vergleich, setVergleich] = useState<{ nr: number; zeilen: Zeile[] | null } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();

  useEffect(() => {
    let aktiv = true;
    void fassungenAction(seiteId, wahl).then((r) => {
      if (!aktiv) return;
      if (!r.ok) {
        setFehler(r.fehler);
        return;
      }
      setFehler(null);
      setVergleich({ nr: wahl, zeilen: r.wert.davor ? verdichte(zeilenVergleich(r.wert.davor.inhalt, r.wert.fassung.inhalt)) : null });
    });
    return () => {
      aktiv = false;
    };
  }, [seiteId, wahl]);

  function wiederherstellen() {
    starte(async () => {
      const r = await revisionWiederherstellenAction(seiteId, wahl, aktuell);
      if (!r.ok) {
        message.error(r.fehler);
        return;
      }
      message.success(`Fassung ${wahl} wiederhergestellt`);
      setOffen(false);
      router.refresh();
    });
  }

  const geladen = vergleich?.nr === wahl ? vergleich : null;

  return (
    <Drawer
      open={offen}
      onClose={() => setOffen(false)}
      afterOpenChange={(o) => { if (!o) zu(); }}
      title="Verlauf"
      size={flyinBreite(760)}
      rootClassName={s.farben}
      autoFocus={false}
      focusable={{ focusTriggerAfterClose: false }}
    >
      <div className={s.verlaufHuelle}>
        <div className={s.verlauf}>
          <ol className={s.fassungen} aria-label="Fassungen">
            {revisionen.map((f) => (
              <li key={f.nr}>
                <button
                  type="button"
                  className={`${s.fassung} ${f.nr === wahl ? s.fassungAn : ""}`}
                  aria-pressed={f.nr === wahl}
                  onClick={() => setWahl(f.nr)}
                >
                  <span className={`${s.num} ${s.fNr}`}>#{f.nr}</span>
                  <span className={s.fNotiz}>{f.nr === aktuell ? "Aktuell" : f.notiz || "Änderung"}</span>
                  <span className={s.fMeta}>{[f.vonName, wann(f.am)].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className={s.diff} aria-live="polite" data-testid="wiki-vergleich">
            {fehler ? (
              <div className={s.diffLeer}>{fehler}</div>
            ) : !geladen ? (
              <div className={s.diffLeer}>Lädt …</div>
            ) : geladen.zeilen === null ? (
              <div className={s.diffLeer}>Erste Fassung</div>
            ) : geladen.zeilen.length === 0 ? (
              <div className={s.diffLeer}>Nur der Titel ist anders</div>
            ) : (
              geladen.zeilen.map((z, i) => (
                <div
                  key={i}
                  className={`${s.diffZeile} ${z.art === "neu" ? s.diffNeu : z.art === "weg" ? s.diffWeg : z.art === "luecke" ? s.diffLuecke : s.diffGleich}`}
                >
                  <span className={s.diffZeichen} aria-hidden>{z.art === "neu" ? "+" : z.art === "weg" ? "−" : ""}</span>
                  <span>
                    {z.art === "neu" && <span className={s.nurVorlesen}>Neu: </span>}
                    {z.art === "weg" && <span className={s.nurVorlesen}>Entfernt: </span>}
                    {z.zeile || " "}
                  </span>
                </div>
              ))
            )}
            {darfSchreiben && wahl !== aktuell && (
              <div className={s.diffAktion}>
                <Popconfirm
                  title="Diese Fassung wiederherstellen?"
                  description="Sie wird die neue aktuelle Fassung."
                  okText="Wiederherstellen"
                  cancelText="Abbrechen"
                  onConfirm={wiederherstellen}
                >
                  <Button icon={<Icons8Ikone name="undo" groesse={16} />} loading={laeuft}>Wiederherstellen</Button>
                </Popconfirm>
              </div>
            )}
          </div>
        </div>
      </div>
    </Drawer>
  );
}
