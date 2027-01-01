"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Form, Input, Modal, Select } from "antd";
import { Zeilenaktionen } from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import {
  plombeAendern,
  plombeAnlegen,
  plombeLoeschen,
  pruefePlombeLoeschbar,
} from "../../../../_actions/plomben";
import { LoeschDialog } from "../../../../_ui/LoeschDialog";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

/**
 * Plomben einer Einheit — IDA-222. Sie stehen im Fach, in dem der Behaelter liegt
 * (`_ui/fachblatt/FachInhalt.tsx`); hier liegen der Dialog und das Aktionsmenue dazu.
 *
 * Die Verwaltung legt fest, WELCHER Behaelter verplombt wird und in welchem
 * Fach er liegt (IDA-457). Die Nummer setzt der Check.
 */
export type PlombeVerwaltungZeile = {
  id: string;
  bezeichnung: string;
  fachLabel: string | null;
  aktiv: boolean;
};

const FEHLER = "Die Plombe konnte nicht gespeichert werden. Versuch es bitte noch einmal.";
const PRUEF_FEHLER = "Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal.";
const LOESCH_FEHLER = "Die Plombe konnte nicht gelöscht werden. Versuch es bitte noch einmal.";
const STILLLEGE_FEHLER = "Die Plombe konnte nicht stillgelegt werden. Versuch es bitte noch einmal.";

/**
 * Fachwahl als Combo-Feld: tippen filtert, die Liste ist so breit wie der
 * längste Fachname (nie schmaler als das Feld) — sonst stand
 * „Kindernotfallrucksac…" da. Genau ein Fach je Plombe.
 */
const FACHWAHL = {
  popupMatchSelectWidth: false,
} as const;

type PlombeWerte = { bezeichnung?: string; fachLabel?: string };

/**
 * Anlegen (`zeile` fehlt) und Bearbeiten in einem Dialog.
 *
 * IDA-457: EIN ANDERES FACH LAESST DIE PLOMBE STEHEN. Bis dahin oeffnete der
 * Fachwechsel sie, weil sie ihr Fach bezeugte, und der Dialog nannte die Folge.
 * Seitdem sagt das Fach nur, wo der Behaelter liegt; die Nummer bleibt, wie bei
 * einem neuen Namen: der Behaelter ist derselbe.
 */
