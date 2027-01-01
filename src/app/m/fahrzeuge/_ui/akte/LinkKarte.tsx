"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Alert, App, Button, Card, Input, Popconfirm } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { zeitFormat } from "@/core/zeit";
import type { ActionErgebnis } from "../../_lib/actionErgebnis";
import type { LinkDTO } from "../../_lib/linkSpeicher";
import s from "./akte.module.css";

const zeit = (iso: string) => zeitFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

export interface LinkKartenTexte {
  titel: string;
  /** Eine Warnung zur Folge des Links; `null` = keine. */
  hinweis: string | null;
  /** Unter „Link angelegt“, vor der Adresse. */
  naechster: string | null;
  widerrufen: string;
  platzhalter: string;
  /** `aria-label` der Liste. */
  liste: string;
  testId: string;
}

/**
 * Links ohne Anmeldung verwalten (Hallentafel IDA-409, Mängel melden IDA-490), Vorbild `lagemonitor/_ui/OeffentlicheLinks.tsx`.
 * Den Link gibt es nach dem Anlegen genau einmal; gebaut wird er hier im Browser, auf dem Host des Moduls. `pfad` ist
 * der äußere Pfad, den `core/routing.ts` (`ABRUF_OHNE_LOGIN`) ohne Anmeldung durchlässt.
 */
export function LinkKarte<L extends LinkDTO>({ liste, pfad, texte, anlegenAction, widerrufenAction, zusatz, jeLink }: {
  liste: L[];
  pfad: string;
  texte: LinkKartenTexte;
  anlegenAction: (bezeichnung: string) => Promise<ActionErgebnis<{ schluessel: string }>>;
  widerrufenAction: (id: string) => Promise<ActionErgebnis>;
  /** Zum neuen Link, etwa ein QR-Code. */
  zusatz?: (link: { bezeichnung: string; adresse: string }) => ReactNode;
  /** Eine Einstellung unter jedem Link. */
  jeLink?: (link: L) => ReactNode;
}) {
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
    void anlegenAction(name)
      .then((r) => {
        if (!r.ok) {
          setFehler(r.fehler);
          return document.getElementById(id)?.focus();
        }
        setBezeichnung("");
        setNeu({ bezeichnung: name.trim(), adresse: `${window.location.origin}${pfad}?k=${r.wert.schluessel}` });
      })
      .catch(() => setFehler("Anlegen ist fehlgeschlagen. Bitte noch einmal versuchen."))
      .finally(() => setLaeuft(null));
  }

  function widerrufen(l: LinkDTO): void {
    setLaeuft(l.id);
    void widerrufenAction(l.id)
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
    <Card title={texte.titel}>
      <div style={{ display: "grid", gap: SPACE.lg }}>
        {texte.hinweis ? <p className={s.hinweis}>{texte.hinweis}</p> : null}

        {neu ? (
          <Alert
            type="success"
            showIcon={false}
            title={`Link für „${neu.bezeichnung}“ angelegt. Er steht nur jetzt hier.`}
            description={
              <div style={{ display: "grid", gap: SPACE.sm }}>
                {texte.naechster ? <span>{texte.naechster}</span> : null}
                <pre className={s.mono} style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: 0 }} data-testid={texte.testId}>{neu.adresse}</pre>
                {zusatz?.(neu)}
                <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
                  <Button onClick={() => kopieren(neu.adresse)}>Kopieren</Button>
                  <Button onClick={() => setNeu(null)}>Fertig</Button>
                </div>
              </div>
            }
          />
        ) : null}

        {liste.length > 0 ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: SPACE.md }} aria-label={texte.liste}>
            {liste.map((l) => (
              <li key={l.id} style={{ display: "flex", gap: SPACE.md, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                  <strong>{l.bezeichnung}</strong>
                  <div className={`${s.neben} ${s.klein}`}>
                    angelegt {zeit(l.angelegtAm)} von {l.angelegtVon} · {l.zuletztGesehenAm ? `zuletzt abgerufen ${zeit(l.zuletztGesehenAm)}` : "noch nie abgerufen"}
                  </div>
                  {jeLink?.(l)}
                </div>
                <Popconfirm
                  title={`Link „${l.bezeichnung}“ widerrufen?`}
                  description={texte.widerrufen}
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
              placeholder={texte.platzhalter}
              status={fehler ? "error" : undefined}
              aria-describedby={fehler ? `${id}-fehler` : undefined}
              style={{ flex: "1 1 220px" }}
              aria-invalid={fehler ? true : undefined}
              onChange={(e) => { setBezeichnung(e.target.value); setFehler(null); }}
            />
            <Button htmlType="submit" loading={laeuft === "neu"}>Link anlegen</Button>
          </div>
          {fehler ? <span id={`${id}-fehler`} className={s.neben}>{fehler}</span> : null}
        </form>
      </div>
    </Card>
  );
}
