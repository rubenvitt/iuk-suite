"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Checkbox, Input, Modal, type TableColumnsType } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Statuschip } from "@/core/status/Statuschip";
import { Datentabelle, TabellenVollhoehe } from "@/core/tabelle";
import { codesNachlegen, codeUngueltig } from "../../_actions/wahl";
import { ausgegebenSchluessel, codeLink } from "../../_lib/wahl/oberflaeche";
import s from "../abstimmen.module.css";
import { kopiere } from "../zwischenablage";

export type CodeZeile = { nummer: number; code: string | null; verbraucht: boolean; ungueltig: boolean };

const MAX_NACHLEGEN = 500;
const HOERER = new Set<() => void>();

/** Der Merker „ausgegeben“ liegt nur in `localStorage`; Änderungen im selben Tab melden wir selbst. */
function abonniere(melden: () => void): () => void {
  HOERER.add(melden);
  window.addEventListener("storage", melden);
  return () => { HOERER.delete(melden); window.removeEventListener("storage", melden); };
}

function useAusgegeben(wahlId: string): [Set<number>, (nummer: number, an: boolean) => void] {
  const schluessel = ausgegebenSchluessel(wahlId);
  const roh = useSyncExternalStore(abonniere, () => localStorage.getItem(schluessel), () => null);
  const menge = useMemo(() => {
    try {
      const liste: unknown = JSON.parse(roh ?? "[]");
      return new Set(Array.isArray(liste) ? liste.filter((n): n is number => Number.isInteger(n)) : []);
    } catch {
      return new Set<number>();
    }
  }, [roh]);
  const setze = (nummer: number, an: boolean) => {
    const neu = new Set(menge);
    if (an) neu.add(nummer); else neu.delete(nummer);
    localStorage.setItem(schluessel, JSON.stringify([...neu].sort((a, b) => a - b)));
    for (const melden of HOERER) melden();
  };
  return [menge, setze];
}

function zustand(z: CodeZeile) {
  if (z.verbraucht) return <Statuschip ton="ok">benutzt</Statuschip>;
  if (z.ungueltig) return <Statuschip ton="neutral">ungültig</Statuschip>;
  return <Statuschip ton="info">frei</Statuschip>;
}

/**
 * Die Wahlcodes als Links zum einzeln Weitergeben (Spec Teil 1, „Codes ausgeben“). Je freiem Code: Link,
 * „Kopieren“, das Häkchen „ausgegeben“ (nur in diesem Browser — die Datenbank merkt sich nicht, an wen oder
 * wann) und „Ungültig machen“. Benutzte und ungültige Codes haben keinen lesbaren Code mehr.
 */