export function PlombeDialog({
  lagerortId,
  zeile,
  faecher,
  fach,
  onSchliessen,
}: {
  lagerortId: string;
  zeile?: PlombeVerwaltungZeile;
  faecher: string[];
  /** Neu in genau diesem Fach: die Fachwahl entfaellt. */
  fach?: string;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<PlombeWerte>();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const router = useRouter();

  const fachOptionen = faecher.map((f) => ({ value: f, label: f }));

  function schliessen(): void {
    if (laeuftRef.current) return;
    setFehler(null);
    onSchliessen();
  }

  function speichern(werte: PlombeWerte): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    const bezeichnung = (werte.bezeichnung ?? "").trim();
    const fachLabel = fach ?? werte.fachLabel ?? null;
    start(async () => {
      try {
        const r = zeile
          ? await plombeAendern({
            id: zeile.id,
            lagerortId,
            ...(bezeichnung !== zeile.bezeichnung ? { bezeichnung } : {}),
            ...(fachLabel !== zeile.fachLabel ? { fachLabel } : {}),
          })
          : await plombeAnlegen({ lagerortId, bezeichnung, fachLabel });
        if (!r.ok) {
          markiereFelder(form, r.feldFehler);
          setFehler(r.fehler ?? FEHLER);
          return;
        }
        onSchliessen();
        router.refresh();
      } catch {
        setFehler(FEHLER);
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  return (
    <Modal
      open
      title={zeile ? "Plombe bearbeiten" : "Plombe anlegen"}
      okText={zeile ? "Speichern" : "Anlegen"}
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      closable={!laeuft}
      keyboard={!laeuft}
      mask={{ closable: !laeuft }}
      onCancel={schliessen}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form<PlombeWerte>
        form={form}
        layout="vertical"
        disabled={laeuft}
        onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
        onFinish={speichern}
        initialValues={{
          bezeichnung: zeile?.bezeichnung,
          fachLabel: zeile?.fachLabel ?? undefined,
        }}
        data-rolle="plombe-dialog"
      >
        <Form.Item
          name="bezeichnung"
          label="Behälter"
          rules={[{ required: true, whitespace: true, message: "Der Behälter fehlt." }]}
        >
          <Input
            aria-label="Behälter"
            placeholder="z. B. Medizinkoffer"
            autoComplete="off"
            maxLength={120}
          />
        </Form.Item>
        {fach === undefined ? (
          <Form.Item name="fachLabel" label="Fach">
            <Select<string>
              {...FACHWAHL}
              allowClear
              aria-label="Fach"
              placeholder="Kein Fach"
              options={fachOptionen}
            />
          </Form.Item>
        ) : null}
      </Form>
      {fehler ? (
        <div style={{ marginBlockStart: SPACE.sm }}>
          <Alert type="warning" showIcon={false} title={fehler} />
        </div>
      ) : null}
    </Modal>
  );
}

/** Bearbeiten, Stilllegen/Wieder aufnehmen und Löschen einer Plombe. */
export function PlombeAktionen({
  lagerortId,
  zeile,
  faecher,
}: {
  lagerortId: string;
  zeile: PlombeVerwaltungZeile;
  faecher: string[];
}) {
  const [bearbeitenOffen, setBearbeitenOffen] = useState(false);
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const router = useRouter();

  function statusUmschalten(): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    start(async () => {
      try {
        const r = await plombeAendern({ id: zeile.id, lagerortId, aktiv: !zeile.aktiv });
        if (!r.ok) {
          setFehler(r.fehler ?? FEHLER);
          return;
        }
        router.refresh();
      } catch {
        setFehler("Der Status konnte nicht geändert werden. Versuch es bitte noch einmal.");
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  // `LoeschDialog` erkennt einen Fehlschlag nur am Wurf (siehe `LagerorteListe`).
  async function loeschen(): Promise<void> {
    try {
      const r = await plombeLoeschen({ id: zeile.id, lagerortId });
      if (!r.ok) throw new Error(LOESCH_FEHLER);
    } catch {
      throw new Error(LOESCH_FEHLER);
    }
    router.refresh();
  }

  async function stilllegen(): Promise<void> {
    try {
      const r = await plombeAendern({ id: zeile.id, lagerortId, aktiv: false });
      if (!r.ok) throw new Error(STILLLEGE_FEHLER);
    } catch {
      throw new Error(STILLLEGE_FEHLER);
    }
    router.refresh();
  }

  return (
    <>
      <Zeilenaktionen
        name={zeile.bezeichnung}
        laeuft={laeuft}
        aktionen={[
          { key: "bearbeiten", label: "Bearbeiten", onClick: () => setBearbeitenOffen(true) },
          {
            key: "status",
            label: zeile.aktiv ? "Stilllegen" : "Wieder aufnehmen",
            onClick: statusUmschalten,
          },
          { key: "loeschen", label: "Löschen", danger: true, onClick: () => setLoeschenOffen(true) },
        ]}
      />
      <LoeschDialog
        offen={loeschenOffen}
        name={zeile.bezeichnung}
        typLabel="Plombe"
        deaktivierenLabel="Stilllegen"
        pruefen={async () => {
          try {
            const r = await pruefePlombeLoeschbar({ id: zeile.id, lagerortId });
            if (r.ok) return r.wert;
          } catch {
            // Der feste, nicht loeschbare Zustand folgt direkt darunter.
          }
          return { loeschbar: false, grund: PRUEF_FEHLER, kannDeaktivieren: false };
        }}
        onLoeschen={loeschen}
        onDeaktivieren={zeile.aktiv ? stilllegen : undefined}
        onSchliessen={() => setLoeschenOffen(false)}
      />
      {fehler ? (
        <div style={{ marginBlockStart: SPACE.sm }}>
          <Alert type="warning" showIcon={false} title={fehler} />
        </div>
      ) : null}
      {bearbeitenOffen ? (
        <PlombeDialog
          lagerortId={lagerortId}
          zeile={zeile}
          faecher={faecher}
          onSchliessen={() => setBearbeitenOffen(false)}
        />
      ) : null}
    </>
  );
}
