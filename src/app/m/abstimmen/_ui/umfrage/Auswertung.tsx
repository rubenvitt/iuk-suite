import { Card } from "antd";
import { BarChart } from "@/core/charts/BarChart";
import { wenigeStimmen } from "../../_lib/wahl/ergebnisAnzeige";
import type { Auswertung as FrageAuswertung } from "../../_lib/umfrage/auswertung";
import type { Frage } from "../../_lib/umfrage/fragen";
import s from "./auswertung.module.css";

export const WENIGE_ANTWORTEN = "Bei so wenigen Antworten lässt sich erahnen, wer was geantwortet hat.";

const zahl = (n: number, stellen = 1) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: stellen }).format(n);
const antwortenText = (n: number) => (n === 1 ? "1 Antwort" : `${n} Antworten`);
/** `JJJJ-MM-TT` → `TT.MM.JJJJ` ohne Zonenrechnung (der Tag ist schon ein Kalendertag). */
const tagText = (iso: string) => iso.split("-").reverse().join(".");

/**
 * DIE AUSWERTUNG EINER UMFRAGE — reines Markup für Server Components (kein `"use client"`, Falle 6; nur antd
 * `Card`, Falle 1). Der Balken ist die verzichtbare Schicht: alle Zahlen stehen auch als Liste darunter.
 * Freitexte kommen so, wie `werteAus` sie liefert (stabil durchmischt), ohne Tag und ohne Reihenfolge.
 */
export function Auswertung({ fragen, auswertung, anzahl }: { fragen: Frage[]; auswertung: FrageAuswertung[]; anzahl: number }) {
  const je = new Map(auswertung.map((a) => [a.frageId, a]));
  return (
    <div className={s.wurzel}>
      <div className={s.kopf}>
        <span className={s.gross}>{antwortenText(anzahl)}</span>
      </div>
      {wenigeStimmen(anzahl) ? <p className={s.hinweis} role="note">{WENIGE_ANTWORTEN}</p> : null}
      {anzahl === 0 ? (
        <Card><p className={s.leer}>Noch keine Antworten. Sobald jemand mitmacht, erscheint hier die Auswertung.</p></Card>
      ) : (
        fragen.map((f) => {
          if (f.art === "abschnitt") return <h2 key={f.id} className={s.abschnitt}>{f.titel}</h2>;
          const a = je.get(f.id);
          return a ? <FrageKarte key={f.id} frage={f} a={a} /> : null;
        })
      )}
    </div>
  );
}

function FrageKarte({ frage, a }: { frage: Frage; a: FrageAuswertung }) {
  return (
    <Card>
      <h3 className={s.frage}>{frage.titel || "Ohne Titel"}</h3>
      <p className={s.meta}>{a.anzahl === 0 ? "Noch keine Antworten auf diese Frage" : antwortenText(a.anzahl)}</p>
      {a.anzahl > 0 ? <Inhalt frage={frage} a={a} /> : null}
    </Card>
  );
}

function Inhalt({ frage, a }: { frage: Frage; a: FrageAuswertung }) {
  if ("texte" in a) {
    return (
      <ul className={s.texte} aria-label="Antworten, durchmischt">
        {a.texte.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    );
  }
  if ("min" in a) {
    return (
      <dl className={s.zahlen}>
        <div><dt>Kleinster Wert</dt><dd>{zahl(a.min, 2)}</dd></div>
        <div><dt>Median</dt><dd>{zahl(a.median, 2)}</dd></div>
        <div><dt>Größter Wert</dt><dd>{zahl(a.max, 2)}</dd></div>
      </dl>
    );
  }
  const daten = a.verteilung.map((v) => ({ label: frage.art === "datum" ? tagText(v.label) : v.label, anzahl: v.anzahl }));
  const links = frage.skala?.links;
  const rechts = frage.skala?.rechts;
  return (
    <>
      {a.mittel !== undefined ? (
        <p className={s.mittel}>
          <span className={s.mittelWert}>Ø {zahl(a.mittel)}</span>
          <span className={s.meta} style={{ margin: 0 }}>
            von {frage.skala?.bis ?? 5}
            {links && rechts ? ` · 1 = ${links}, ${frage.skala?.bis ?? 5} = ${rechts}` : ""}
          </span>
        </p>
      ) : null}
      <BarChart data={daten} xKey="label" yKey="anzahl" emptyText="Noch keine Antworten" />
      <ul className={s.liste} aria-label="Zahlen">
        {/* Index als Schlüssel: zwei Optionen dürfen gleich lauten, die Reihenfolge ist fest (Optionen, dann Sonstiges). */}
        {daten.map((d, i) => <li key={i}><span>{d.label}</span><strong>{d.anzahl}</strong></li>)}
      </ul>
      {a.art === "einfach" || a.art === "liste" ? <Sonstiges a={a} /> : null}
    </>
  );
}

function Sonstiges({ a }: { a: FrageAuswertung }) {
  if (!("sonstigesTexte" in a) || !a.sonstigesTexte || a.sonstigesTexte.length === 0) return null;
  return (
    <>
      <p className={s.sonstiges}>Was unter „Sonstiges“ steht</p>
      <ul className={s.texte} aria-label="Sonstiges, durchmischt">
        {a.sonstigesTexte.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    </>
  );
}
