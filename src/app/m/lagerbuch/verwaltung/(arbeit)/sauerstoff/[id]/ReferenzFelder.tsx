"use client";

import { useState, useTransition } from "react";
import { Input, InputNumber } from "antd";
import dayjs from "dayjs";
import { flascheSpeichern } from "../../../../_actions/sauerstoff";
import {
  wechselGrenzeBar,
  O2_WECHSEL_MAX_PROZENT,
  O2_WECHSEL_MIN_PROZENT,
} from "../../../../_lib/domain/o2";
import { Stammdaten, StammdatenEingabe } from "../../../../_ui/Stammdaten";
import { MonatsFeld } from "../../../../_ui/MonatsFeld";
import { keinMonat, monatAusPicker } from "../../../../_ui/monat";
import type { LagerortOption } from "../../../../_lib/lesepfade/bz";
import { fachWerte, PillenFeld, standortWerte } from "../../../../_ui/Pillen";
import { ohneFelder } from "../../../../_ui/feldFehler";

const SPEICHER_FEHLER = "Die Sauerstoffflasche konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

type ReferenzWerte = {
  id: string;
  name: string;
  lagerortId: string;
  groesseLiter: number | null;
  nennfuelldruckBar: number;
  /**
   * % vom Nennfuelldruck, ab dem der Wechselhinweis erscheint (DRK-308).
   *
   * ⚠️ DIESES FELD MUSS MITREISEN, auch wenn niemand es anfasst. `flascheSpeichern`
   * schreibt die Stammzeile GANZ, und das Zod-Schema belegt einen fehlenden Wert
   * mit der Vorgabe 25 vor. Ohne die Zeile im `speichern`-Aufruf unten setzte
   * also jede Namensaenderung den eingestellten Grenzwert still auf 25 zurueck —
   * eine Datenaenderung, die niemand ausgeloest hat und die kein Tor sieht.
   */
  wechselAbProzent: number;
  /** IDA-441: das Fach auf der Einheit; `null` bei Altdaten oder im Lager. */
  fachLabel: string | null;
  /** IDA-448: Verfall der Flasche am Platz („YYYY-MM“); `null` = noch nicht erfasst. */
  verfall: string | null;
};

