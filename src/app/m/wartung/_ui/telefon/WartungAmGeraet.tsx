"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Input } from "antd";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { Icons8Ikone, type Icons8Name } from "@/core/ikonen/Icons8Ikone";
import { NOTIZ_MAX } from "../../_lib/eingabe";
import { datum, type Zustand } from "../../_lib/fristen";
import { zahlwort } from "../../_lib/geraeteFilter";
import type { SendeAntwort } from "../../_lib/koerper";
import { KLEINER_TEXT, pruefeStundenEingabe, sprungFrage } from "../../_lib/stunden";
import type { CheckpunktDTO } from "../../_lib/typen";
import type { WartungArt } from "../../_lib/wartungsplan";
import { FotoWahl, verkleinere } from "./foto";
import { sendeAnRoute } from "./senden";
import { StundenFeld } from "./StundenFeld";
import m from "../wartung.module.css";
import s from "./wartungAmGeraet.module.css";

type Wahl = "ja" | "mangel" | "spaeter";
type Antwort = { a: Wahl; text: string; foto: File | null };
/** Ein Entwurf von vor IDA-520 trägt je Punkt `ok` statt `a` und das Ergebnis statt `defekt`. */
type Stand = { stundenText?: string; antworten: Record<string, { a?: Wahl; ok?: boolean; text: string }>; ergebnis?: Zustand | null; defekt?: boolean | null; notiz: string };
type Daten = {
  stunden: number | null; ergebnis: Zustand; notiz: string;
  antworten: { punktId: string; ok: boolean; text: string; spaeter?: boolean }[];
};

const ZEICHEN: Record<Wahl, Icons8Name> = { ja: "checkmark", mangel: "warning", spaeter: "clock" };
const STUNDEN_ID = "wartung-stunden";
const BEREIT_ID = "wartung-bereit";
const schrittDom = (id: string) => `wartung-schritt-${id}`;

/**
 * DIE WARTUNG AM GERÄT (IDA-520), am Telefon wie am Rechner: antippen heißt erledigt, sonst „Mangel“ oder „Heute
 * nicht“. Auf dem Bildschirm steht nur, was mit diesem Termin dran ist, nach Intervall gegliedert.
 */
