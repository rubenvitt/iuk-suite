"use client";

import { Button, Drawer, Switch } from "antd";
import { useState } from "react";
import { flyinBreite } from "@/core/theme/flyin";
import { verfallSetzen } from "../../_actions/lagerortVerfall";
import { fachSchluessel } from "../../_lib/domain/laufweg";
import type { BlattPosition, FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import type { Einheitenart } from "../../_lib/konstanten";
import { AufladenDialog } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/AufladenDialog";
import { AussondernDialog } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/AussondernDialog";
import { RuecklaufDialog, type RuecklaufZiel } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/RuecklaufDialog";
import { useVerfallStand } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/useVerfallStand";
import { VerfallZelle, type VerfallAnzeigeZeile } from "../../verwaltung/(arbeit)/fahrzeuge/[id]/VerfallEditor";
import { monatAusPicker } from "../monat";
import modul from "../verwaltung.module.css";
import type { Fachpflege } from "./useFachpflege";
import { Zaehler } from "./Zaehler";
import s from "./fachblatt.module.css";

/** Was eine Einheit über den Bestand weiß; an einer Vorlage fehlt es. */
export type BlattBestand = { eintraege: VerfallAnzeigeZeile[]; ruecklaufZiele: RuecklaufZiel[]; einheitenart: Einheitenart | null; aktiv: boolean };

const VERFALL_FEHLER = "Der Verfall konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

/** Alles zu einem Material in einem Fach: Menge, Verfall, anderes Fach, auffüllen, herunternehmen, streichen. */
export function PositionBlatt({ daten, position: p, bestand, pflege, onSchliessen, onFach }: {
  daten: FachBlattDaten; position: BlattPosition; bestand: BlattBestand | null; pflege: Fachpflege;
  onSchliessen: () => void; onFach: (fach: string) => void;
}) {
  const { verfallVon, schreibe, laeuft } = useVerfallStand();
  const [fehler, setFehler] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"aussondern" | "ruecklauf" | null>(null);
  const eintrag = bestand?.eintraege.find((e) => e.artikelId === p.artikelId) ?? null;
  const ortId = daten.ziel.id;

  async function monatSetzen(wert: Parameters<typeof monatAusPicker>[0]) {
    const monat = monatAusPicker(wert) ?? "";
    try {
      const r = await schreibe(p.artikelId, monat || null, () => verfallSetzen({ lagerortId: ortId, artikelId: p.artikelId, verfall: monat }));
      setFehler(r.ok ? null : r.fehler);
    } catch {
      setFehler(VERFALL_FEHLER);
    }
  }

  return (
    <Drawer
      open onClose={onSchliessen} title={p.name} size={flyinBreite(520)} rootClassName={modul.modul} destroyOnHidden
      autoFocus={false} focusable={{ focusTriggerAfterClose: false }}
    >
      <div className={s.blattInhalt} data-rolle="positions-blatt" style={{ paddingBlockEnd: 96 }}>
        <div className={s.feldpaar}>
          {p.da === null ? null : (
            <div className={s.feld}>
              <span>{p.faecher > 1 ? "Insgesamt da" : "Da"}</span>
              <span className={`${s.gross} ${p.da < p.sollGesamt ? s.rot : ""}`}>{`${p.da} ${p.einheit}`.trim()}</span>
              {p.faecher > 1 ? <small>{`von ${p.sollGesamt}, verteilt auf ${p.faecher} Fächer`}</small> : null}
            </div>
          )}
          <div className={s.feld}>
            <span>{p.faecher > 1 ? "Soll in diesem Fach" : "Soll"}</span>
            <Zaehler wert={p.soll} name={`Soll ${p.name}`} onWert={(soll) => void pflege.tue({ art: "soll", id: p.id, soll }, `${p.name}: Soll ${soll}`)} />
            {p.vorlage ? <small>{`${daten.vorlage?.name}: ${p.vorlage}`}</small> : null}
          </div>
          <div className={s.feld}>
            <span>OK bis</span>
            <Zaehler
              wert={p.sollMax ?? p.soll} min={p.soll} name={`OK bis ${p.name}`}
              onWert={(m) => void pflege.tue({ art: "soll", id: p.id, sollMax: m > p.soll ? m : null }, m > p.soll ? `${p.name}: OK bis ${m}` : `${p.name}: genau ${p.soll}`)}
            />
          </div>
          {eintrag ? (
            <div className={s.feld}>
              <span>Verfall</span>
              <VerfallZelle artikelName={p.name} monat={verfallVon(eintrag)} gesperrt={laeuft} onWahl={monatSetzen} />
              {p.faecher > 1 ? <small>{`gilt für alle ${p.faecher} Fächer`}</small> : null}
            </div>
          ) : null}
        </div>
        {fehler ? <p className={s.rot} role="alert" style={{ margin: 0 }}>{fehler}</p> : null}
        <label className={s.schalterZeile}>
          <span>Bei jedem Check zählen</span>
          <Switch
            checked={p.immerZaehlen} aria-label={`${p.name} bei jedem Check zählen`}
            onChange={(an) => void pflege.tue({ art: "soll", id: p.id, immerZaehlen: an }, an ? `${p.name} wird bei jedem Check gezählt` : `${p.name} wird nicht mehr bei jedem Check gezählt`)}
          />
        </label>
        {daten.faecher.length > 1 ? (
          <div>
            <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 600 }}>Fach</h3>
            <div className={s.wahl}>
              {daten.faecher.map((f, i) => {
                const hier = fachSchluessel(f.name) === fachSchluessel(p.fach);
                return (
                  <button
                    key={f.name} type="button" aria-pressed={hier}
                    onClick={() => {
                      if (hier) return;
                      void pflege.tue({ art: "legen", fach: f.name, dinge: [{ art: "soll", id: p.id }] }, `${p.name} liegt in ${f.name}`).then((w) => { if (w) onFach(f.name); });
                    }}
                  >
                    <span className={s.nr}>{i + 1}</span><span>{f.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className={s.fuss}>
          {bestand?.aktiv ? (
            <AufladenDialog
              fahrzeugId={ortId} einheitenart={bestand.einheitenart} artikel={daten.vorrat.artikel.map((a) => ({ ...a, fach: "" }))}
              beschriftung="Auffüllen" vorgabe={p.artikelId}
            />
          ) : null}
          {eintrag ? (
            <>
              <Button disabled={laeuft || eintrag.chargen.length === 0 || bestand!.ruecklaufZiele.length === 0} onClick={() => setDialog("ruecklauf")}>Zurück ins Lager</Button>
              <Button disabled={laeuft || eintrag.bestand <= 0} onClick={() => setDialog("aussondern")}>Aussondern</Button>
            </>
          ) : null}
          <Button onClick={() => { onSchliessen(); void pflege.tue({ art: "streichen", id: p.id }, `${p.name} gestrichen`); }}>Streichen</Button>
        </div>
      </div>
      {eintrag && dialog === "aussondern" ? (
        <AussondernDialog
          offen onSchliessen={() => setDialog(null)} lagerortId={ortId} artikelId={p.artikelId} artikelName={p.name} einheit={p.einheit}
          bestand={eintrag.bestand} chargen={eintrag.chargen} verfall={verfallVon(eintrag)} einheitenart={bestand!.einheitenart} gesperrt={laeuft}
          schreibe={(aktion) => schreibe(p.artikelId, undefined, aktion)}
        />
      ) : null}
      {eintrag && dialog === "ruecklauf" ? (
        <RuecklaufDialog
          offen onSchliessen={() => setDialog(null)} fahrzeugId={ortId} artikelId={p.artikelId} artikelName={p.name} einheit={p.einheit}
          chargen={eintrag.chargen} ziele={bestand!.ruecklaufZiele} gesperrt={laeuft}
          schreibe={(aktion) => schreibe(p.artikelId, undefined, aktion)}
        />
      ) : null}
    </Drawer>
  );
}
