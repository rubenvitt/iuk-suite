"use client";

import { useState } from "react";
import { trifft } from "../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Stueckweise, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { Filter, FilterPillen, Zeitraum, zeitraumAktiv } from "../../../_ui/Filter";
import { Pillen, type Pille } from "../../../_ui/Pillen";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useUrlFilter } from "../../../_ui/useUrlFilter";

export type CheckAnzeigeZeile = {
  id: string; href: string; name: string; wann: string; art: string | null; wer: string;
  /** Was noch zu tun ist, das Dringendste zuerst. */
  offen: string[];
  /** Was beim Check schon erledigt wurde. */
  getan: string[];
  laeuft: boolean;
};

/** Einheit, Zeitraum und laufende Checks stehen in der Adresse, die Suche nur hier. */
export function ChecksListe({ fz, von, bis, mitOffenen, einheiten, hinweise, zeilen, mehr }: {
  fz: string; von: string; bis: string; mitOffenen: boolean; einheiten: Pille[]; hinweise: string[];
  zeilen: CheckAnzeigeZeile[]; mehr: boolean;
}) {
  const setzen = useUrlFilter();
  const [suche, setSuche] = useState("");
  const schreibe = (teil: Partial<{ fz: string; von: string; bis: string; offen: string }>) =>
    setzen({ fz, von, bis, offen: mitOffenen ? "1" : "", ...teil });
  const sichtbar = zeilen.filter((z) => trifft(`${z.name} ${z.wer} ${z.art ?? ""} ${z.offen.join(" ")}`, suche));
  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Name, Person oder Befund" breite={400} />
        <Taten>
          <Filter
            aktiv={[
              ...(fz ? [{ text: einheiten.find((e) => e.wert === fz)?.text ?? fz, weg: () => schreibe({ fz: "" }) }] : []),
              ...(mitOffenen ? [{ text: "mit laufenden", weg: () => schreibe({ offen: "" }) }] : []),
              ...zeitraumAktiv(von, bis, schreibe),
            ]}
          >
            <FilterPillen titel="Einheit" alle="Alle" wert={fz} werte={einheiten} onWert={(wert) => schreibe({ fz: wert })} />
            <Pillen
              name="Stand" wert={mitOffenen ? "1" : ""} onWert={(wert) => schreibe({ offen: wert })}
              werte={[{ wert: "", text: "Nur fertige" }, { wert: "1", text: "Auch laufende" }]}
            />
            <Zeitraum von={von} bis={bis} onWert={schreibe} />
          </Filter>
        </Taten>
      </Leiste>
      {hinweise.map((hinweis) => <p key={hinweis} data-rolle="filterhinweis">{hinweis}</p>)}
      {sichtbar.length === 0 ? <Nichts>{suche || fz || von || bis ? "Kein Treffer" : "Noch kein Check"}</Nichts> : (
        <Gruppe>
          <Stueckweise zeilen={sichtbar}>
            {(z) => (
              <Zeile
                key={z.id} id={z.id} name={z.name} href={z.href} neben={[z.wann, z.art, z.wer].filter(Boolean).join(", ")}
                wert={z.laeuft ? "läuft noch" : z.offen[0] ?? "alles gut"} rot={z.offen.length > 0}
                klein={(z.offen.length > 0 ? z.offen.slice(1) : z.getan).join(", ") || undefined}
              />
            )}
          </Stueckweise>
        </Gruppe>
      )}
      {mehr ? <Nichts>{`Die neuesten ${zeilen.length} Checks`}</Nichts> : null}
    </>
  );
}
