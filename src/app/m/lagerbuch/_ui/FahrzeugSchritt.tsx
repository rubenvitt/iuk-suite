"use client";

import { Fragment, type ReactNode } from "react";
import { HelferChip } from "./HelferChip";
import { Ikone } from "./ikonen";
import { ZUSTAENDE, type Zustand } from "../_lib/konstanten";
import { geraetAuffaellig, geraetBeantwortet, type CheckGeraetAntwort } from "../_lib/checkNutzlast";
import {
  ERSTE_HILFE_OHNE_KASTEN, KM_MAX, STUFEN_WAHL, kmFragtNach, kmText, punkteFuer, punktInfo, stufeGelb, stufeText,
  wirksameAntwort, type Antwort, type FahrzeugArt, type FahrzeugStand, type Punkt, type PunktAntwort, type Stufe,
} from "../_lib/domain/fahrzeugpruefung";
import { kastenAblauf, monatText, monatVon } from "../_lib/domain/kastenAblauf";
import s from "./helfer.module.css";

/**
 * IDA-449 — DER SCHRITT „FAHRZEUG" (WOLKE): der Rundgang ums Fahrzeug als letzter Schritt des Checks,
 * im Kurz- wie im Vollcheck. Je Punkt „in Ordnung", „nachgefüllt" (wo es das gibt) oder „Mangel"; der
 * Kraftstoff in Stufen der Tankanzeige; beim Fahrzeug der Kilometerstand.
 *
 * Eine eigene Datei und nicht ein weiterer Zweig in `CheckFlow`: der Zustand liegt dort (im Entwurf,
 * IDA-358), hier steht nur, wie der Schritt aussieht. Kopf, Schrittleiste und Fehlerbereich reicht
 * `CheckFlow` herein, damit sie auf jedem Schritt dieselben sind.
 *
 * ⚠️ KEINE VORBELEGUNG (wie IDA-377 bei Geräten und Druck): jeder Punkt startet leer, und ohne Antwort
 * geht der Check nicht zu Ende. Ein „Alles in Ordnung"-Knopf bezeugte einen Rundgang, den niemand
 * gemacht hat (IDA-411).
 *
 * Ein Erste-Hilfe-Kasten, der an der Einheit als Gerät angelegt ist, steht hier mit seinen
 * Geräteknöpfen unter dem Punkt „Erste Hilfe" (Entscheidung 07.12.2026); seine Antwort gehört weiter
 * zu den Geräten. Die Knöpfe sind dieselben wie im Schritt „Geräte".
 */
export type EhGeraet = {
  id: string; name: string; selbsttest?: boolean;
  /** IDA-461: nur ein Objekt führt ein Ablaufdatum („YYYY-MM-DD"); ein Medizingerät hat seine MTK. */
  typ?: "medizin" | "objekt"; ablaufdatum?: string | null;
};

const zustandTon = (z: Zustand) => (z === "In Ordnung" ? "ok" : z === "Gebrauchsspuren" ? "gelb" : "rot");
const stufeTon = (st: Stufe) => (st === "viertel" ? "rot" : stufeGelb(st) ? "gelb" : "ok");

