"use client";

import { useState } from "react";
import { Button, Card, DatePicker, Drawer, Form, Input, Modal, Switch } from "antd";
import dayjs from "dayjs";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { flyinBreite } from "@/core/theme/flyin";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { randomId } from "@/core/zufallsId";
import { fuhrparkTerminAction, fuhrparkZusatzAction } from "../../_actions/technik";
import { datum } from "../../_lib/akte/regeln";
import {
  ZUSATZ_KATEGORIEN_MAX, ZUSATZ_PUNKTE_MAX, ZUSATZ_TITEL_MAX, type FuhrparkStand, type ZusatzKategorie, type ZusatzPunkt,
} from "../../_lib/technik/fuhrparkRegeln";
import { StufenChip } from "../akte/teile";
import { feldHilfe, useAktion } from "../akte/useAktion";
import s from "./technik.module.css";

/** Falle 24: die Schublade gibt den Fokus beim Schließen nicht an das Element vom Öffnen zurück. */
const OHNE_FOKUSRUECKGABE = { focusTriggerAfterClose: false } as const;

/**
 * Der Fuhrparkcheck in der Akte (IDA-490, Etappe 4): letzter Abschluss, nächster Termin, Start und die eigenen
 * Prüfpunkte. Ändern und starten nur mit Verwaltungsrecht; der Server prüft es in jeder Action und Route erneut.
 */
export function FuhrparkKarte({ stammId, stand, zusatz, darfVerwalten }: {
  stammId: string; stand: FuhrparkStand; zusatz: ZusatzKategorie[]; darfVerwalten: boolean;
}) {
  const [offen, setOffen] = useState<"termin" | "punkte" | null>(null);
  const zu = () => setOffen(null);
  return (
    <Card
      title="Fuhrparkcheck" data-karte="fuhrpark"
      extra={stand.stufe === "ueberfaellig" || stand.stufe === "bald" ? <StufenChip stufe={stand.stufe}>{stand.stufe === "bald" ? "bald fällig" : "überfällig"}</StufenChip> : undefined}
    >
      <dl className={s.datenliste}>
        <dt>Letzter Abschluss</dt><dd>{stand.letzter ? datum(stand.letzter) : "—"}</dd>
        <dt>Nächster Termin</dt><dd data-rolle="fuhrpark-termin">{stand.naechster ? datum(stand.naechster) : "—"}</dd>
      </dl>
      {darfVerwalten && (
        <div className={s.knoepfe}>
          <Button href={`/technik?${new URLSearchParams({ fahrzeug: stammId, art: "fuhrpark" })}`} data-rolle="fuhrpark-starten">Fuhrparkcheck starten</Button>
          {stand.letzter ? null : <Button onClick={() => setOffen("termin")}>{stand.naechster ? "Termin ändern" : "Ersten Termin festlegen"}</Button>}
          <Button onClick={() => setOffen("punkte")}>Eigene Prüfpunkte</Button>
        </div>
      )}
      {offen === "termin" && <TerminDialog stammId={stammId} termin={stand.naechster} schliessen={zu} />}
      {offen === "punkte" && <PunkteFlyin stammId={stammId} zusatz={zusatz} schliessen={zu} />}
    </Card>
  );
}

