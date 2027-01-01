"use client";

import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { Alert, Button, Drawer, Popconfirm } from "antd";
import { flyinBreite } from "@/core/theme/flyin";

/**
 * FLYIN EINES BIBLIOTHEKSEINTRAGS (Entscheidung 11): ausdrücklich speichern — Stammdaten, kein Rückgängig.
 * `flyinBreite` (Falle 13); Löschen mit Nachfrage, weil es nichts zurückholt (Pläne behalten ihre Kopien).
 */
export function BibFlyin({ offen, titel, formName, fehler, laeuft, onSchliessen, onSpeichern, onWeiter, onLoeschen, onGeoeffnet, onFeld, breite = 520, loeschHinweis = "Pläne behalten ihre Kopien.", children }: {
  offen: boolean; titel: string; formName: string; fehler: string | null; laeuft: boolean;
  /** Wunschbreite in px (`flyinBreite`), der Baukasten braucht mehr; Nachfrage beim Löschen, wenn „Kopien“ nicht stimmt (eigene Zeichen). */
  breite?: number; loeschHinweis?: string;
  /** Nach dem Öffnen (Portal steht): Fokus ins erste Feld — der Effekt im Formular käme vor dem Portal. */
  onGeoeffnet?: () => void;
  /** Ein Textfeld (nach `name`) wurde geändert — seine Markierung verschwindet. Auswahlfelder melden sich selbst. */
  onFeld: (name: string) => void;
  onSchliessen: () => void; onSpeichern: () => void; onWeiter?: () => void; onLoeschen?: () => void; children: ReactNode;
}) {
  const absenden = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); if (!laeuft) onSpeichern(); };
  // autoFocus={false}: rc-drawer fokussierte sonst NACH dem Fokus-Effekt des Formulars seinen Container (wie StelleFlyin des Editors).
  return (
    <Drawer open={offen} onClose={onSchliessen} title={titel} size={flyinBreite(breite)} destroyOnHidden rootClassName="kp-flyin" autoFocus={false}
      afterOpenChange={(auf) => { if (auf) onGeoeffnet?.(); }}>
      {offen ? (
        <form aria-label={formName} onSubmit={absenden} className="kp-formular"
          onChange={(e) => { const name = (e.target as unknown as HTMLInputElement).name; if (name) onFeld(name); }}>
          {fehler ? <Alert type="warning" showIcon title={fehler} /> : null}
          {children}
          <div className="kp-formular-knoepfe">
            <Button type="primary" htmlType="submit" loading={laeuft}>Speichern</Button>
            {onWeiter ? <Button onClick={() => { if (!laeuft) onWeiter(); }}>Speichern und nächste</Button> : null}
            <Button onClick={onSchliessen}>Abbrechen</Button>
            {onLoeschen ? (
              <Popconfirm title="Aus der Bibliothek löschen?" description={loeschHinweis} okText="Löschen" cancelText="Abbrechen" onConfirm={onLoeschen}>
                <Button danger disabled={laeuft}>Löschen</Button>
              </Popconfirm>
            ) : null}
          </div>
        </form>
      ) : null}
    </Drawer>
  );
}

/**
 * Nach dem Schließen des Flyins (Esc, Abbrechen, Speichern, Löschen) den Fokus auf „Neue …“ — sonst fiel er auf
 * `body`, und wer per Tastatur arbeitet, begann am Seitenanfang (Review Phase 4). Das Flyin ist je Eintrag gekeyt
 * und schließt deshalb ohne `afterOpenChange`; der Bereich merkt den Übergang offen → zu selbst.
 */
export function useFokusNachFlyin(offen: boolean) {
  const ziel = useRef<HTMLButtonElement>(null);
  const war = useRef(false);
  useEffect(() => {
    if (offen) { war.current = true; return; }
    if (!war.current) return;
    war.current = false;
    ziel.current?.focus();
  }, [offen]);
  return ziel;
}

/** Feldfehler am Feld (docs/design/feedback-admin.md 4.4): Text plus `aria-invalid`/`aria-describedby`, nie rot. */
export function feldHilfe(basis: string, feldFehler: Record<string, string>, name: string) {
  const id = `${basis}-${name}-fehler`;
  // Auch ein Fehler tiefer im Feld („kontakte.2.wert“) gehört an dieses Feld.
  const satz = feldFehler[name] ?? Object.entries(feldFehler).find(([k]) => k.startsWith(`${name}.`))?.[1];
  return {
    attr: { "aria-invalid": satz ? true : undefined, "aria-describedby": satz ? id : undefined } as const,
    text: satz ? <p id={id} className="kp-feldfehler">{satz}</p> : null,
  };
}
