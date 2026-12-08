"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Input, Progress } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { auszaehlen, urneLaden } from "../../_actions/wahl";
import { fingerabdruck, kryptoVerfuegbar, mische, OHNE_KRYPTO, schluesselAusText } from "../../_lib/wahl/oberflaeche";
import { passtSchluessel, zettelSchluessel } from "../../_lib/wahl/urne/krypto";
import s from "../abstimmen.module.css";
import { useKryptoVerfuegbar } from "./useKrypto";

const PASST_NICHT = "Dieser Schlüssel passt nicht zu dieser Wahl.";
/**
 * Für einen Zettel, aus dem sich kein Schlüssel ableiten lässt (`zettelSchluessel` → `null`): ein Wert, den
 * die Action annimmt (nicht leer, höchstens 64 Zeichen), der aber kein 32-Byte-Schlüssel ist — der Server
 * öffnet ihn nicht und zählt den Zettel als ungültig. Die Auszählung bricht deshalb nie an einem Zettel ab.
 */
const NICHT_LESBAR = "-";
/** Alle so viele Zettel ein Stück Fortschritt zeigen und dem Browser Luft lassen. */
const SCHRITT = 25;

type Phase = { art: "bereit" } | { art: "laeuft"; erledigt: number; gesamt: number } | { art: "senden" };

/**
 * Auszählen im Browser der Wahlleitung (Spec Teil 1): Schlüssel per Datei oder Einfügen, Prüfung gegen den
 * öffentlichen Schlüssel der Wahl, dann je Urnenzeile der abgeleitete Zettelschlüssel — gemischt an den
 * Server, der jeden Zettel selbst öffnet und zählt. Der Auszählschlüssel verlässt den Browser nie.
 */
export function Auszaehlen({ wahlId, oeffentlich, stimmen }: { wahlId: string; oeffentlich: string; stimmen: number }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ art: "bereit" });
  const [meldung, setMeldung] = useState<string | null>(null);
  const datei = useRef<HTMLInputElement>(null);
  const krypto = useKryptoVerfuegbar();

  async function ausDatei(f: File | undefined) {
    if (!f) return;
    // 64 KB reichen für jede Schlüsseldatei; mehr ist eine falsche Datei.
    if (f.size > 65_536) { setMeldung(PASST_NICHT); return; }
    setText(await f.text());
    setMeldung(null);
  }

  async function start() {
    setMeldung(null);
    if (!kryptoVerfuegbar()) { setMeldung(OHNE_KRYPTO); return; }
    const privat = schluesselAusText(text);
    if (!privat || !(await passtSchluessel(privat, oeffentlich))) { setMeldung(PASST_NICHT); return; }

    setPhase({ art: "laeuft", erledigt: 0, gesamt: stimmen });
    try {
      const urne = await urneLaden(wahlId);
      if (!urne.ok) { setMeldung(urne.fehler); setPhase({ art: "bereit" }); return; }
      const zettel: { urneId: string; zettelSchluessel: string }[] = [];
      for (let i = 0; i < urne.daten.length; i++) {
        const u = urne.daten[i];
        zettel.push({ urneId: u.id, zettelSchluessel: (await zettelSchluessel(u.chiffre, privat, wahlId)) ?? NICHT_LESBAR });
        if ((i + 1) % SCHRITT === 0) {
          setPhase({ art: "laeuft", erledigt: i + 1, gesamt: urne.daten.length });
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      setPhase({ art: "senden" });
      const r = await auszaehlen(wahlId, mische(zettel));
      if (!r.ok) { setMeldung(r.fehler); setPhase({ art: "bereit" }); return; }
      setText("");
      void message.success("Die Wahl ist ausgezählt.");
      router.refresh();
    } catch {
      setMeldung("Das ging nicht. Bitte lade die Seite neu und versuch es noch einmal.");
      setPhase({ art: "bereit" });
    }
  }

  const beschaeftigt = phase.art !== "bereit";
  const gesperrt = beschaeftigt || !krypto;
  return (
    <div>
      {krypto ? null : (
        <div data-rolle="ohne-krypto" style={{ marginBlockEnd: 12 }}>
          <Alert type="warning" showIcon title={OHNE_KRYPTO} />
        </div>
      )}
      <p className={s.neben} data-rolle="erwarteter-schluessel">
        Erwarteter Schlüssel: Fingerabdruck <strong className={s.mono}>{fingerabdruck(oeffentlich)}</strong> — steht im
        Dateinamen und auf dem Ausdruck.
      </p>
      <div className={s.feld}>
        <label className={s.feldTitel} htmlFor="auszaehlen-schluessel">Auszählschlüssel</label>
        <Input.TextArea id="auszaehlen-schluessel" value={text} disabled={gesperrt} autoSize={{ minRows: 3, maxRows: 6 }}
          spellCheck={false} autoComplete="off" placeholder="ABST1.…"
          onChange={(e) => { setText(e.target.value); setMeldung(null); }} />
        <span className={s.neben}>Füge den Schlüssel ein oder wähle die gesicherte Datei. Er bleibt in deinem Browser.</span>
      </div>
      <input ref={datei} type="file" accept=".txt,text/plain" hidden
        onChange={(e) => { void ausDatei(e.target.files?.[0]); e.target.value = ""; }} />
      <div className={s.reihe}>
        <Button type="primary" data-rolle="auszaehlen-start" loading={beschaeftigt} disabled={!krypto || !text.trim()} onClick={() => void start()}>
          Auszählen
        </Button>
        <Button icon={<Icons8Ikone name="upload" groesse={16} />} disabled={gesperrt} onClick={() => datei.current?.click()}>
          Datei wählen
        </Button>
      </div>
      {phase.art === "laeuft" && phase.gesamt > SCHRITT ? (
        <div style={{ marginBlockStart: 16 }} aria-live="polite">
          <Progress percent={Math.round((phase.erledigt / Math.max(phase.gesamt, 1)) * 100)} showInfo={false} />
          <p className={s.neben}>{phase.erledigt} von {phase.gesamt} Stimmzetteln geöffnet</p>
        </div>
      ) : null}
      {phase.art === "senden" ? <p className={s.neben} style={{ marginBlockStart: 12 }} aria-live="polite">Ergebnis wird festgeschrieben …</p> : null}
      {meldung ? (
        <div data-rolle="auszaehlen-meldung" style={{ marginBlockStart: 12 }}>
          <Alert type="warning" showIcon title={meldung} />
        </div>
      ) : null}
    </div>
  );
}
