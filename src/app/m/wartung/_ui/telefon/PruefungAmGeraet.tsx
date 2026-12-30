"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Input, Progress, Result } from "antd";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { NOTIZ_MAX } from "../../_lib/eingabe";
import { ERGEBNIS_TEXT, type Zustand } from "../../_lib/fristen";
import type { SendeAntwort } from "../../_lib/koerper";
import type { CheckpunktDTO } from "../../_lib/typen";
import type { WartungArt } from "../../_lib/wartungsplan";
import { Kicker } from "../teile";
import { FotoWahl, verkleinere } from "./foto";
import { sendeAnRoute } from "./senden";
import s from "../wartung.module.css";

type Antwort = { ok: boolean; text: string; foto: File | null };
type Stand = { antworten: Record<string, { ok: boolean; text: string }>; ergebnis: Zustand | null; notiz: string };
type Daten = {
  stunden: null; ergebnis: Zustand; notiz: string;
  antworten: { punktId: string; ok: boolean; text: string; soll?: number; punkt?: string; hinweis?: string; unterwegs?: number }[];
  rueckgabe?: string;
};

/**
 * Eine Materialkiste durchzählen (IDA-335): je Position ihrer Inhaltsliste „Vollständig“ oder „Fehlt“, ohne
 * Pflichttext. Geräte mit Schritten: `WartungAmGeraet`.
 */