export function CodeListe({ wahlId, basis, codes, offen }: { wahlId: string; basis: string; codes: CodeZeile[]; offen: boolean }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [ausgegeben, setzeAusgegeben] = useAusgegeben(wahlId);
  const [nachlegen, setNachlegen] = useState(false);
  const [anzahl, setAnzahl] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  async function kopiereLink(link: string) {
    if ((await kopiere(link)) === "kopiert") void message.success("Link kopiert.");
    else void message.warning("Kopieren ging nicht. Markiere den Link und kopiere ihn selbst.");
  }

  function machUngueltig(z: CodeZeile) {
    modal.confirm({
      title: `Code ${z.nummer} ungültig machen?`,
      content: "Mit diesem Code kann dann niemand mehr abstimmen. Das lässt sich nicht zurücknehmen.",
      okText: "Ungültig machen",
      cancelText: "Abbrechen",
      onOk: async () => {
        const r = await codeUngueltig(wahlId, z.nummer).catch(() => null);
        if (!r?.ok) { void message.warning(r?.fehler ?? "Das ging nicht. Bitte lade die Seite neu."); return; }
        router.refresh();
      },
    });
  }

  const zahl = Number(anzahl);
  const zahlGueltig = /^\d+$/.test(anzahl.trim()) && zahl >= 1 && zahl <= MAX_NACHLEGEN;
  const zahlFalsch = anzahl.trim() !== "" && !zahlGueltig;

  async function legeNach() {
    if (!zahlGueltig) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const r = await codesNachlegen(wahlId, zahl);
      if (!r.ok) { setFehler(r.fehler); return; }
      setNachlegen(false);
      setAnzahl("");
      void message.success(zahl === 1 ? "Ein weiterer Code ist da." : `${zahl} weitere Codes sind da.`);
      router.refresh();
    } catch {
      setFehler("Das ging nicht. Bitte lade die Seite neu.");
    } finally {
      setLaeuft(false);
    }
  }

  const spalten: TableColumnsType<CodeZeile> = [
    { key: "nummer", title: "Nr.", dataIndex: "nummer", width: 72, render: (n: number) => <span className={s.mono}>{n}</span> },
    {
      key: "link",
      title: "Link",
      width: 440,
      render: (_: unknown, z) => {
        if (!z.code) return <span className={s.neben}>—</span>;
        const link = codeLink(basis, z.code);
        return (
          <span className={s.linkzelle}>
            <span className={s.link}>{link}</span>
            <Button icon={<Icons8Ikone name="copy" groesse={16} />} data-rolle="code-kopieren" data-nummer={z.nummer}
              aria-label={`Link von Code ${z.nummer} kopieren`} onClick={() => void kopiereLink(link)}>
              Kopieren
            </Button>
          </span>
        );
      },
    },
    {
      key: "ausgegeben",
      title: "Ausgegeben",
      width: 130,
      render: (_: unknown, z) =>
        z.code ? (
          <span data-rolle="code-ausgegeben" data-nummer={z.nummer}>
            <Checkbox checked={ausgegeben.has(z.nummer)} onChange={(e) => setzeAusgegeben(z.nummer, e.target.checked)}
              aria-label={`Code ${z.nummer} ausgegeben`} />
          </span>
        ) : null,
    },
    { key: "zustand", title: "Zustand", width: 120, render: (_: unknown, z) => zustand(z) },
    {
      key: "aktion",
      title: "Aktion",
      width: 180,
      render: (_: unknown, z) =>
        !z.verbraucht && !z.ungueltig ? (
          <Button type="text" data-rolle="code-ungueltig" onClick={() => machUngueltig(z)}>Ungültig machen</Button>
        ) : null,
    },
  ];

  const frei = codes.filter((z) => z.code).length;
  return (
    <div>
      {/* Falle 16: die virtuelle Tabelle ist ein zweiter Scroller. `TabellenVollhoehe` misst ihre Körperhöhe und
          deckelt unter 768px die Seite, statt eine feste Höhe neben dem Dokument-Scroller zu setzen. */}
      <TabellenVollhoehe
        kopf={(
          <div className={s.reihe} style={{ justifyContent: "space-between", marginBlockEnd: 12 }}>
            <p className={s.neben}>
              {frei === 1 ? "1 Code ist frei." : `${frei} Codes sind frei.`} „Ausgegeben“ merkt sich nur dieser Browser.
            </p>
            {offen ? (
              <Button icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => { setFehler(null); setNachlegen(true); }}>
                Weitere Codes erzeugen
              </Button>
            ) : null}
          </div>
        )}
      >
        {(koerperHoehe) => (
          <Datentabelle<CodeZeile>
            aria-label="Wahlcodes"
            rowKey="nummer"
            columns={spalten}
            dataSource={codes}
            virtuell={koerperHoehe}
            locale={{ emptyText: "Noch keine Codes." }}
          />
        )}
      </TabellenVollhoehe>
      <Modal
        open={nachlegen}
        title="Weitere Codes erzeugen"
        onCancel={() => setNachlegen(false)}
        okText="Erzeugen"
        cancelText="Abbrechen"
        okButtonProps={{ disabled: !zahlGueltig, loading: laeuft }}
        onOk={() => void legeNach()}
      >
        <div className={s.feld}>
          <label className={s.feldTitel} htmlFor="codes-nachlegen">Wie viele kommen dazu?</label>
          <Input id="codes-nachlegen" type="number" inputMode="numeric" min={1} max={MAX_NACHLEGEN} value={anzahl}
            status={zahlFalsch ? "error" : undefined} aria-invalid={zahlFalsch || undefined}
            aria-describedby={zahlFalsch ? "codes-nachlegen-fehler" : undefined}
            onChange={(e) => setAnzahl(e.target.value)} />
          {zahlFalsch ? <span id="codes-nachlegen-fehler" className={s.feldFehler} role="alert">{`Gib eine Zahl von 1 bis ${MAX_NACHLEGEN} ein.`}</span> : null}
        </div>
        {fehler ? <Alert type="warning" showIcon title={fehler} /> : null}
      </Modal>
    </div>
  );
}
