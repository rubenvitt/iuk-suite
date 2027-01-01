"use client";

/**
 * DRK-297, Aufgabe 9 — die Client-Insel der Seite „Verwaltung → Lagerorte".
 *
 * ⚠️ DIE SPALTEN LEBEN HIER UND NICHT IN DER SERVER COMPONENT (Falle 9): ein
 * `columns[].render`, das in `page.tsx` entstuende, waere eine gewoehnliche
 * Funktion und liesse sich nicht ueber die RSC-Grenze reichen. `page.tsx`
 * reicht ausschliesslich das serialisierbare `LagerortZeile[]` herein.
 *
 * `size` steht an KEINEM Bedienelement (Falle 4) — die Bediendichte 44px kommt
 * aus dem Theme.
 */

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Form, Input, Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { setSchrankAktiv, updateSchrank } from "../../../_actions/lagerorte";
import { loescheElement, pruefeLoeschbar } from "../../../_actions/loeschen";
import type { LagerId } from "../../../_lib/konstanten";
import s from "../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { WeitereTaten } from "../../../_ui/fachblatt/WeitereTaten";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";
import { LoeschDialog } from "../../../_ui/LoeschDialog";
import { useTat, type Tat } from "../../../_ui/useTat";
import { NeuSchrank } from "./NeuSchrank";
import { leereFormFehler, type SchrankWerte } from "./schrankWerte";

export type LagerortZeile = {
  id: string;
  name: string;
  zugangshinweis: string | null;
  sortierung: number;
  aktiv: boolean;
  bestandsposten: number;
};

/**
 * Das Bearbeiten-Formular — eigenes Modal statt Wiederverwendung von
 * `NeuSchrank`: die Werte kommen aus der Zeile (nicht aus einem leeren
 * Formular), und die Aktion ist `updateSchrank`, nicht `createSchrank`.
 */
function SchrankBearbeiten({
  zeile,
  onSchliessen,
}: {
  zeile: LagerortZeile;
  onSchliessen: () => void;
}) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const [form] = Form.useForm<SchrankWerte>();
  const router = useRouter();

  function schliessen(): void {
    if (laeuftRef.current) return;
    setFehler(null);
    onSchliessen();
  }

  function speichern(werte: SchrankWerte): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    form.setFields(leereFormFehler());

    start(async () => {
      try {
        const ergebnis = await updateSchrank({ id: zeile.id, sortierung: zeile.sortierung, ...werte });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }

        setFehler(null);
        onSchliessen();
        router.refresh();
      } catch {
        setFehler("Der Schrank konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  return (
    <Modal
      open
      title="Schrank bearbeiten"
      okText="Speichern"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      closable={!laeuft}
      keyboard={!laeuft}
      mask={{ closable: !laeuft }}
      onCancel={schliessen}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form<SchrankWerte>
        form={form}
        layout="vertical"
        disabled={laeuft}
        onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
        onFinish={speichern}
        initialValues={{
          name: zeile.name,
          zugangshinweis: zeile.zugangshinweis ?? undefined,
        }}
        data-rolle="schrank-bearbeiten"
      >
        <Form.Item
          name="name"
          label="Name"
          rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}
        >
          <Input aria-label="Name" autoComplete="off" />
        </Form.Item>
        <Form.Item name="zugangshinweis" label="Zugangshinweis">
          <Input aria-label="Zugangshinweis" autoComplete="off" />
        </Form.Item>
      </Form>
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Modal>
  );
}

const PRUEF_FEHLER = "Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal.";
const LOESCH_FEHLER = "Der Schrank konnte nicht gelöscht werden. Versuch es bitte noch einmal.";
const STILLLEGE_FEHLER = "Der Schrank konnte nicht stillgelegt werden. Versuch es bitte noch einmal.";

/** Bearbeiten, Status und Loeschen einer Zeile. Stilllegen nimmt keinen
 *  Bestand weg (`_actions/lagerorte.ts`) — deshalb ohne Rueckfrage, wie ein
 *  einfacher Statuswechsel. Loeschen dagegen fragt zurueck: derselbe
 *  `LoeschDialog` wie an Fahrzeug, Artikel, Geraet, BZ-Geraet und O₂-Flasche. */
