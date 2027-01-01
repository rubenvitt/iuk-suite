"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, DatePicker, Form, Input, Radio } from "antd";
import dayjs from "dayjs";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { meldungBearbeitenAction } from "../../_actions/technik";
import { kategorieTitel } from "../../_lib/technik/katalog";
import { tagText } from "../../_lib/technik/regeln";
import {
  CHECK_ART_WORT, EINSATZ_WORT, EINSCHAETZUNG_WORT, HERKUNFT_WORT, MELDUNG_STATUS, type MeldungDetail as Detail, type MeldungEingabe,
} from "../../_lib/technik/typen";
import { feldHilfe, useAktion } from "../akte/useAktion";
import { EinsatzDialog } from "./EinsatzDialog";
import { EinsatzChip, MeldungStatusChip, mitPunkt, zeitText } from "./teile";
import s from "./technik.module.css";

/** Die Fotos einer Meldung (`m`) oder Ergänzung (`e`) als Vorschau; ein Tipp öffnet das Bild (`technik/foto/route.ts`). */
function FotoReihe({ art, id, anzahl }: { art: "m" | "e"; id: string; anzahl: number }) {
  return (
    <span className={s.fotoreihe} data-rolle="fotos">
      {Array.from({ length: anzahl }, (_, n) => {
        const src = `/technik/foto?${art}=${encodeURIComponent(id)}&n=${n}`;
        // eslint-disable-next-line @next/next/no-img-element -- Foto aus der eigenen Route, ohne Bildoptimierung
        return <a key={n} href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Foto ${n + 1}`} className={s.fotoklein} /></a>;
      })}
    </span>
  );
}

const STATUS_GROSS = { offen: "Offen", in_bearbeitung: "In Bearbeitung", erledigt: "Erledigt" } as const;

const eingabeAus = (m: Detail, heute: string): MeldungEingabe => ({
  status: m.status, zustaendig: m.zustaendig ?? "", notizen: m.notizen ?? "", massnahme: m.massnahme ?? "", erledigtAm: m.erledigtAm ?? (m.status === "erledigt" ? null : heute),
});

/**
 * Eine Meldung (IDA-490): alle Angaben, Ergänzungen, verknüpfte Checks, Verlauf und die Bearbeitung.
 * Bearbeiten darf jede Person mit Zugang (`meldungBearbeitenAction`). Client-Insel mit serialisierbaren
 * Props; nach dem Speichern kommt die Meldung über die Props neu (`revalidatePath`).
 */
export function MeldungDetail({ meldung: m, heute, name = "" }: { meldung: Detail; heute: string; name?: string }) {
  const [freigeben, setFreigeben] = useState(false);
  const [w, setW] = useState<MeldungEingabe>(() => eingabeAus(m, heute));
  const { laeuft, feldFehler, fuehreAus } = useAktion(w, (feld) => `fz-meldung-${feld === "erledigtAm" ? "erledigt" : feld}`);
  const kategorie = kategorieTitel(m.kategorie);
  const speichern = () => fuehreAus(() => meldungBearbeitenAction(m.id, { ...w, erledigtAm: w.status === "erledigt" ? w.erledigtAm : null }), "Meldung gespeichert.");

  return (
    <div className={s.seite}>
      <Seitenkopf
        zurueck={{ titel: "Meldungen", href: "/meldungen" }}
        titel={m.kurz || "Meldung"}
        beschreibung={<span className={s.reihe}><MeldungStatusChip status={m.status} /><span>{m.fahrzeug} · {zeitText(m.gemeldetAm)}</span></span>}
      />
      <div className={s.detail}>
        <div className={s.spalte}>
          <Card title="Meldung" data-karte="meldung">
            <dl className={s.datenliste}>
              <dt>Fahrzeug</dt>
              <dd>{m.fahrzeugDa ? <Link href={`/fahrzeug/${m.stammId}`}>{m.fahrzeug}</Link> : m.fahrzeug}</dd>
              {m.einsatz ? <><dt>Einsatzbereitschaft</dt><dd data-rolle="einsatz"><EinsatzChip einsatz={m.einsatz} /></dd></> : null}
              <dt>Gemeldet</dt><dd>{zeitText(m.gemeldetAm)}{m.name ? ` von ${m.name}` : ""}</dd>
              <dt>Herkunft</dt><dd>{HERKUNFT_WORT[m.herkunft]}</dd>
              <dt>Prüfpunkt</dt><dd>{m.punktTitel ? (kategorie ? `${kategorie} · ${m.punktTitel}` : m.punktTitel) : "freier Eintrag"}</dd>
              {m.schadensstelle ? <><dt>Schadensstelle</dt><dd>{m.schadensstelle}</dd></> : null}
              <dt>Einschätzung</dt><dd>{EINSCHAETZUNG_WORT[m.einschaetzung]}</dd>
              <dt>Beschreibung</dt><dd>{m.beschreibung}</dd>
              {m.fotos > 0 ? <><dt>Fotos</dt><dd><FotoReihe art="m" id={m.id} anzahl={m.fotos} /></dd></> : null}
            </dl>
          </Card>

          <Card title="Ergänzungen" data-karte="ergaenzungen">
            {m.ergaenzungen.length === 0 ? <p className={s.leer}>Keine Ergänzungen.</p> : (
              <ul className={s.liste}>
                {m.ergaenzungen.map((e) => (
                  <li key={e.id}>
                    <span className={s.unter}>{mitPunkt(zeitText(e.am), e.name)}</span>
                    <span style={{ whiteSpace: "pre-line" }}>{e.beobachtung}</span>
                    {e.fotos > 0 ? <FotoReihe art="e" id={e.id} anzahl={e.fotos} /> : null}
                    {e.checkId ? <Link href={`/checks/${e.checkId}`} className={s.klein}>Zum Check</Link> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Verknüpfte Checks" data-karte="checks">
            {m.verknuepfungen.length === 0 ? <p className={s.leer}>Keine verknüpften Checks.</p> : (
              <ul className={s.liste}>
                {m.verknuepfungen.map((v) => (
                  <li key={v.checkId}>
                    <Link href={`/checks/${v.checkId}`}>{CHECK_ART_WORT[v.checkArt]} vom {zeitText(v.abgeschlossenAm)}</Link>
                    <span className={s.unter}>{mitPunkt(v.name, v.art === "neu" ? "dort gemeldet" : "dort erneut gesehen")}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className={s.spalte}>
          <Card title="Bearbeitung" data-karte="bearbeitung">
            <Form layout="vertical" component="div">
              <Form.Item label="Status" required {...feldHilfe(feldFehler, "status")}>
                <Radio.Group
                  aria-label="Status"
                  style={{ display: "flex", flexWrap: "wrap", gap: "4px 0" }}
                  value={w.status}
                  onChange={(e) => setW({ ...w, status: e.target.value })}
                  options={MELDUNG_STATUS.map((x) => ({ value: x, label: STATUS_GROSS[x] }))}
                />
              </Form.Item>
              <Form.Item label="Zuständig" htmlFor="fz-meldung-zustaendig" {...feldHilfe(feldFehler, "zustaendig")}>
                <Input id="fz-meldung-zustaendig" maxLength={120} value={w.zustaendig} onChange={(e) => setW({ ...w, zustaendig: e.target.value })} />
              </Form.Item>
              <Form.Item label="Notizen" htmlFor="fz-meldung-notizen" {...feldHilfe(feldFehler, "notizen")}>
                <Input.TextArea id="fz-meldung-notizen" rows={3} maxLength={4000} value={w.notizen} onChange={(e) => setW({ ...w, notizen: e.target.value })} />
              </Form.Item>
              <Form.Item label="Maßnahme" htmlFor="fz-meldung-massnahme" required={w.status === "erledigt"} {...feldHilfe(feldFehler, "massnahme")}>
                <Input.TextArea id="fz-meldung-massnahme" rows={2} maxLength={1000} value={w.massnahme} onChange={(e) => setW({ ...w, massnahme: e.target.value })} />
              </Form.Item>
              {w.status === "erledigt" && (
                <Form.Item label="Erledigt am" htmlFor="fz-meldung-erledigt" required {...feldHilfe(feldFehler, "erledigtAm")}>
                  <DatePicker
                    id="fz-meldung-erledigt"
                    format="DD.MM.YYYY"
                    style={{ width: "100%" }}
                    allowClear={false}
                    value={w.erledigtAm ? dayjs(w.erledigtAm) : null}
                    maxDate={dayjs(heute)}
                    popupAlign={WAEHLER_IM_BILD}
                    onChange={(d) => setW({ ...w, erledigtAm: d ? d.format("YYYY-MM-DD") : null })}
                  />
                </Form.Item>
              )}
              <Button type="primary" loading={laeuft} onClick={speichern}>Speichern</Button>
            </Form>
            {m.status === "erledigt" && m.erledigtAm ? <p className={s.unter} style={{ margin: "12px 0 0" }}>Erledigt am {tagText(m.erledigtAm)}</p> : null}
          </Card>

          {m.freigabe && m.einsatz ? (
            <Card title="Alle Mängel erledigt" data-karte="freigabe">
              <div className={s.freigabe}>
                {m.einsatz.text ? <span>Bisher {EINSATZ_WORT[m.einsatz.status]}: {m.einsatz.text}</span> : <EinsatzChip einsatz={{ ...m.einsatz, werkstattSeit: undefined }} />}
                <Button type="primary" onClick={() => setFreigeben(true)}>Fahrzeug freigeben</Button>
              </div>
            </Card>
          ) : null}

          <Card title="Verlauf" data-karte="verlauf">
            {m.verlauf.length === 0 ? <p className={s.leer}>Noch kein Verlauf.</p> : (
              <ul className={s.liste}>
                {[...m.verlauf].reverse().map((v) => (
                  <li key={v.id}>
                    <span>{v.was}</span>
                    <span className={s.unter}>{mitPunkt(zeitText(v.am), v.name)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {freigeben && m.freigabe && m.einsatz ? (
        <EinsatzDialog fahrzeugId={m.stammId} fahrzeugName={m.fahrzeug} einsatz={m.einsatz} name={name} vorschlag={m.freigabe} schliessen={() => setFreigeben(false)} />
      ) : null}
    </div>
  );
}
