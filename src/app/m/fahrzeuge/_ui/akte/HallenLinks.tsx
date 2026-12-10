"use client";

import { useId, useState, type FormEvent } from "react";
import { Alert, App, Button, Card, Input, Popconfirm } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { zeitFormat } from "@/core/zeit";
import { hallenlinkAnlegenAction, hallenlinkWiderrufenAction } from "../../_actions/verwaltung";
import type { HallenlinkDTO } from "../../_lib/hallenlink";
import s from "./akte.module.css";

/** Der äußere Pfad der Tafel ohne Anmeldung; `core/routing.ts` (`ABRUF_OHNE_LOGIN`) lässt genau ihn durch. */
const PFAD = "/hallentafel";

const zeit = (iso: string) => zeitFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/**
 * Links für einen Bildschirm in der Fahrzeughalle ohne Anmeldung (IDA-409), Vorbild `lagemonitor/_ui/OeffentlicheLinks.tsx`.
 * Den Link gibt es nach dem Anlegen genau einmal; gebaut wird er hier im Browser, auf dem Host des Moduls.
 */
export function HallenLinks({ liste }: { liste: HallenlinkDTO[] }) {
  const { message } = App.useApp();
  const [bezeichnung, setBezeichnung] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState<{ bezeichnung: string; adresse: string } | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const id = useId();

  function anlegen(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    setFehler(null);
    setLaeuft("neu");
    const name = bezeichnung;
    void hallenlinkAnlegenAction(name)
      .then((r) => {
        if (!r.ok) return setFehler(r.fehler);
        setBezeichnung("");
        setNeu({ bezeichnung: name.trim(), adresse: `${window.location.origin}${PFAD}?k=${r.wert.schluessel}` });
      })
      .catch(() => setFehler("Anlegen ist fehlgeschlagen. Bitte noch einmal versuchen."))
      .finally(() => setLaeuft(null));
  }

  function widerrufen(l: HallenlinkDTO): void {
    setLaeuft(l.id);
    void hallenlinkWiderrufenAction(l.id)
      .then((r) => { if (!r.ok) void message.warning(r.fehler); })
      .catch(() => void message.warning("Widerrufen ist fehlgeschlagen. Bitte die Seite neu laden."))
      .finally(() => setLaeuft(null));
  }

  function kopieren(text: string): void {
    void navigator.clipboard.writeText(text)
      .then(() => void message.success("Kopiert."))
      .catch(() => void message.warning("Kopieren ging nicht. Bitte von Hand markieren."));
  }

  return (
    <Card title="Hallentafel ohne Anmeldung">
      <div style={{ display: "grid", gap: SPACE.lg }}>
        <p className={s.hinweis}>
          Für einen Bildschirm in der Fahrzeughalle: Wer den Link öffnet, sieht die Hallentafel ohne Konto, bis du den Link widerrufst.
        </p>

        {neu ? (
          <Alert
            type="success"
            showIcon={false}
            title={`Link für „${neu.bezeichnung}“ angelegt. Er steht nur jetzt hier.`}
            description={
              <div style={{ display: "grid", gap: SPACE.sm }}>
                <span>Öffne ihn auf dem Bildschirm in der Halle, am besten als Startseite:</span>
                <pre className={s.mono} style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: 0 }} data-testid="neuer-hallenlink">{neu.adresse}</pre>
                <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
                  <Button onClick={() => kopieren(neu.adresse)}>Kopieren</Button>
                  <Button onClick={() => setNeu(null)}>Fertig</Button>
                </div>
              </div>
            }
          />
        ) : null}

        {liste.length > 0 ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: SPACE.md }} aria-label="Hallenlinks">
            {liste.map((l) => (
              <li key={l.id} style={{ display: "flex", gap: SPACE.md, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <strong>{l.bezeichnung}</strong>
                  <div className={`${s.neben} ${s.klein}`}>
                    angelegt {zeit(l.angelegtAm)} von {l.angelegtVon} · {l.zuletztGesehenAm ? `zuletzt abgerufen ${zeit(l.zuletztGesehenAm)}` : "noch nie abgerufen"}
                  </div>
                </div>
                <Popconfirm
                  title={`Link „${l.bezeichnung}“ widerrufen?`}
                  description="Der Bildschirm mit diesem Link zeigt die Tafel danach nicht mehr."
                  okText="Widerrufen"
                  cancelText="Abbrechen"
                  onConfirm={() => widerrufen(l)}
                >
                  <Button loading={laeuft === l.id} aria-label={`Link widerrufen: ${l.bezeichnung}`}>Widerrufen</Button>
                </Popconfirm>
              </li>
            ))}
          </ul>
        ) : <span className={s.neben}>Noch kein Link angelegt.</span>}

        <form onSubmit={anlegen} style={{ display: "grid", gap: SPACE.sm }}>
          <label htmlFor={id} className={s.kicker}>Neuer Link</label>
          <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
            <Input
              id={id}
              value={bezeichnung}
              placeholder="zum Beispiel Bildschirm Halle"
              status={fehler ? "error" : undefined}
              aria-describedby={fehler ? `${id}-fehler` : undefined}
              style={{ flex: "1 1 220px" }}
              onChange={(e) => setBezeichnung(e.target.value)}
            />
            <Button htmlType="submit" loading={laeuft === "neu"}>Link anlegen</Button>
          </div>
          {fehler ? <span id={`${id}-fehler`} className={s.neben}>{fehler}</span> : null}
        </form>
      </div>
    </Card>
  );
}