function SchrankAktionen({ zeile, tat }: { zeile: LagerortZeile; tat: Tat }) {
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const router = useRouter();

  function statusUmschalten(): void {
    const setze = (aktiv: boolean) => () => setSchrankAktiv({ id: zeile.id, aktiv });
    tat.tue(setze(!zeile.aktiv), zeile.aktiv ? `${zeile.name} ist stillgelegt` : `${zeile.name} ist wieder da`, () => setze(zeile.aktiv));
  }

  async function loeschen(): Promise<void> {
    try {
      const ergebnis = await loescheElement("lagerort", zeile.id);
      if (!ergebnis.ok) throw new Error(LOESCH_FEHLER);
    } catch {
      throw new Error(LOESCH_FEHLER);
    }
    router.refresh();
  }

  async function stilllegen(): Promise<void> {
    try {
      const ergebnis = await setSchrankAktiv({ id: zeile.id, aktiv: false });
      if (!ergebnis.ok) throw new Error(STILLLEGE_FEHLER);
    } catch {
      throw new Error(STILLLEGE_FEHLER);
    }
    router.refresh();
  }

  return (
    <>
      {/*
       * IDA-393: die drei Aktionen liegen in EINEM Menü (`Zeilenaktionen`) — „Bearbeiten",
       * „Stilllegen" und „Löschen" nebeneinander waren 398px breit.
       *
       * DER LÖSCHEINTRAG STEHT IMMER DA, AUCH WO NICHT GELOESCHT WERDEN KANN
       * (DRK-349, offene Frage 1). Ihn nur an leeren Schraenken zu zeigen
       * hiesse, ihn an der Spalte „Posten" aufzuhaengen — und die zaehlt
       * etwas anderes als die Pruefung: Posten sind Chargen mit Rest > 0,
       * abgelehnt wird aber auch wegen Soll-Positionen, Checks, Geraeten,
       * BZ-Geraeten, O₂-Flaschen, Zugangs-Codes und Kindern. Mit dem Dialog
       * bekommt die verwaltende Person stattdessen den Grund IN WORTEN und
       * gleich daneben den zweiten Ausgang „Stilllegen".
       */}
      <WeitereTaten
        name={`Aktionen für ${zeile.name}`}
        punkte={[
          { key: "status", text: zeile.aktiv ? "Stilllegen" : "Wieder aufnehmen", onClick: statusUmschalten },
          { key: "loeschen", text: "Löschen", rot: true, onClick: () => setLoeschenOffen(true) },
        ]}
      />
      <LoeschDialog
        offen={loeschenOffen}
        name={zeile.name}
        typLabel="Schrank"
        deaktivierenLabel="Stilllegen"
        pruefen={async () => {
          try {
            const ergebnis = await pruefeLoeschbar("lagerort", zeile.id);
            if (ergebnis.ok) return ergebnis.wert;
          } catch {
            // Der feste, nicht loeschbare Zustand folgt direkt darunter.
          }
          return { loeschbar: false, grund: PRUEF_FEHLER, kannDeaktivieren: false };
        }}
        onLoeschen={loeschen}
        // Einem bereits stillgelegten Schrank denselben Ausgang noch einmal
        // anzubieten waere ein Knopf, der nichts aendert.
        onDeaktivieren={zeile.aktiv ? stilllegen : undefined}
        onSchliessen={() => setLoeschenOffen(false)}
      />
      {/*
       * DIE MELDUNG STEHT IN DER ZEILE, NICHT IN EINEM DIALOG: der Statusknopf
       * hat keinen — ein Fehler nach dem Klick braucht trotzdem eine Stelle, an
       * der die verwaltende Person ihn tatsaechlich sieht, und das ist direkt
       * unter dem Knopf, den sie gerade gedrueckt hat, nicht irgendwo global
       * ausserhalb der Tabelle. Denselben Aufbau (kein `type="error"`, Falle 3:
       * `colorError === colorPrimary`) nutzt `SchrankBearbeiten` oben in
       * dieser Datei.
       */}
    </>
  );
}

export function LagerorteListe({ zeilen, lagerId }: {
  zeilen: LagerortZeile[];
  lagerId?: LagerId;
}) {
  const tat = useTat();
  const [bearbeiten, setBearbeiten] = useState<LagerortZeile | null>(null);
  const reihe = [...zeilen].sort((a, b) => a.sortierung - b.sortierung || a.name.localeCompare(b.name, "de"));

  /** Die Reihenfolge ist die Greiffolge: zwei Nachbarn tauschen, dabei gleiche Zahlen auflösen. */
  function ruecke(von: number, nach: number): void {
    const neu = [...reihe];
    [neu[von], neu[nach]] = [neu[nach]!, neu[von]!];
    const geaendert = neu.map((z, i) => ({ ...z, platz: (i + 1) * 10 })).filter((z) => z.platz !== z.sortierung);
    tat.tue(async () => {
      for (const z of geaendert) {
        const r = await updateSchrank({ id: z.id, name: z.name, zugangshinweis: z.zugangshinweis ?? undefined, sortierung: z.platz });
        if (!r.ok) return r;
      }
      return { ok: true };
    }, "Reihenfolge geändert");
  }

  return (
    <>
      <Leiste><Taten><NeuSchrank sortierung={Math.max(0, ...zeilen.map((z) => z.sortierung)) + 10} {...(lagerId ? { lagerId } : {})} /></Taten></Leiste>
      {reihe.length === 0 ? <Nichts>Noch keine Schränke</Nichts> : (
        <Gruppe>
          {reihe.map((z, i) => (
            <Zeile
              key={z.id} id={z.id} name={z.name} eng neben={[z.bestandsposten === 0 ? "leer" : `${z.bestandsposten} Posten`, z.aktiv ? null : "stillgelegt"].filter(Boolean).join(", ")} offen={z.zugangshinweis}
              onOeffnen={() => setBearbeiten(z)}
            >
              <span className={s.pfeile}>
                <button type="button" className={s.rund} disabled={tat.laeuft || i === 0} aria-label={`${z.name} nach oben`} onClick={() => ruecke(i, i - 1)}><Icons8Ikone name="arrow-up" groesse={18} /></button>
                <button type="button" className={s.rund} disabled={tat.laeuft || i === reihe.length - 1} aria-label={`${z.name} nach unten`} onClick={() => ruecke(i, i + 1)}><Icons8Ikone name="arrow-down" groesse={18} /></button>
              </span>
              <SchrankAktionen zeile={z} tat={tat} />
            </Zeile>
          ))}
        </Gruppe>
      )}
      {bearbeiten ? <SchrankBearbeiten zeile={bearbeiten} onSchliessen={() => setBearbeiten(null)} /> : null}
      {tat.leiste}
    </>
  );
}