export function FahrzeugSchritt({
  art, kmAkte, stand, setStand, ehGeraete, geraetAntwort, setGeraet,
  vorspann, fehlerBereich, offen, istLetzter, danach, laeuft, weiter, abschliessen,
}: {
  art: FahrzeugArt;
  /** Der Kilometerstand der Fahrzeugakte; `null` = keiner bekannt. */
  kmAkte: number | null;
  stand: FahrzeugStand;
  setStand: (f: (alt: FahrzeugStand) => FahrzeugStand) => void;
  ehGeraete: EhGeraet[];
  geraetAntwort: (id: string) => CheckGeraetAntwort;
  setGeraet: (id: string, patch: Partial<CheckGeraetAntwort>) => void;
  /** Kopf, Schrittleiste, Herkunftszeile und „Zurück" — von `CheckFlow`, wie auf jedem Schritt. */
  vorspann: ReactNode;
  fehlerBereich: ReactNode;
  /** Was im Schritt noch offen ist (Punkte, Kilometerstand, Erste-Hilfe-Gerät). */
  offen: number;
  istLetzter: boolean;
  /** Der Name des nächsten Schritts, wenn es einen gibt. */
  danach: string | null;
  laeuft: boolean;
  weiter: () => void;
  abschliessen: () => void;
}) {
  const punkte = punkteFuer(art);
  const setPunkt = (p: Punkt, patch: Partial<PunktAntwort>) =>
    setStand((alt) => ({ ...alt, punkte: { ...alt.punkte, [p]: { ...(alt.punkte[p] ?? {}), ...patch } } }));
  const kmNachfrage = kmFragtNach(stand, kmAkte);

  const antwortKnopf = (p: Punkt, a: Antwort, text: string, ton: "ok" | "rot") => {
    const gewaehlt = stand.punkte[p]?.antwort === a;
    return (
      <button
        key={a}
        type="button"
        aria-pressed={gewaehlt}
        data-rolle="fahrzeug-antwort"
        data-antwort={a}
        className={s.chipKnopf}
        onClick={() => setPunkt(p, { antwort: a })}
      >
        <HelferChip ton={gewaehlt ? ton : "grau"}>
          {gewaehlt && <Ikone name="haken" groesse={13} />}
          {text}
        </HelferChip>
      </button>
    );
  };

  const ehZeile = (g: EhGeraet) => {
    const e = geraetAntwort(g.id);
    /*
     * IDA-461 — DER KASTEN LÄUFT AB. Das Datum steht auf dem Kasten als Monat; die Zeile zeigt, was
     * gespeichert ist, und nimmt eine Korrektur an (Kasten getauscht, Datum nie gepflegt). Ein
     * Angebot, kein Riegel: ohne lesbares Etikett geht der Check trotzdem zu Ende. Abgelaufen ist
     * rot und wird beim Abschluss ein Mangel (`bucheGeraeteAntworten`).
     */
    const ablauf = g.typ === "objekt" && e.vorhanden !== false
      ? kastenAblauf(g.ablaufdatum ?? null, e.ablauf, new Date()) : null;
    const abgelaufen = ablauf?.stand.ueberfaellig === true;
    const kreis = geraetAuffaellig(e) || (abgelaufen && geraetBeantwortet(e, g.selbsttest === true))
      ? s.pruefKreisFehl : geraetBeantwortet(e, g.selbsttest === true) ? s.pruefKreisOk : "";
    return (
      <div className={s.zeile} key={g.id} style={{ alignItems: "flex-start" }} data-rolle="geraet">
        <div className={`${s.pruefKreis} ${kreis}`} />
        <div className={s.zeileHaupt}>
          <div className={s.zeileName}>{g.name}</div>
          <div className={s.wahlReihe}>
            <button
              type="button"
              aria-pressed={e.vorhanden === false}
              data-rolle="geraet-fehlt"
              className={s.chipKnopf}
              // IDA-459: ein zweiter Tipp nimmt „fehlt" zurück; die Zustände bleiben daneben stehen.
              onClick={() => setGeraet(g.id, {
                vorhanden: e.vorhanden === false ? undefined : false, zustand: undefined, selbsttest: undefined,
              })}
            >
              <HelferChip ton={e.vorhanden === false ? "rot" : "grau"}>
                {e.vorhanden === false && <Ikone name="haken" groesse={13} />}fehlt
              </HelferChip>
            </button>
            {ZUSTAENDE.map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={e.zustand === z}
                data-rolle="geraet-zustand"
                className={s.chipKnopf}
                onClick={() => setGeraet(g.id, { vorhanden: true, zustand: z })}
              >
                <HelferChip ton={e.zustand === z ? zustandTon(z) : "grau"}>
                  {e.zustand === z && <Ikone name="haken" groesse={13} />}
                  {z}
                </HelferChip>
              </button>
            ))}
          </div>
          {g.selbsttest === true && e.vorhanden !== false && (
            <div className={s.wahlReihe} data-rolle="geraet-selbsttest">
              <span className={s.wahlLabel}>Selbsttest</span>
              {([true, false] as const).map((ok) => (
                <button
                  key={String(ok)}
                  type="button"
                  aria-pressed={e.selbsttest === ok}
                  aria-label={`${g.name}: Selbsttest ${ok ? "bestanden" : "nicht bestanden"}`}
                  className={s.chipKnopf}
                  onClick={() => setGeraet(g.id, { vorhanden: true, selbsttest: ok })}
                >
                  <HelferChip ton={e.selbsttest === ok ? (ok ? "ok" : "rot") : "grau"}>
                    {e.selbsttest === ok && <Ikone name="haken" groesse={13} />}
                    {ok ? "bestanden" : "nicht bestanden"}
                  </HelferChip>
                </button>
              ))}
            </div>
          )}
          {ablauf && (
            <div className={s.verfallZeile} data-rolle="geraet-ablauf">
              <span className={s.wahlLabel}>Läuft ab – steht auf dem Kasten</span>
              <input
                type="month"
                inputMode="numeric"
                pattern="\d{4}-\d{2}"
                aria-label={`Ablaufdatum ${g.name}`}
                value={e.ablauf ?? monatVon(g.ablaufdatum)}
                onChange={(ev) => setGeraet(g.id, { ablauf: ev.target.value })}
              />
              {/* Fehltipp verzeihbar (IDA-459): zurück auf das, was gespeichert ist. */}
              {e.ablauf !== undefined && e.ablauf !== monatVon(g.ablaufdatum) && (
                <button
                  type="button"
                  className={s.verfallLeeren}
                  aria-label={`${g.name}: Eingabe zum Ablaufdatum verwerfen`}
                  data-rolle="geraet-ablauf-verwerfen"
                  onClick={() => setGeraet(g.id, { ablauf: undefined })}
                >
                  <Ikone name="kreuz" groesse={20} />
                </button>
              )}
              <span className={s.kastenStand} data-rolle="geraet-ablauf-stand">
                {ablauf.stand.keinDatum ? (
                  <HelferChip ton="grau">kein Datum erfasst</HelferChip>
                ) : abgelaufen ? (
                  <HelferChip ton="rot">abgelaufen, galt bis {monatText(ablauf.monat)}</HelferChip>
                ) : (
                  <HelferChip ton={ablauf.stand.ampel === "gelb" ? "gelb" : "ok"}>
                    {ablauf.stand.ampel === "gelb" ? "läuft bald ab" : "gültig"} bis {monatText(ablauf.monat)}
                  </HelferChip>
                )}
              </span>
            </div>
          )}
          <input
            className={s.feld}
            placeholder="Bemerkung (optional)"
            aria-label={`Bemerkung ${g.name}`}
            value={e.bemerkung ?? ""}
            onChange={(ev) => setGeraet(g.id, { bemerkung: ev.target.value })}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      {vorspann}
      <div className={`${s.karte} ${s.kartePad}`}>
        <div className={s.zeileName}>Einmal ums Fahrzeug: Ist alles in Ordnung?</div>
      </div>
      <div className={s.karte} data-rolle="fahrzeug-liste">
        {punkte.map((p) => {
          const info = punktInfo(p, art);
          const a = stand.punkte[p];
          const wirksam = wirksameAntwort(p, a);
          const kreis = wirksam === "mangel" ? s.pruefKreisFehl : wirksam ? s.pruefKreisOk : "";
          const was = p === "erstehilfe" && ehGeraete.length > 0 ? ERSTE_HILFE_OHNE_KASTEN : info.was;
          return (
            <Fragment key={p}>
              <div className={s.zeile} style={{ alignItems: "flex-start" }} data-rolle="fahrzeug-punkt" data-punkt={p}>
                <div className={`${s.pruefKreis} ${kreis}`} />
                <div className={s.zeileHaupt}>
                  <div className={s.zeileName}>{info.titel}</div>
                  <div className={s.zeileMeta}>
                    <span>{was}</span>
                    {p === "kraftstoff" && stufeGelb(a?.stufe) && <HelferChip ton="gelb">bald tanken</HelferChip>}
                  </div>
                  <div className={s.wahlReihe}>
                    {p === "kraftstoff"
                      ? STUFEN_WAHL.map((st) => {
                          const gewaehlt = a?.stufe === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              aria-pressed={gewaehlt}
                              aria-label={`Tank: ${stufeText(st)}`}
                              data-rolle="fahrzeug-stufe"
                              data-stufe={st}
                              className={s.chipKnopf}
                              onClick={() => setPunkt(p, { stufe: st })}
                            >
                              <HelferChip ton={gewaehlt ? stufeTon(st) : "grau"}>
                                {gewaehlt && <Ikone name="haken" groesse={13} />}
                                {stufeText(st)}
                              </HelferChip>
                            </button>
                          );
                        })
                      : [
                          antwortKnopf(p, "ok", "in Ordnung", "ok"),
                          ...(info.nachgefuellt ? [antwortKnopf(p, "nachgefuellt", info.nachgefuellt, "ok")] : []),
                          antwortKnopf(p, "mangel", "Mangel", "rot"),
                        ]}
                  </div>
                  {wirksam === "mangel" && (
                    <input
                      className={s.feld}
                      placeholder="Was ist los? (optional)"
                      aria-label={`Bemerkung ${info.titel}`}
                      value={a?.bemerkung ?? ""}
                      onChange={(ev) => setPunkt(p, { bemerkung: ev.target.value })}
                      data-rolle="fahrzeug-bemerkung"
                    />
                  )}
                </div>
              </div>
              {p === "erstehilfe" && ehGeraete.map(ehZeile)}
            </Fragment>
          );
        })}
      </div>

      {art === "fahrzeug" && (
        <div className={`${s.karte} ${s.kartePad}`} data-rolle="fahrzeug-km-karte">
          <label className={s.zeileName} htmlFor="fahrzeug-km">Kilometerstand</label>
          <div className={s.zeileMeta}>
            <span>{kmAkte === null ? "Zahl vom Tacho, ohne Kommastelle" : `Zuletzt erfasst: ${kmText(kmAkte)}`}</span>
          </div>
          <input
            id="fahrzeug-km"
            className={s.feld}
            style={{ marginTop: 10 }}
            inputMode="numeric"
            autoComplete="off"
            placeholder="z. B. 84210"
            value={stand.km === undefined ? "" : String(stand.km)}
            onChange={(ev) => {
              const ziffern = ev.target.value.replace(/\D/g, "");
              const km = ziffern === "" ? undefined : Math.min(Number(ziffern), KM_MAX);
              setStand((alt) => ({ ...alt, km }));
            }}
            data-rolle="fahrzeug-km"
          />
          {kmNachfrage && (
            <div className={s.wahlReihe} data-rolle="fahrzeug-km-nachfrage">
              <span className={`${s.chip} ${s.gelb} ${s.warnhinweis}`}>
                {kmText(stand.km!)} ist weniger als zuletzt erfasst ({kmText(kmAkte!)}). Lies den Tacho
                noch einmal ab.
              </span>
              <button
                type="button"
                className={`${s.knopf} ${s.knopfGeist}`}
                onClick={() => setStand((alt) => ({ ...alt, kmBestaetigt: alt.km }))}
                data-rolle="fahrzeug-km-stimmt"
              >
                Stimmt so
              </button>
            </div>
          )}
        </div>
      )}

      {fehlerBereich}

      <div className={s.abschluss} data-rolle="abschlussleiste">
        <div className={s.abschlussInfo}>
          <b>{offen > 0 ? `Noch ${offen} offen` : "Fahrzeug geprüft"}</b>
          <div>{istLetzter ? "Abschließen beendet den Check" : `Danach: ${danach}`}</div>
        </div>
        {istLetzter ? (
          <button
            className={s.abschlussGo}
            type="button"
            disabled={laeuft || offen > 0}
            onClick={abschliessen}
            data-rolle="abschliessen"
          >
            Abschließen
          </button>
        ) : (
          <button className={s.abschlussGo} type="button" disabled={offen > 0} onClick={weiter} data-rolle="weiter">
            Weiter
          </button>
        )}
      </div>
    </>
  );
}
