"use client";

import Link from "next/link";
import { Card } from "antd";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip, type Statuston } from "@/core/status/Statuschip";
import { kmText } from "../../_lib/akte/regeln";
import { CHECK_ART_WORT, ERGEBNIS_WORT, FUELLSTUFE_WORT, type CheckDetail as Detail, type Ergebnis, type KmHinweis } from "../../_lib/technik/typen";
import { maengelText } from "./ChecksListe";
import { MeldungStatusChip, mitPunkt, zeitText } from "./teile";
import s from "./technik.module.css";

const ERGEBNIS_TON: Record<Ergebnis, Statuston> = { ok: "ok", mangel: "warnung", fehlt: "warnung", nicht_geprueft: "neutral" };

const KM_HINWEIS: Record<KmHinweis, string> = {
  uebernommen: "in die Akte übernommen",
  gleich: "wie in der Akte",
  niedriger: "niedriger als in der Akte, Akte unverändert",
  anhaenger: "Anhänger",
};

/** Ein abgeschlossener Check (IDA-490): Kopf, Ergebnis je Prüfpunkt in der Fassung von damals, seine Meldungen. */
export function CheckDetail({ check: c }: { check: Detail }) {
  const ergebnis = new Map(c.ergebnisse.map((e) => [e.punkt, e]));
  return (
    <div className={s.seite}>
      <Seitenkopf
        zurueck={{ titel: "Checks", href: "/checks" }}
        titel={`${CHECK_ART_WORT[c.art]} vom ${zeitText(c.abgeschlossenAm, false)}`}
        beschreibung={<span className={s.reihe}><Statuschip ton={c.maengel > 0 ? "warnung" : "ok"}>{maengelText(c.maengel)}</Statuschip><span>{mitPunkt(c.fahrzeug, c.name)}</span></span>}
      />
      <div className={s.detail}>
        <div className={s.spalte}>
          <Card title="Prüfpunkte" data-karte="punkte">
            {c.vorlage.length === 0 ? <p className={s.leer}>Keine Prüfpunkte.</p> : c.vorlage.map((k) => (
              <div key={k.schluessel}>
                <h3 className={s.kategorie}>{k.titel}</h3>
                {k.punkte.map((p) => {
                  const e = ergebnis.get(p.schluessel);
                  return (
                    <div key={p.schluessel} className={s.punktzeile} data-punkt={p.schluessel}>
                      <span>
                        {p.titel}
                        {e?.begruendung ? <span className={s.unter} style={{ display: "block" }}>{e.begruendung}</span> : null}
                      </span>
                      <span className={s.reihe}>
                        {e?.stufe ? <span className={s.ziffern}>{FUELLSTUFE_WORT[e.stufe]}</span> : null}
                        {e ? <Statuschip ton={ERGEBNIS_TON[e.ergebnis]}>{ERGEBNIS_WORT[e.ergebnis]}</Statuschip> : <span className={s.neben}>—</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </Card>
        </div>
        <div className={s.spalte}>
          <Card title="Check" data-karte="check">
            <dl className={s.datenliste}>
              <dt>Fahrzeug</dt><dd><Link href={`/fahrzeug/${c.stammId}`}>{c.fahrzeug}</Link></dd>
              <dt>Abgeschlossen</dt><dd>{zeitText(c.abgeschlossenAm)}</dd>
              <dt>Name</dt><dd>{c.name || "—"}</dd>
              {c.km !== null ? <><dt>Kilometer</dt><dd>{kmText(c.km)}{c.kmHinweis ? <span className={s.unter} style={{ display: "block" }}>{KM_HINWEIS[c.kmHinweis]}</span> : null}</dd></> : null}
              {c.bemerkung ? <><dt>Bemerkung</dt><dd>{c.bemerkung}</dd></> : null}
            </dl>
          </Card>
          <Card title="Meldungen" data-karte="meldungen">
            {c.meldungen.length === 0 ? <p className={s.leer}>Keine Meldungen.</p> : (
              <ul className={s.liste}>
                {c.meldungen.map((m) => (
                  <li key={m.id}>
                    <span className={s.reihe}><Link href={`/meldungen/${m.id}`}>{m.kurz}</Link><MeldungStatusChip status={m.status} /></span>
                    <span className={s.unter}>{m.punktTitel ?? "freier Eintrag"} · {m.art === "neu" ? "in diesem Check gemeldet" : "in diesem Check erneut gesehen"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