export function WartungAmGeraet({ geraetId, geraetName, ort, art, name, schritte, mitStunden, stundenPflicht, stundenZuletzt, anleitung = "", zurueck }: {
  geraetId: string;
  geraetName: string;
  ort: string;
  art: WartungArt;
  name: string;
  schritte: CheckpunktDTO[];
  mitStunden: boolean;
  stundenPflicht: boolean;
  stundenZuletzt: number | null;
  anleitung?: string;
  zurueck: string;
}) {
  const [antworten, setAntworten] = useState<Record<string, Antwort>>({});
  const [stundenText, setStundenText] = useState("");
  /** Bei einem Mangel: ist das Gerät jetzt nicht mehr einsatzbereit? `null`, solange niemand gewählt hat. */
  const [defekt, setDefekt] = useState<boolean | null>(null);
  const [notiz, setNotiz] = useState("");
  /** Der Stand, zu dem die Rückfrage vor einem großen Sprung gerade steht (IDA-381). */
  const [rueckfrage, setRueckfrage] = useState<number | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [fertig, setFertig] = useState<{ d: Daten; a: Extract<SendeAntwort, { ok: true }> } | null>(null);
  const antwortenRef = useRef(antworten);
  useLayoutEffect(() => { antwortenRef.current = antworten; });

  /*
   * IDA-358 — DIE WARTUNG LIEGT AUF DEM GERÄT, BIS DER SERVER SIE BESTÄTIGT, auch über das Neuladen. Die Sendungs-ID
   * ist `sendung` der Route: eine zweite Ankunft legt nichts doppelt an. Fotos liegen nicht im Entwurf (eine Datei
   * passt nicht in `localStorage`); ein Versuch auf derselben Seite nimmt sie mit. Der Schlüssel der Wartung nach Plan
   * ist der alte, damit ein Entwurf über den Rollout erhalten bleibt.
   */
  const entwurf = useEntwurf<Stand, Daten, { d: Daten; a: SendeAntwort }>({
    schluessel: art === "wartung" ? `wartung:pruefung:${geraetId}` : `wartung:pruefung:${geraetId}:${art}`,
    stand: { stundenText, defekt, notiz, antworten: Object.fromEntries(Object.entries(antworten).map(([k, x]) => [k, { a: x.a, text: x.text }])) },
    wiederherstellen: (w) => {
      setStundenText(w.stundenText ?? "");
      setDefekt(w.defekt ?? (w.ergebnis === "defekt" ? true : null));
      setNotiz(w.notiz);
      setAntworten(Object.fromEntries(Object.entries(w.antworten).map(([k, x]) =>
        [k, { a: x.a ?? (x.ok ? "ja" : "mangel"), text: x.text, foto: antwortenRef.current[k]?.foto ?? null }])));
    },
    senden: async (d, sendung) => {
      const daten = new FormData();
      daten.set("daten", JSON.stringify({ ...d, sendung, art }));
      for (const x of d.antworten) {
        const f = x.ok ? null : antwortenRef.current[x.punktId]?.foto;
        if (f) daten.set(`foto:${x.punktId}`, await verkleinere(f), "foto.jpg");
      }
      return { d, a: await sendeAnRoute(`/g/${geraetId}/pruefung/senden`, daten) };
    },
    antwort: ({ d, a }) => {
      if (!a.ok) {
        setFehler(a.fehler);
        return false;
      }
      setFertig({ d, a });
      window.scrollTo?.(0, 0);
      return true;
    },
  });
  const laeuft = entwurf.zustand === "sendet";

  const offen = schritte.filter((x) => !antworten[x.id]);
  const maengel = schritte.filter((x) => antworten[x.id]?.a === "mangel");
  const ohneText = maengel.find((x) => !antworten[x.id].text.trim());
  const nichts = schritte.every((x) => antworten[x.id]?.a === "spaeter");
  const befund = pruefeStundenEingabe(mitStunden ? stundenText : "", stundenZuletzt);
  const stundenGrund = mitStunden && stundenPflicht && befund.art === "leer" ? "Betriebsstunden eintragen"
    : befund.art === "ungueltig" ? befund.fehler : befund.art === "kleiner" ? KLEINER_TEXT(befund.zuletzt) : null;
  // Was noch fehlt, steht im Knopf; ein Tipp darauf führt hin.
  const fehlt: { text: string; ziel: string } | null =
    offen.length ? { text: `Noch ${offen.length} ${zahlwort(offen.length, "Schritt", "Schritte")}`, ziel: schrittDom(offen[0].id) }
    : ohneText ? { text: "Mangel beschreiben", ziel: schrittDom(ohneText.id) }
    : maengel.length && defekt === null ? { text: "Noch einsatzbereit?", ziel: BEREIT_ID }
    : stundenGrund ? { text: stundenGrund, ziel: STUNDEN_ID }
    : nichts ? { text: "Mindestens ein Schritt muss erledigt sein", ziel: schrittDom(schritte[0].id) }
    : null;
  const fragtGerade = befund.art === "sprung" && rueckfrage === befund.wert;

  const setze = (id: string, a: Wahl) => setAntworten((l) => {
    const alt = l[id];
    if (alt?.a === a) {
      const { [id]: _weg, ...rest } = l;
      return rest;
    }
    return { ...l, [id]: { a, text: alt?.text ?? "", foto: alt?.foto ?? null } };
  });
  const aendere = (id: string, teil: Partial<Antwort>) => setAntworten((l) => ({ ...l, [id]: { ...l[id], ...teil } }));

  function senden() {
    if (laeuft) return;
    setFehler(null);
    if (fehlt) {
      springe(fehlt.ziel);
      return;
    }
    if (befund.art === "sprung" && !fragtGerade) {
      setRueckfrage(befund.wert);
      return;
    }
    setRueckfrage(null);
    entwurf.sende({
      stunden: "wert" in befund ? befund.wert : null,
      ergebnis: maengel.length === 0 ? "ok" : defekt ? "defekt" : "mangel",
      notiz,
      antworten: schritte.map((x) => {
        const w = antworten[x.id];
        return { punktId: x.id, ok: w.a !== "mangel", text: w.a === "mangel" ? w.text : "", ...(w.a === "spaeter" ? { spaeter: true } : {}) };
      }),
    });
  }

  if (fertig) {
    const spaeter = schritte.filter((x) => fertig.d.antworten.some((y) => y.punktId === x.id && y.spaeter));
    const n = fertig.a.maengel ?? 0;
    return (
      <div className={s.seite}>
        <section className={`${s.held} ${s.fertig}`} role="status" data-rolle="pruefung-fertig">
          <Icons8Ikone name="ok" groesse={64} />
          <h1>{spaeter.length ? `${spaeter.length} ${zahlwort(spaeter.length, "Schritt bleibt", "Schritte bleiben")} offen` : art === "wartung" ? `${geraetName} ist gewartet` : `${geraetName}: ${name} erledigt`}</h1>
          {spaeter.length > 0 && <ul>{spaeter.map((x) => <li key={x.id}>{x.text}</li>)}</ul>}
          {n > 0 && <p>{n} {zahlwort(n, "Mangel", "Mängel")} gemeldet{fertig.d.ergebnis === "defekt" ? ", nicht einsatzbereit" : ""}</p>}
          {spaeter.length === 0 && art === "wartung" && fertig.a.naechsterAm && <p>Nächster Termin {datum(fertig.a.naechsterAm)}</p>}
        </section>
        <Link href={zurueck} className={s.gross}>Fertig</Link>
      </div>
    );
  }

  const takte = [...new Set(schritte.map((x) => x.takt ?? ""))];
  return (
    <div className={s.seite}>
      <Link href={zurueck} className={m.zurueck}><Icons8Ikone name="chevron-left" groesse={16} /> Zurück</Link>
      <header className={s.held}>
        <span>{ort}</span>
        <h1>{geraetName}</h1>
        {art !== "wartung" && <span>{name}</span>}
        <div className={s.bloecke} role="progressbar" aria-label="Fortschritt" aria-valuemin={0} aria-valuemax={schritte.length} aria-valuenow={schritte.length - offen.length}>
          {schritte.map((x) => <i key={x.id} data-a={antworten[x.id]?.a} />)}
        </div>
      </header>

      {anleitung && <p className={s.anleitung}>{anleitung}</p>}

      {takte.map((t) => (
        <section key={t} className={s.takt} aria-label={t || name}>
          {t && <h2>{t}</h2>}
          {schritte.filter((x) => (x.takt ?? "") === t).map((x) => {
            const w = antworten[x.id];
            return (
              <div key={x.id} id={schrittDom(x.id)} className={s.aufgabe} data-a={w?.a} data-rolle="wartung-schritt">
                <button type="button" className={s.ab} role="checkbox" aria-checked={w?.a === "ja"} onClick={() => setze(x.id, "ja")}>
                  <span className={s.kreis}>{w && <Icons8Ikone name={ZEICHEN[w.a]} groesse={22} />}</span>
                  <span className={s.was}><strong>{x.text}</strong>{x.hinweis && <span className={s.so}>{x.hinweis}</span>}</span>
                </button>
                <div className={s.sonst}>
                  <button type="button" aria-pressed={w?.a === "mangel"} aria-label={`${x.text}: Mangel`} onClick={() => setze(x.id, "mangel")}>Mangel</button>
                  <button type="button" aria-pressed={w?.a === "spaeter"} aria-label={`${x.text}: Heute nicht`} onClick={() => setze(x.id, "spaeter")}>Heute nicht</button>
                </div>
                {w?.a === "mangel" && (
                  <div className={s.mangel}>
                    <Input.TextArea
                      autoFocus={!w.text} autoSize={{ minRows: 2 }} maxLength={NOTIZ_MAX} placeholder="Was ist los?" aria-label={`Mangel bei ${x.text}`}
                      value={w.text} onChange={(e) => aendere(x.id, { text: e.target.value })}
                    />
                    <FotoWahl name={`foto-${x.id}`} datei={w.foto} setDatei={(foto) => aendere(x.id, { foto })} />
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}

      {maengel.length > 0 && (
        <section id={BEREIT_ID} className={s.takt}>
          <h2>Noch einsatzbereit?</h2>
          <div className={s.zwei} role="radiogroup" aria-label="Noch einsatzbereit?">
            <button type="button" role="radio" aria-checked={defekt === false} onClick={() => setDefekt(false)}>Ja</button>
            <button type="button" role="radio" aria-checked={defekt === true} data-ton="rot" onClick={() => setDefekt(true)}>Nein</button>
          </div>
        </section>
      )}

      {mitStunden && (
        <section className={s.takt}>
          <h2>Betriebsstunden</h2>
          <div className={s.feld}><StundenFeld id={STUNDEN_ID} label="Betriebsstunden am Zähler" text={stundenText} setText={setStundenText} befund={befund} zuletzt={stundenZuletzt} /></div>
        </section>
      )}

      <Input.TextArea className={s.bemerkung} value={notiz} maxLength={NOTIZ_MAX} onChange={(e) => setNotiz(e.target.value)} placeholder="Bemerkung" autoSize={{ minRows: 1 }} aria-label="Bemerkung" />

      <div className={s.leiste}>
        <EntwurfHinweis entwurf={entwurf} />
        {fehler && <div role="alert" className={s.fehler}>{fehler}</div>}
        {!fehler && fragtGerade && befund.art === "sprung" && <div role="alert" data-rolle="stunden-rueckfrage" className={s.rueckfrage}>{sprungFrage(befund.plus)}</div>}
        <button type="button" className={s.gross} data-rolle="wartung-abschliessen" data-offen={fehlt ? "" : undefined} disabled={laeuft} onClick={senden}>
          {laeuft ? "Wird gespeichert" : fehlt ? fehlt.text : fragtGerade ? "Ja, abschließen" : "Abschließen"}
        </button>
      </div>
    </div>
  );
}

/** Zur Stelle scrollen, an der noch etwas fehlt, und dort den Fokus setzen (IDA-381). */
function springe(ziel: string) {
  const el = document.getElementById(ziel);
  if (!el) return;
  el.scrollIntoView?.({ behavior: "smooth", block: "center" });
  const feld = el.matches("input, textarea") ? el : el.querySelector<HTMLElement>("textarea, button");
  feld?.focus({ preventScroll: true });
}