function TerminDialog({ stammId, termin, schliessen }: { stammId: string; termin: string | null; schliessen: () => void }) {
  const [w, setW] = useState(termin);
  const { laeuft, feldFehler, fuehreAus } = useAktion({ termin: w }, () => "fz-fuhrpark-termin");
  return (
    <Modal
      open title="Erster Termin für den Fuhrparkcheck" okText="Speichern" cancelText="Abbrechen" confirmLoading={laeuft} onCancel={schliessen} destroyOnHidden
      onOk={() => fuehreAus(() => fuhrparkTerminAction(stammId, { termin: w ?? "" }), "Termin gespeichert.", schliessen)}
    >
      <Form layout="vertical" component="div">
        <Form.Item label="Termin" htmlFor="fz-fuhrpark-termin" required {...feldHilfe(feldFehler, "termin")}>
          <DatePicker
            id="fz-fuhrpark-termin" format="DD.MM.YYYY" style={{ width: "100%" }} allowClear={false} popupAlign={WAEHLER_IM_BILD}
            value={w ? dayjs(w) : null} onChange={(d) => setW(d ? d.format("YYYY-MM-DD") : null)}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

const neuerSchluessel = (): string => `x_${randomId().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40)}`;
const neuerPunkt = (): ZusatzPunkt => ({ schluessel: neuerSchluessel(), titel: "", aktiv: true });

/** Tauscht den Eintrag an `i` mit seinem Nachbarn; am Rand bleibt die Liste, wie sie ist. */
function verschoben<T>(liste: readonly T[], i: number, um: -1 | 1): T[] {
  const neu = [...liste];
  const j = i + um;
  if (j < 0 || j >= neu.length) return neu;
  [neu[i], neu[j]] = [neu[j], neu[i]];
  return neu;
}

/** Eine Zeile des Editors: Bezeichnung, ein- und ausschalten, verschieben, entfernen. */
function Zeile({ wort, name, wert, index, anzahl, fehler, aendern, schieben, entfernen }: {
  wort: "Kategorie" | "Prüfpunkt"; name: string; wert: ZusatzPunkt; index: number; anzahl: number; fehler: string | undefined;
  aendern: (patch: Partial<ZusatzPunkt>) => void; schieben: (um: -1 | 1) => void; entfernen: () => void;
}) {
  const bezug = wert.titel.trim() || name;
  return (
    <div className={s.zusatzZeile} data-rolle={wort === "Kategorie" ? "zusatz-kategorie" : "zusatz-punkt"}>
      <div className={s.zusatzFeld}>
        <Input
          aria-label={name} placeholder={wort} maxLength={ZUSATZ_TITEL_MAX} value={wert.titel} status={fehler ? "error" : undefined}
          aria-invalid={fehler ? true : undefined} aria-describedby={fehler ? `${wert.schluessel}-fehler` : undefined}
          onChange={(e) => aendern({ titel: e.target.value })}
        />
        {fehler ? <span id={`${wert.schluessel}-fehler`} className={s.fehlertext} role="alert">{fehler}</span> : null}
      </div>
      <div className={s.zusatzKnoepfe}>
        <Switch aria-label={`${bezug}: im Check`} checked={wert.aktiv} checkedChildren="an" unCheckedChildren="aus" onChange={(aktiv) => aendern({ aktiv })} />
        <Button type="text" aria-label={`${bezug} nach oben`} disabled={index === 0} icon={<Icons8Ikone name="chevron-up" groesse={16} />} onClick={() => schieben(-1)} />
        <Button type="text" aria-label={`${bezug} nach unten`} disabled={index === anzahl - 1} icon={<Icons8Ikone name="chevron-down" groesse={16} />} onClick={() => schieben(1)} />
        <Button type="text" aria-label={`${bezug} entfernen`} icon={<Icons8Ikone name="trash" groesse={16} />} onClick={entfernen} />
      </div>
    </div>
  );
}

function PunkteFlyin({ stammId, zusatz, schliessen }: { stammId: string; zusatz: ZusatzKategorie[]; schliessen: () => void }) {
  const [liste, setListe] = useState<ZusatzKategorie[]>(zusatz);
  const { laeuft, feldFehler, fuehreAus } = useAktion({ kategorien: liste });
  const aendereKategorie = (i: number, patch: Partial<ZusatzKategorie>) => setListe((alt) => alt.map((k, j) => (j === i ? { ...k, ...patch } : k)));

  return (
    <Drawer
      open onClose={schliessen} title="Eigene Prüfpunkte im Fuhrparkcheck" size={flyinBreite(620)} destroyOnHidden autoFocus={false} focusable={OHNE_FOKUSRUECKGABE}
      footer={
        <div className={s.schubladenfuss}>
          <Button onClick={schliessen}>Abbrechen</Button>
          <Button type="primary" loading={laeuft} onClick={() => fuehreAus(() => fuhrparkZusatzAction(stammId, { kategorien: liste }), "Prüfpunkte gespeichert.", schliessen)}>Speichern</Button>
        </div>
      }
    >
      <div className={s.zusatz}>
        {feldFehler.kategorien ? <span className={s.fehlertext} role="alert">{feldFehler.kategorien}</span> : null}
        {liste.map((k, i) => (
          <section key={k.schluessel} className={s.zusatzKategorie} aria-label={k.titel || `Kategorie ${i + 1}`}>
            <Zeile
              wort="Kategorie" name={`Kategorie ${i + 1}`} wert={k} index={i} anzahl={liste.length} fehler={feldFehler[`kategorien.${i}.titel`]}
              aendern={(patch) => aendereKategorie(i, patch)} schieben={(um) => setListe((alt) => verschoben(alt, i, um))}
              entfernen={() => setListe((alt) => alt.filter((_, j) => j !== i))}
            />
            <div className={s.zusatzPunkte}>
              {k.punkte.map((p, n) => (
                <Zeile
                  key={p.schluessel} wort="Prüfpunkt" name={`Prüfpunkt ${n + 1}`} wert={p} index={n} anzahl={k.punkte.length} fehler={feldFehler[`kategorien.${i}.punkte.${n}.titel`]}
                  aendern={(patch) => aendereKategorie(i, { punkte: k.punkte.map((x, j) => (j === n ? { ...x, ...patch } : x)) })}
                  schieben={(um) => aendereKategorie(i, { punkte: verschoben(k.punkte, n, um) })}
                  entfernen={() => aendereKategorie(i, { punkte: k.punkte.filter((_, j) => j !== n) })}
                />
              ))}
              {feldFehler[`kategorien.${i}.punkte`] ? <span className={s.fehlertext} role="alert">{feldFehler[`kategorien.${i}.punkte`]}</span> : null}
              <div><Button disabled={k.punkte.length >= ZUSATZ_PUNKTE_MAX} onClick={() => aendereKategorie(i, { punkte: [...k.punkte, neuerPunkt()] })}>Prüfpunkt hinzufügen</Button></div>
            </div>
          </section>
        ))}
        <div>
          <Button
            disabled={liste.length >= ZUSATZ_KATEGORIEN_MAX}
            onClick={() => setListe((alt) => [...alt, { ...neuerPunkt(), punkte: [neuerPunkt()] }])}
          >
            Kategorie hinzufügen
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