export function PruefungAmGeraet({
  geraetId, geraetName, art, titel, checkliste, unterwegs = {}, anleitung = "", rueckgabe, zurueck = `/g/${geraetId}`,
}: {
  geraetId: string;
  geraetName: string;
  art: WartungArt;
  titel: string;
  checkliste: CheckpunktDTO[];
  /** Je Position, wie viele gerade unterwegs sind (IDA-372); bei `rueckgabe` leer. */
  unterwegs?: Record<string, number>;
  anleitung?: string;
  /** Entnahme-ID der ganzen Kiste, die dieses Durchzählen zurücklegt. */
  rueckgabe?: string;
  zurueck?: string;
}) {
  const [antworten, setAntworten] = useState<Record<string, Antwort>>({});
  const [ergebnis, setErgebnis] = useState<Zustand | null>(null);
  const [notiz, setNotiz] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [fertig, setFertig] = useState<{ ergebnis: Zustand; maengel: number } | null>(null);
  const antwortenRef = useRef(antworten);
  useLayoutEffect(() => {
    antwortenRef.current = antworten;
  });

  /*
   * IDA-358 — DIE PRÜFUNG LIEGT AUF DEM TELEFON, BIS DER SERVER SIE BESTÄTIGT. Jede Antwort landet sofort im
   * Entwurf; scheitert das Absenden (Netz, Rollout), versucht `useEntwurf` es erneut, auch nach dem Neuladen.
   * Die Sendungs-ID ist `sendung` der Route — eine zweite Ankunft legt nichts doppelt an (`schonGesendet`).
   *
   * ⚠️ FOTOS LIEGEN NICHT IM ENTWURF (eine Datei passt nicht in `localStorage`). Ein Versuch auf derselben Seite
   * nimmt sie mit; nach dem Neuladen geht die Prüfung ohne die Fotos, die nicht mehr da sind.
   *
   * Der Schlüssel der Wartung nach Plan ist der von vor IDA-369, damit ein Entwurf über den Rollout erhalten bleibt.
   */
  const entwurf = useEntwurf<Stand, Daten, { ergebnis: Zustand; a: SendeAntwort }>({
    schluessel: art !== "wartung" ? `wartung:pruefung:${geraetId}:${art}` : `wartung:pruefung:${geraetId}`,
    stand: {
      ergebnis, notiz,
      antworten: Object.fromEntries(Object.entries(antworten).map(([k, a]) => [k, { ok: a.ok, text: a.text }])),
    },
    wiederherstellen: (w) => {
      setErgebnis(w.ergebnis);
      setNotiz(w.notiz);
      setAntworten(Object.fromEntries(Object.entries(w.antworten).map(([k, a]) => [k, { ...a, foto: antwortenRef.current[k]?.foto ?? null }])));
    },
    senden: async (d, sendung) => {
      const daten = new FormData();
      daten.set("daten", JSON.stringify({ ...d, sendung, art }));
      for (const a of d.antworten) {
        const f = a.ok ? null : antwortenRef.current[a.punktId]?.foto;
        if (f) daten.set(`foto:${a.punktId}`, await verkleinere(f), "foto.jpg");
      }
      return { ergebnis: d.ergebnis, a: await sendeAnRoute(`/g/${geraetId}/pruefung/senden`, daten) };
    },
    antwort: ({ ergebnis: e, a }) => {
      if (!a.ok) {
        setFehler(a.fehler);
        return false;
      }
      setFertig({ ergebnis: e, maengel: a.maengel ?? 0 });
      return true;
    },
  });
  const laeuft = entwurf.zustand === "sendet";

  const erledigt = checkliste.filter((c) => antworten[c.id]).length;
  const maengel = checkliste.filter((c) => antworten[c.id] && !antworten[c.id].ok);
  const gewaehlt: Zustand = ergebnis === "ok" && maengel.length > 0 ? "mangel" : ergebnis ?? (maengel.length ? "mangel" : "ok");
  const ohneBemerkung = maengel.length === 0 && gewaehlt !== "ok" && !notiz.trim();
  const bereit = erledigt === checkliste.length && !ohneBemerkung;
  const offenerPunkt = checkliste.find((c) => !antworten[c.id]);
  // IDA-381: was den Knopf sperrt, steht beim Knopf — und führt per Tipp dorthin, oft weit oben auf der Seite.
  const gruende: { text: string; ziel: string }[] = [
    offenerPunkt
      ? { text: `Noch ${checkliste.length - erledigt} ${checkliste.length - erledigt === 1 ? "Position" : "Positionen"} offen.`, ziel: punktId(offenerPunkt.id) }
      : null,
    ohneBemerkung ? { text: "Bitte in der Bemerkung beschreiben, was nicht stimmt.", ziel: BEMERKUNG_ID } : null,
  ].filter((g) => g !== null);
  const setze = (id: string, teil: Partial<Antwort>) =>
    setAntworten((a) => ({ ...a, [id]: { ...(a[id] ?? { ok: true, text: "", foto: null }), ...teil } }));

  function senden() {
    if (laeuft || !bereit) return;
    setFehler(null);
    entwurf.sende({
      stunden: null, ergebnis: gewaehlt, notiz,
      rueckgabe,
      antworten: checkliste.map((c) => ({ punktId: c.id, ok: antworten[c.id].ok, text: antworten[c.id].ok ? "" : antworten[c.id].text, soll: c.soll, punkt: c.text, hinweis: c.hinweis, unterwegs: unterwegs[c.id] ?? 0 })),
    });
  }

  if (fertig) {
    return (
      <div className={s.telefon}>
        <section className={s.karte} role="status" data-rolle="pruefung-fertig">
          <Result
            status={fertig.ergebnis === "ok" ? "success" : "warning"}
            title="Durchgezählt"
            subTitle={`${ERGEBNIS_TEXT[fertig.ergebnis]}.${fertig.maengel > 0 ? ` ${fertig.maengel} ${fertig.maengel === 1 ? "Mangel ist" : "Mängel sind"} gemeldet.` : ""}`}
            extra={<Button href={zurueck}>Fertig</Button>}
          />
        </section>
      </div>
    );
  }

  const wahlText = { ok: "Vollständig", mangel: "Fehlt" };

  return (
    <div className={s.telefon}>
      <section className={s.karte}>
        <Link href={zurueck} className={s.zurueck}><Icons8Ikone name="chevron-left" groesse={16} /> {geraetName}</Link>
        <h1 className={s.geraetName} style={{ margin: "0 0 8px" }}>{titel}</h1>
        <Progress percent={Math.round((erledigt / Math.max(1, checkliste.length)) * 100)} format={() => `${erledigt} von ${checkliste.length}`} aria-label="Fortschritt" />
      </section>

      {anleitung && <section className={s.karte}><p className={s.hinweis} style={{ margin: 0, whiteSpace: "pre-wrap" }}>{anleitung}</p></section>}

      {checkliste.map((c) => {
        const a = antworten[c.id];
        return (
          <section key={c.id} id={punktId(c.id)} className={s.karte} data-rolle="pruefpunkt">
            <div className={s.quer} style={{ alignItems: "flex-start" }}>
              <strong>
                <span className={s.ziffern}>{c.soll} ×</span> {c.text}
                {unterwegs[c.id] > 0 && <span className={s.neben}> (davon {unterwegs[c.id]} unterwegs)</span>}
              </strong>
            </div>
            {c.hinweis && <p className={s.hinweis}>{c.hinweis}</p>}
            <div className={s.wahl} role="radiogroup" aria-label={c.text}>
              {(["ok", "mangel"] as const).map((wert) => (
                <label key={wert}>
                  <input
                    type="radio"
                    name={`pruef-${c.id}`}
                    value={wert}
                    checked={a ? (a.ok ? "ok" : "mangel") === wert : false}
                    onChange={() => setze(c.id, { ok: wert === "ok" })}
                  />
                  <Icons8Ikone name={wert === "ok" ? "checkmark" : "warning"} groesse={20} /> {wahlText[wert]}
                </label>
              ))}
            </div>
            {a && !a.ok && (
              <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
                <Input.TextArea
                  value={a.text}
                  maxLength={NOTIZ_MAX}
                  onChange={(e) => setze(c.id, { text: e.target.value })}
                  placeholder="Wie viele fehlen?"
                  autoSize={{ minRows: 1 }}
                  aria-label={`Fehlt bei ${c.text}`}
                />
                <FotoWahl name={`foto-${c.id}`} datei={a.foto} setDatei={(f) => setze(c.id, { foto: f })} />
              </div>
            )}
          </section>
        );
      })}

      <section className={s.karte}>
        <Kicker className={s.karteTitel}>Ergebnis</Kicker>
        <div className={`${s.wahl} ${s.wahlSpalte}`} role="radiogroup" aria-label="Ergebnis">
          {(["ok", "mangel", "defekt"] as Zustand[]).map((z) => (
            <label key={z} aria-disabled={z === "ok" && maengel.length > 0}>
              <input
                type="radio"
                name="ergebnis"
                value={z}
                checked={gewaehlt === z}
                disabled={z === "ok" && maengel.length > 0}
                onChange={() => setErgebnis(z)}
              />
              {ERGEBNIS_TEXT[z]}
            </label>
          ))}
        </div>
        <Input.TextArea
          value={notiz}
          maxLength={NOTIZ_MAX}
          onChange={(e) => setNotiz(e.target.value)}
          placeholder="Bemerkung"
          autoSize={{ minRows: 2 }}
          style={{ marginTop: 12 }}
          id={BEMERKUNG_ID}
          aria-label="Bemerkung"
          status={ohneBemerkung ? "warning" : undefined}
        />
      </section>

      <div className={s.fuss}>
        <div className={s.entwurf}><EntwurfHinweis entwurf={entwurf} /></div>
        {fehler ? (
          <div className={`${s.neben} ${s.klein}`} style={{ marginBottom: 8 }} aria-live="polite" role="alert">{fehler}</div>
        ) : !bereit ? (
          <div className={`${s.neben} ${s.klein} ${s.fussGrund}`} aria-live="polite" data-rolle="pruefung-gruende">
            {gruende.map((g) => (
              <button key={g.text} type="button" className={s.fussSprung} onClick={() => springe(g.ziel)}>{g.text}</button>
            ))}
          </div>
        ) : null}
        <Button type="primary" block disabled={!bereit} loading={laeuft} onClick={senden}>
          Durchzählen abschließen
        </Button>
      </div>
    </div>
  );
}

const BEMERKUNG_ID = "pruef-bemerkung";
const punktId = (id: string) => `pruef-punkt-${id}`;

/** Zum Feld bzw. Prüfpunkt scrollen und ihn fokussieren (IDA-381). */
function springe(ziel: string) {
  const el = document.getElementById(ziel);
  if (!el) return;
  el.scrollIntoView?.({ behavior: "smooth", block: "center" });
  const feld = el.matches("input, textarea") ? el : el.querySelector<HTMLElement>("input, textarea");
  feld?.focus({ preventScroll: true });
}
