"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Checkbox, Input, Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { qrSvg } from "@/core/qr";
import { wahlOeffnen } from "../../_actions/wahl";
import { MAX_CODES_JE_SCHRITT as MAX_CODES } from "../../_lib/wahl/grenzen";
import { fingerabdruck, kryptoVerfuegbar, OHNE_KRYPTO, schluesselDatei, schluesselDateiname } from "../../_lib/wahl/oberflaeche";
import { erzeugeAuszaehlschluessel } from "../../_lib/wahl/urne/krypto";
import s from "../abstimmen.module.css";
import { useKryptoVerfuegbar } from "./useKrypto";

const GESICHERT = "Ich habe den Auszählschlüssel gesichert. Ohne ihn lässt sich die Wahl nicht auszählen.";

type Schluessel = { oeffentlich: string; privat: string; abdruck: string; qr: string | null };

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * „Wahl öffnen“ (Spec Teil 1, „Wahlgeheimnis — technische Deckung“). Der Browser erzeugt das Schlüsselpaar;
 * der private Auszählschlüssel bleibt hier und geht als Datei oder Ausdruck an die Wahlleitung. An den Server
 * geht NUR der öffentliche Schlüssel und die Zahl der Codes. Öffnen erst nach dem Häkchen „gesichert“, und das
 * Häkchen erst, nachdem DIESER Schlüssel als Datei gesichert oder gedruckt wurde.
 *
 * Das Paar bleibt über Abbrechen und erneutes Öffnen hinweg dasselbe und fällt erst nach einem erfolgreichen
 * `wahlOeffnen` weg — sonst öffnete jemand die Wahl mit einem frischen Schlüssel, während er den vorigen gesichert
 * hat, und die Wahl ließe sich nie auszählen. Der Fingerabdruck (Dialog, Dateiname, Ausdruck, Auszählen)
 * macht die passende Datei erkennbar.
 */
