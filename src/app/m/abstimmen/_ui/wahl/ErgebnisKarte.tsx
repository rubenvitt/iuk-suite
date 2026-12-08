import type { CSSProperties } from "react";
import {
  beteiligungText, enthaltungenZeigen, GLEICHSTAND_TEXT, GLEICHSTAND_TITEL, WENIGE_STIMMEN, wenigeStimmen, type ErgebnisAnzeige,
} from "../../_lib/wahl/ergebnisAnzeige";
import s from "./ergebnis.module.css";

const gueltigText = (n: number) => (n === 1 ? "1 gültiger Stimmzettel" : `${n} gültige Stimmzettel`);

/**
 * DAS ERGEBNIS EINER WAHL — eine Darstellung für Verwaltung, öffentlichen Ergebnislink und Beamer. Reines
 * Markup ohne antd und ohne `"use client"`: die Seiten (Server) und der Beamer (Client) binden sie gleich ein
 * (Falle 1, 6). Farben aus eigenen Variablen `--eg-*` an `.karte`, hell und dunkel über `data-theme`
 * (Falle 2).
 *
 * `variante="beamer"` vergrößert alles für die Leinwand und lässt die Balken einwachsen, eine Zeile nach der
 * anderen — bei `prefers-reduced-motion` stehen sie sofort.
 *
 * Bedeutung nie allein über Farbe: „gewählt“ und „Stichwahl“ stehen als Wort an der Zeile, die Zahl daneben;
 * der Balken ist die verzichtbare letzte Schicht und darum `aria-hidden`.
 */
export function ErgebnisKarte({ anzeige, variante = "seite" }: { anzeige: ErgebnisAnzeige; variante?: "seite" | "beamer" }) {
  const a = anzeige;
  return (
    <section className={s.karte} data-variante={variante} aria-label="Ergebnis">
      <dl className={s.zahlen}>
        <div className={s.zahl}>
          <dt>Beteiligung</dt>
          <dd><span className={s.wert}>{beteiligungText(a.abgegeben, a.ausgegeben)}</span></dd>
        </div>
        {enthaltungenZeigen(a) ? (
          <div className={s.zahl}>
            <dt>{a.enthaltungen === 1 ? "Enthaltung" : "Enthaltungen"}</dt>
            <dd><span className={s.wert}>{a.enthaltungen}</span></dd>
          </div>
        ) : null}
        {a.ungueltig > 0 ? (
          <div className={s.zahl}>
            <dt>Ungültig</dt>
            <dd><span className={s.wert}>{a.ungueltig}</span></dd>
          </div>
        ) : null}
      </dl>

      {a.gleichstand ? (
        <div className={s.gleichstand} role="note">
          <p className={s.gleichstandTitel}>{GLEICHSTAND_TITEL}</p>
          <p className={s.gleichstandText}>{GLEICHSTAND_TEXT}</p>
        </div>
      ) : null}

      {wenigeStimmen(a.abgegeben) ? <p className={s.wenige} role="note">{WENIGE_STIMMEN}</p> : null}

      {a.zeilen.length === 0 ? (
        <p className={s.leer}>Zu dieser Wahl gibt es keine Personen.</p>
      ) : (
        <ol className={s.zeilen} aria-label="Ergebnis je Person">
          {a.zeilen.map((z, i) => (
            <li
              key={z.kandidatId}
              className={s.zeile}
              data-gewaehlt={z.gewaehlt || undefined}
              style={{ "--i": i } as CSSProperties}
            >
              <div className={s.kopf}>
                <span className={s.name}>{z.name}</span>
                {z.zusatz ? <span className={s.zusatz}>{z.zusatz}</span> : null}
                {z.gewaehlt ? <span className={s.marke}>gewählt</span> : null}
                {z.stichwahl ? <span className={s.stichwahl}>Stichwahl</span> : null}
                <span className={s.stimmen}>{z.zahlText}</span>
              </div>
              <div className={s.spur} aria-hidden="true">
                <span className={s.balken} style={{ width: `${z.anteil * 100}%` }} />
                {a.art === "einzeln" ? (
                  <>
                    <span className={s.balkenNein} style={{ width: `${z.anteilNein * 100}%` }} />
                    <span className={s.balkenEnthaltung} style={{ width: `${z.anteilEnthaltung * 100}%` }} />
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      <p className={s.legende}>
        {a.art === "einzeln"
          ? `Je Person Ja, Nein und Enthaltung · gewählt bei mehr Ja als Nein · ${gueltigText(a.gueltig)}`
          : `${a.plaetze === 1 ? "1 Platz" : `${a.plaetze} Plätze`} · ${gueltigText(a.gueltig)}`}
      </p>
    </section>
  );
}