/** Die Angaben einer Flasche. ⚠️ Der Aufrufer setzt `key={id}`: kein Entwurf der vorigen Flasche. */
export function ReferenzFelder({ lagerorte, ...start }: ReferenzWerte & { lagerorte: LagerortOption[] }) {
  const [entwurf, setEntwurf] = useState<ReferenzWerte>(start);
  const [fehler, setFehler] = useState<string | null>(null);
  const [feldFehler, setFeldFehler] = useState<Record<string, string>>({});
  /** IDA-448: getippter Text im Monatsfeld, der kein Monat ist (s. `MonatsFeld`). */
  const [verfallUngueltig, setVerfallUngueltig] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState(false);
  const [laeuft, starten] = useTransition();
  const ort = lagerorte.find((o) => o.id === entwurf.lagerortId);
  const faecher = ort?.typ === "fahrzeug" ? ort.faecher ?? [] : null;

  function aendern(aenderung: Partial<ReferenzWerte>): void {
    setGespeichert(false);
    setEntwurf((vorher) => ({ ...vorher, ...aenderung }));
    setFeldFehler((vorher) => ohneFelder(vorher, aenderung));
  }

  function speichern(): void {
    setFehler(null);
    setFeldFehler({});
    if (verfallUngueltig) {
      const satz = keinMonat(verfallUngueltig);
      setFehler(satz);
      setFeldFehler({ verfall: satz });
      return;
    }
    starten(async () => {
      try {
        const ergebnis = await flascheSpeichern({
          id: entwurf.id,
          name: entwurf.name.trim(),
          lagerortId: entwurf.lagerortId,
          groesseLiter: entwurf.groesseLiter ?? undefined,
          nennfuelldruckBar: entwurf.nennfuelldruckBar,
          // Siehe den Hinweis am Typ: fehlt diese Zeile, faellt der Grenzwert bei
          // JEDEM Speichern still auf die Vorgabe zurueck.
          wechselAbProzent: entwurf.wechselAbProzent,
          // IDA-441: auf einer Einheit Pflicht, also immer gesendet; sonst setzt der Server `null`.
          fachLabel: faecher !== null ? (entwurf.fachLabel ?? "").trim() : undefined,
          // IDA-448: immer gesendet; `null` löscht ein falsch erfasstes Datum.
          verfall: entwurf.verfall,
        });
        if (!ergebnis.ok) {
          // Der Satz aus der Action, nicht die Modulkonstante: nur er
          // unterscheidet „Lagerort nicht gefunden." von einem Schreibfehler
          // und sagt der Person, ob neu laden oder erneut versuchen hilft.
          setFehler(ergebnis.fehler);
          setFeldFehler(ergebnis.feldFehler ?? {});
          return;
        }
        setGespeichert(true);
      } catch {
        setFehler(SPEICHER_FEHLER);
      }
    });
  }

  /* ⚠️ DIE BAR-ZAHL FOLGT BEIDEN FELDERN, nicht nur dem Prozentfeld: wer den
     Nennfuelldruck aendert, aendert mit, was derselbe Prozentwert in bar
     bedeutet. Und bar ist die Einheit, in der jemand spaeter am Manometer
     abliest — der Prozentwert allein ist dort nicht pruefbar. */
  
  const grenzeBar = entwurf.nennfuelldruckBar > 0
    ? wechselGrenzeBar(entwurf.nennfuelldruckBar, entwurf.wechselAbProzent)
    : null;

  return (
    <Stammdaten laeuft={laeuft} gespeichert={gespeichert} onSpeichern={speichern} fehler={fehler}>
          <StammdatenEingabe label="Standort" fehler={feldFehler.lagerortId} breit>
            <PillenFeld
              name="Standort" werte={standortWerte(lagerorte)} value={entwurf.lagerortId}
              onChange={(id) => { if (id && id !== entwurf.lagerortId) aendern({ lagerortId: id, fachLabel: id === start.lagerortId ? start.fachLabel : null }); }}
            />
          </StammdatenEingabe>
          {faecher === null ? null : (
            <StammdatenEingabe label="Fach" fehler={feldFehler.fachLabel} breit={faecher.length > 0}>
              {faecher.length > 0
                ? <PillenFeld name="Fach" werte={fachWerte(faecher, entwurf.fachLabel)} value={entwurf.fachLabel} onChange={(fachLabel) => aendern({ fachLabel })} />
                : <Input aria-label="Fach" autoComplete="off" value={entwurf.fachLabel ?? ""} onChange={(e) => aendern({ fachLabel: e.target.value })} />}
            </StammdatenEingabe>
          )}
          <StammdatenEingabe label="Verfall" fehler={feldFehler.verfall}>
            <MonatsFeld
              aria-label="Verfall vom Etikett"
              value={entwurf.verfall ? dayjs(`${entwurf.verfall}-01`) : null}
              onChange={(wert) => aendern({ verfall: monatAusPicker(wert) ?? null })}
              onUngueltig={(text) => {
                setVerfallUngueltig(text);
                setFeldFehler((vorher) => ohneFelder(vorher, { verfall: null }));
              }}
            />
          </StammdatenEingabe>
          <StammdatenEingabe label="Name" fehler={feldFehler.name}>
            <Input
              aria-label="Name"
              autoComplete="off"
              value={entwurf.name}
              onChange={(ereignis) => aendern({ name: ereignis.target.value })}
            />
          </StammdatenEingabe>
          <StammdatenEingabe label="Größe (l)" fehler={feldFehler.groesseLiter}>
            <InputNumber<number>
              min={1}
              precision={0}
              value={entwurf.groesseLiter}
              aria-label="Größe in Litern"
              onChange={(wert) => aendern({ groesseLiter: wert })}
              style={{ width: "100%" }}
            />
          </StammdatenEingabe>
          <StammdatenEingabe label="Nennfülldruck (bar)" fehler={feldFehler.nennfuelldruckBar}>
            <InputNumber<number>
              min={1}
              precision={0}
              value={entwurf.nennfuelldruckBar}
              aria-label="Nennfülldruck"
              onChange={(wert) => {
                if (wert !== null) aendern({ nennfuelldruckBar: wert });
              }}
              style={{ width: "100%" }}
            />
          </StammdatenEingabe>
          <StammdatenEingabe label={grenzeBar === null ? "Wechseln ab" : `Wechseln ab ${grenzeBar} bar`} fehler={feldFehler.wechselAbProzent}>
            <InputNumber<number>
              min={O2_WECHSEL_MIN_PROZENT}
              max={O2_WECHSEL_MAX_PROZENT}
              precision={0}
              value={entwurf.wechselAbProzent}
              aria-label="Wechselhinweis ab Prozent vom Nennfülldruck"
              // ⚠️ `suffix`, NICHT `addonAfter`: das ist in antd 6 abgekündigt
              // (Doku: „please use Space.Compact instead"). Es geht durch den
              // Typecheck und meldet sich nur in der Konsole — dieselbe Klasse wie
              // `width` auf `Drawer` (Falle 13).
              suffix="%"
              onChange={(wert) => {
                if (wert !== null) aendern({ wechselAbProzent: wert });
              }}
              style={{ width: "100%" }}
            />
          </StammdatenEingabe>
    </Stammdaten>
  );
}