export function OeffnenDialog({ wahlId, titel }: { wahlId: string; titel: string }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [offen, setOffen] = useState(false);
  const [schluessel, setSchluessel] = useState<Schluessel | null>(null);
  const [anzahl, setAnzahl] = useState("");
  const [gesichert, setGesichert] = useState(false);
  // Erst nach „Als Datei sichern“ oder „Drucken“ für genau diesen Schlüssel lässt sich das Häkchen setzen.
  const [gesichertAngeboten, setGesichertAngeboten] = useState(false);
  const krypto = useKryptoVerfuegbar();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const zahl = Number(anzahl);
  const zahlGueltig = /^\d+$/.test(anzahl.trim()) && zahl >= 1 && zahl <= MAX_CODES;
  const zahlFalsch = anzahl.trim() !== "" && !zahlGueltig;

  async function oeffneDialog() {
    if (!kryptoVerfuegbar()) return;
    setFehler(null);
    // Ein vorhandenes Paar weiterverwenden: es ist vielleicht schon gesichert.
    if (schluessel) { setOffen(true); return; }
    const paar = await erzeugeAuszaehlschluessel().catch(() => null);
    if (!paar) { void message.warning("Der Auszählschlüssel ließ sich nicht erzeugen. Bitte lade die Seite neu."); return; }
    const qr = await qrSvg(paar.privat).catch(() => null);
    setSchluessel({ ...paar, abdruck: fingerabdruck(paar.oeffentlich), qr });
    setGesichert(false);
    setGesichertAngeboten(false);
    setOffen(true);
  }

  function alsDatei() {
    if (!schluessel) return;
    const blob = new Blob([schluesselDatei(titel, schluessel.privat, schluessel.abdruck)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = schluesselDateiname(titel, schluessel.abdruck);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setGesichertAngeboten(true);
  }

  function drucken() {
    if (!schluessel) return;
    // Eigenes Fenster: gedruckt wird nur das Schlüsselblatt, nicht die Verwaltung dahinter.
    const fenster = window.open("", "_blank");
    if (!fenster) { void message.warning("Das Druckfenster wurde blockiert. Sichere den Schlüssel als Datei."); return; }
    fenster.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Auszählschlüssel</title>
<style>body{font-family:system-ui,sans-serif;color:#1a1d20;background:#fff;margin:24mm}h1{font-size:20px;margin:0 0 8px}
p{font-size:14px;line-height:1.5;margin:0 0 12px}.qr{width:70mm;height:70mm}.qr svg{width:100%;height:100%}
code{display:block;font-size:12px;word-break:break-all;border:1px solid #9aa4ad;padding:8px;border-radius:4px}</style></head>
<body><h1>Auszählschlüssel</h1><p>Wahl „${escape(titel)}“ · Fingerabdruck ${escape(schluessel.abdruck)}</p><p>Ohne diesen Schlüssel lässt sich die Wahl nicht auszählen.
Bewahre das Blatt auf wie eine versiegelte Urne.</p>${schluessel.qr ? `<div class="qr">${schluessel.qr}</div>` : ""}
<p>Zum Abtippen oder Einfügen:</p><code>${escape(schluessel.privat)}</code></body></html>`);
    fenster.document.close();
    fenster.focus();
    fenster.print();
    setGesichertAngeboten(true);
  }

  async function bestaetigen() {
    if (!schluessel || !gesichert || !zahlGueltig) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const r = await wahlOeffnen(wahlId, schluessel.oeffentlich, zahl);
      if (!r.ok) { setFehler(r.fehler); return; }
      setOffen(false);
      setSchluessel(null);
      setGesichert(false);
      setGesichertAngeboten(false);
      void message.success("Die Wahl ist offen.");
      router.refresh();
    } catch {
      setFehler("Das ging nicht. Bitte lade die Seite neu.");
    } finally {
      setLaeuft(false);
    }
  }

  /** Nur zu — das Paar bleibt für das nächste Öffnen (s. o.). */
  function schliessen() {
    setOffen(false);
  }

  return (
    <>
      {krypto ? null : (
        <div data-rolle="ohne-krypto" style={{ marginBlockEnd: 12 }}>
          <Alert type="warning" showIcon title={OHNE_KRYPTO} />
        </div>
      )}
      <Button type="primary" data-rolle="wahl-oeffnen" disabled={!krypto} onClick={() => void oeffneDialog()}>Wahl öffnen</Button>
      <Modal
        open={offen}
        title="Wahl öffnen"
        onCancel={schliessen}
        mask={{ closable: false }}
        footer={[
          <Button key="abbrechen" onClick={schliessen}>Abbrechen</Button>,
          <Button key="oeffnen" type="primary" data-rolle="wahl-oeffnen-bestaetigen" loading={laeuft}
            disabled={!gesichert || !zahlGueltig} onClick={() => void bestaetigen()}>
            Wahl öffnen
          </Button>,
        ]}
      >
        <div className={s.feld}>
          <label className={s.feldTitel} htmlFor="oeffnen-anzahl">Wie viele dürfen abstimmen?</label>
          <Input id="oeffnen-anzahl" type="number" inputMode="numeric" min={1} max={MAX_CODES} value={anzahl}
            status={zahlFalsch ? "error" : undefined} aria-invalid={zahlFalsch || undefined}
            onChange={(e) => setAnzahl(e.target.value)} aria-describedby="oeffnen-anzahl-hilfe" />
          <span id="oeffnen-anzahl-hilfe" className={s.neben} data-rolle="anzahl-hilfe" aria-live="polite">
            {zahlFalsch
              ? `Gib eine Zahl von 1 bis ${MAX_CODES} ein.`
              : `1 bis ${MAX_CODES}. So viele Wahlcodes entstehen, einer je Stimme. Weitere lassen sich später erzeugen.`}
          </span>
        </div>

        <div className={s.feld}>
          <span className={s.feldTitel}>Auszählschlüssel</span>
          <p className={s.text}>
            Nur mit diesem Schlüssel lässt sich die Wahl nach dem Schließen auszählen. Er bleibt in deinem Browser
            und wird nicht gespeichert — sichere ihn jetzt.
          </p>
          <pre className={s.schluessel} data-rolle="auszaehlschluessel">{schluessel?.privat ?? ""}</pre>
          <p className={s.neben}>
            Fingerabdruck <strong className={s.mono} data-rolle="fingerabdruck">{schluessel?.abdruck ?? ""}</strong> — steht
            im Dateinamen und auf dem Ausdruck und wird beim Auszählen angezeigt.
          </p>
          <div className={s.reihe}>
            <Button icon={<Icons8Ikone name="download" groesse={16} />} onClick={alsDatei}>Als Datei sichern</Button>
            <Button icon={<Icons8Ikone name="print" groesse={16} />} onClick={drucken}>Drucken</Button>
          </div>
        </div>

        <div data-rolle="gesichert">
          <Checkbox checked={gesichert} disabled={!gesichertAngeboten} onChange={(e) => setGesichert(e.target.checked)}>{GESICHERT}</Checkbox>
        </div>
        {gesichertAngeboten ? null : (
          <p className={s.neben} data-rolle="gesichert-hinweis">Sichere den Schlüssel zuerst als Datei oder drucke ihn.</p>
        )}
        <p className={s.neben} style={{ marginBlockStart: 12 }}>
          Danach lassen sich Titel und Kandidierende nicht mehr ändern.
        </p>
        {fehler ? <Alert type="warning" showIcon title={fehler} style={{ marginBlockStart: 12 }} /> : null}
      </Modal>
    </>
  );
}
