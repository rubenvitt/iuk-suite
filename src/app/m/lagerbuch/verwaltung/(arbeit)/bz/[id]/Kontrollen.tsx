"use client";

import { useState } from "react";
import { Button, Popconfirm } from "antd";
import { kontrolleStornieren } from "../../../../_actions/bz";
import { Blatt } from "../../../../_ui/fachblatt/Blatt";
import s from "../../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Nichts, Stueckweise, Zeile } from "../../../../_ui/fachblatt/Liste";
import { Pillen } from "../../../../_ui/Pillen";
import { useTat } from "../../../../_ui/useTat";

export type LevelAnzeige = { wert: number; imBereich: boolean | null; damals: string };
export type KontrolleAnzeige = {
  id: string; wann: string; bestanden: boolean; wer: string;
  level1: LevelAnzeige | null; level2: LevelAnzeige | null;
  verbrauch: string; akku: boolean; kommentar: string | null;
  /** „01.02.2027 · 10:00, Name“ oder `null`. */
  storniert: string | null;
};
type Ansicht = "alle" | "bestanden" | "nicht" | "storniert";
const passt = (k: KontrolleAnzeige, a: Ansicht) =>
  a === "alle" || (a === "storniert" ? k.storniert !== null : k.storniert === null && k.bestanden === (a === "bestanden"));
const ergebnis = (k: KontrolleAnzeige) => (k.storniert ? "storniert" : k.bestanden ? "bestanden" : "nicht bestanden");

/** Die Kontrollen eines BZ-Geräts, neueste zuerst; ein Tipp öffnet alle Werte und das Stornieren. */
export function Kontrollen({ zeilen, mehr }: { zeilen: readonly KontrolleAnzeige[]; mehr: boolean }) {
  const [ansicht, setAnsicht] = useState<Ansicht>("alle");
  const [offen, setOffen] = useState<string | null>(null);
  const tat = useTat();
  const sichtbar = zeilen.filter((z) => passt(z, ansicht));
  const k = zeilen.find((z) => z.id === offen);
  const gemischt = zeilen.some((z) => z.storniert !== null || !z.bestanden);

  return (
    <>
      <Gruppe
        titel="Kontrollen"
        tat={gemischt ? (
          <Pillen<Ansicht>
            name="Ergebnis" wert={ansicht} onWert={setAnsicht}
            werte={[
              { wert: "alle", text: "Alle" }, { wert: "bestanden", text: "Bestanden" },
              { wert: "nicht", text: "Nicht bestanden" }, { wert: "storniert", text: "Storniert" },
            ]}
          />
        ) : null}
      >
        {sichtbar.length === 0 ? <Nichts>{zeilen.length === 0 ? "Noch keine Kontrolle" : "Nichts"}</Nichts> : (
          <Stueckweise zeilen={sichtbar}>
            {(z) => (
              <Zeile
                key={z.id} id={z.id} name={z.wann} onOeffnen={() => setOffen(z.id)} offen={z.kommentar}
                neben={[z.level1 && `Level 1: ${z.level1.wert}`, z.level2 && `Level 2: ${z.level2.wert}`, z.akku && "Akku gewechselt", z.wer].filter(Boolean).join(", ")}
                wert={ergebnis(z)} rot={!z.bestanden && !z.storniert}
              />
            )}
          </Stueckweise>
        )}
        {mehr && sichtbar.length > 0 ? <Nichts>{`Die neuesten ${zeilen.length} Kontrollen`}</Nichts> : null}
      </Gruppe>
      {k ? (
        <Blatt titel={k.wann} onZu={() => setOffen(null)}>
          <div className={s.liste}>
            <Zeile name="Ergebnis" wert={ergebnis(k)} rot={!k.bestanden && !k.storniert} />
            {([["Level 1", k.level1], ["Level 2", k.level2]] as const).map(([name, l]) => (l ? (
              <Zeile key={name} name={name} neben={`damals ${l.damals}`} wert={l.wert} rot={l.imBereich === false} />
            ) : null))}
            <Zeile name="Verbraucht" wert={k.verbrauch} />
            <Zeile name="Akku" wert={k.akku ? "gewechselt" : "nicht gewechselt"} />
            <Zeile name="Geprüft von" wert={k.wer} />
            {k.kommentar ? <Zeile name="Bemerkung" neben={k.kommentar} /> : null}
            {k.storniert ? <Zeile name="Storniert" wert={k.storniert} /> : null}
          </div>
          {k.storniert ? null : (
            <div className={s.fuss}>
              {/* Ein Storno lässt sich nicht zurücknehmen, deshalb hier eine Nachfrage. */}
              <Popconfirm
                title="Kontrolle stornieren?" description="Sie zählt danach nicht mehr für die Fälligkeit." okText="Stornieren" cancelText="Abbrechen"
                onConfirm={() => { tat.tue(() => kontrolleStornieren({ kontrolleId: k.id }), "Kontrolle storniert"); setOffen(null); }}
              >
                <Button danger loading={tat.laeuft}>Stornieren</Button>
              </Popconfirm>
            </div>
          )}
        </Blatt>
      ) : null}
      {tat.leiste}
    </>
  );
}
