import Link from "next/link";
import { fahrzeugTitel, fahrzeugUnterzeile, pruefungenDerArt, reifenTeil, schlimmstePruefung, schlimmsteZuerst } from "../../_lib/akte/anzeige";
import { datum } from "../../_lib/akte/regeln";
import type { AkteMitStand, PruefArt } from "../../_lib/akte/typen";
import { einsatzAnzeige } from "../../_lib/technik/typen";
import { EinsatzChip, MeldungsPunkte } from "../technik/teile";
import { HallenAnsichten, type HallenAnsicht } from "../halle/HallenAnsichten";
import { HallenSeiten } from "./HallenSeiten";
import { HallenUhr } from "./HallenUhr";
import { Entfaellt, ohneEintrag, StandZelle, STUFE_KLASSE, StufenChip } from "./teile";
import s from "./akte.module.css";

function Zelle({ x, art }: { x: AkteMitStand; art: PruefArt }) {
  const p = schlimmstePruefung(pruefungenDerArt(x.stand, art));
  if (!p) return <Entfaellt className={s.halleUnter} text={ohneEintrag(art, x.akte.fahrzeug.art === "anhaenger")} />;
  return <StandZelle stufe={p.stufe} text={p.text} unter={p.faelligAm ? datum(p.faelligAm) : undefined} chipKlasse={s.halleChip} unterKlasse={s.halleUnter} />;
}

/**
 * Die Hallentafel (IDA-299): dieselben Stände wie die Fahrzeugtafel, groß und ohne Suite-Rahmen, für
 * einen Bildschirm in der Fahrzeughalle. Schlimmste zuerst; passt nicht alles auf den Schirm, blättert
 * `HallenSeiten` selbst weiter. Kein `"use client"` und kein antd — eine
 * schlichte Tabelle; nur Uhr und Takt (`HallenUhr`) laufen im Browser. Den Weg zurück zur Fahrzeugtafel gibt es nur
 * angemeldet (`zurueck`), nicht auf dem Bildschirm mit Hallenlink (IDA-409).
 */
export function Hallentafel({ liste, zurueck = false, ansichten = [] }: { liste: AkteMitStand[]; zurueck?: boolean; ansichten?: HallenAnsicht[] }) {
  // Fahrzeuge außer Dienst stehen sichtbar markiert am Ende, nach denen im Dienst.
  const zeilen = [...schlimmsteZuerst(liste)].sort((a, b) => Number(b.akte.fahrzeug.aktiv) - Number(a.akte.fahrzeug.aktiv));
  return (
    <main className={s.halle}>
      <div className={s.halleKopf}>
        <h1 className={s.halleTitel}>Fahrzeuge · Termine</h1>
        <HallenAnsichten ansichten={ansichten} />
        <HallenUhr className={s.uhr} hinweisKlasse={s.halleVeraltet} />
      </div>
      {zeilen.length === 0 ? <p className={s.halleLeer}>Noch keine Fahrzeuge.</p> : (
        <div className={s.halleRahmen}>
          <table className={s.halleTabelle}>
            <thead>
              <tr><th scope="col">Fahrzeug</th><th scope="col">HU</th><th scope="col">UVV</th><th scope="col">Service</th><th scope="col">Reifen</th><th scope="col">Als Nächstes</th></tr>
            </thead>
            <HallenSeiten>
              {zeilen.map((x) => {
                const f = x.akte.fahrzeug;
                const r = x.stand.reifen;
                const n = x.stand.naechster;
                return (
                  <tr key={f.id} className={`${STUFE_KLASSE[x.stand.stufe]}${f.aktiv ? "" : ` ${s.halleAus}`}`} data-stufe={x.stand.stufe} data-dienst={f.aktiv ? "im" : "aus"} data-einsatz={einsatzAnzeige(f.einsatz)}>
                    <td>
                      <div className={s.halleFahrzeug}>{fahrzeugTitel(f)}{f.aktiv ? null : <span className={s.halleAusMarke}>außer Dienst</span>}</div>
                      <div className={s.halleUnter}>{fahrzeugUnterzeile(f)}</div>
                      {/* IDA-490: Einsatzbereitschaft mit ihrem Text und die offenen Meldungen, ohne Verweis (kein Konto am Schirm). */}
                      <div className={s.halleEinsatz}><EinsatzChip einsatz={f.einsatz} mitText className={s.halleChip} /></div>
                      <MeldungsPunkte meldungen={x.meldungen ?? []} className={s.hallePunkte} />
                    </td>
                    <td><Zelle x={x} art="HU" /></td>
                    <td><Zelle x={x} art="UVV" /></td>
                    <td><Zelle x={x} art="Service" /></td>
                    <td>{r ? <StufenChip stufe={r.stufe} className={s.halleChip}>{reifenTeil(r).kurz}</StufenChip> : <StufenChip stufe="offen" className={s.halleChip} />}</td>
                    <td>
                      {n ? (
                        <div className={s.zelle}>
                          <b>{n.pruefung.name}</b>
                          {n.faelligAm ? <span className={s.halleUnter}>{datum(n.faelligAm)}</span> : null}
                        </div>
                      ) : "—"}
                    </td>
                  </tr>
                );
              })}
            </HallenSeiten>
          </table>
        </div>
      )}
      <p className={s.halleFuss}>
        Ansicht für einen Bildschirm in der Fahrzeughalle{zurueck ? <> · <Link href="/tafel">zurück zur Fahrzeugtafel</Link></> : null}
      </p>
    </main>
  );
}
