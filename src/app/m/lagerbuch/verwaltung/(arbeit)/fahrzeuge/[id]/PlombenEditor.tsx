"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Flex, Form, Input, Modal, Select, type TableProps } from "antd";
import { aktionsSpalte, Kartentabelle, Zeilenaktionen } from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import {
  plombeAendern,
  plombeAnlegen,
  plombeLoeschen,
  pruefePlombeLoeschbar,
} from "../../../../_actions/plomben";
import { SCHRIFT } from "../../../../_lib/schrift";
import { Chip } from "../../../../_ui/Chip";
import { Ikone } from "../../../../_ui/ikonen";
import { LoeschDialog } from "../../../../_ui/LoeschDialog";

/**
 * Plomben einer Einheit — IDA-222, als Liste seit IDA-429.
 *
 * Die Verwaltung legt fest, WELCHER Behaelter verplombt wird und welches Fach
 * er abdeckt. Die Nummer setzt der Vollcheck; hier steht nur, ob und wann.
 *
 * IDA-429: vorher stand je Plombe eine offene Fachwahl, ein Schalter und zwei
 * Marken untereinander, das Anlegeformular hing ohne Abstand darunter. Jetzt
 * ist es eine `Kartentabelle` wie jede Datensatzliste der Verwaltung: Name,
 * EIN Status, Fach als Text, die Aktionen im Menue (`Zeilenaktionen`).
 * Anlegen und Bearbeiten teilen sich einen Dialog.
 *
 * ⚠️ `gesetzt` KOMMT ALS FERTIGER TEXT, nicht als `Date`: ein `Date` reist
 * klaglos ueber die RSC-Grenze und formatierte hier in der Zone des Geraets.
 */
export type PlombeVerwaltungZeile = {
  id: string;
  bezeichnung: string;
  fachLabel: string | null;
  aktiv: boolean;
  /** „gesetzt am …: Nummer" oder `null` = steht nicht. */
  gesetzt: string | null;
};

const FEHLER = "Plombe konnte nicht gespeichert werden.";
const PRUEF_FEHLER = "Löschbarkeit konnte nicht geprüft werden.";
const LOESCH_FEHLER = "Plombe konnte nicht gelöscht werden.";
const STILLLEGE_FEHLER = "Plombe konnte nicht stillgelegt werden.";

/**
 * Fachwahl als Combo-Feld: tippen filtert, die Liste ist so breit wie der
 * längste Fachname (nie schmaler als das Feld) — sonst stand
 * „Kindernotfallrucksac…" da. Genau ein Fach je Plombe.
 */
const FACHWAHL = {
  showSearch: { optionFilterProp: "label" },
  popupMatchSelectWidth: false,
} as const;

type PlombeWerte = { bezeichnung?: string; fachLabel?: string };

/**
 * Anlegen (`zeile` fehlt) und Bearbeiten in einem Dialog.
 *
 * ⚠️ WER DAS FACH AENDERT, OEFFNET DIE PLOMBE (`_actions/plomben.ts`). Der
 * Dialog nennt die Folge, sobald das Fach einer stehenden Plombe ein anderes
 * wird — vorher war es ein Klick in eine Auswahlliste, und die Nummer war weg.
 * Ein neuer Name laesst sie zu: der Behaelter ist derselbe.
 */
function PlombeDialog({
  lagerortId,
  zeile,
  faecher,
  onSchliessen,
}: {
  lagerortId: string;
  zeile?: PlombeVerwaltungZeile;
  faecher: string[];
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<PlombeWerte>();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const router = useRouter();
  const fach = Form.useWatch("fachLabel", form);

  const fachOptionen = faecher.map((f) => ({ value: f, label: f }));
  const oeffnet = zeile !== undefined && zeile.aktiv && zeile.gesetzt !== null
    && (fach ?? null) !== zeile.fachLabel;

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
    const fachLabel = werte.fachLabel ?? null;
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
      title={zeile ? "Plombe bearbeiten" : "Plombe hinzufügen"}
      okText={zeile ? "Speichern" : "Hinzufügen"}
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
          rules={[{ required: true, whitespace: true, message: "Behälter angeben." }]}
        >
          <Input
            aria-label="Behälter"
            placeholder="z. B. Medizinkoffer"
            autoComplete="off"
            maxLength={120}
          />
        </Form.Item>
        <Form.Item name="fachLabel" label="Fach, das sie abdeckt">
          <Select<string>
            {...FACHWAHL}
            allowClear
            aria-label="Fach, das sie abdeckt"
            placeholder="Kein Fach"
            options={fachOptionen}
          />
        </Form.Item>
      </Form>
      {oeffnet ? (
        <Alert
          type="info"
          showIcon={false}
          title="Mit einem anderen Fach gilt die Plombe als nicht gesetzt."
          data-rolle="plombe-oeffnet"
        />
      ) : null}
      {fehler ? (
        <div style={{ marginBlockStart: SPACE.sm }}>
          <Alert type="warning" showIcon={false} title={fehler} />
        </div>
      ) : null}
    </Modal>
  );
}

/** Bearbeiten, Stilllegen/Wieder aufnehmen und Löschen einer Plombe. */
function PlombeAktionen({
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
        setFehler("Status konnte nicht geändert werden.");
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

function Status({ zeile }: { zeile: PlombeVerwaltungZeile }) {
  if (!zeile.aktiv) return <Chip ton="grau">stillgelegt</Chip>;
  if (zeile.gesetzt) return <Chip ton="ok">{zeile.gesetzt}</Chip>;
  return <Chip ton="gelb">nicht gesetzt</Chip>;
}

function spalten(
  lagerortId: string,
  faecher: string[],
): NonNullable<TableProps<PlombeVerwaltungZeile>["columns"]> {
  return [
    {
      title: "Plombe",
      key: "bezeichnung",
      dataIndex: "bezeichnung",
      render: (wert: string) => <strong>{wert}</strong>,
    },
    {
      title: "Status",
      key: "status",
      render: (_: unknown, zeile) => <Status zeile={zeile} />,
    },
    {
      title: "Fach",
      key: "fach",
      dataIndex: "fachLabel",
      render: (wert: string | null) => wert ?? <span style={SCHRIFT.neben}>kein Fach</span>,
    },
    aktionsSpalte<PlombeVerwaltungZeile>((zeile) => (
      <PlombeAktionen lagerortId={lagerortId} zeile={zeile} faecher={faecher} />
    )),
  ];
}

export function PlombenEditor({
  lagerortId,
  plomben,
  faecher,
}: {
  lagerortId: string;
  plomben: PlombeVerwaltungZeile[];
  /** Die Faecher der Soll-Bestueckung — nur sie kann eine Plombe abdecken. */
  faecher: string[];
}) {
  const [anlegenOffen, setAnlegenOffen] = useState(false);
  const spaltenliste = useMemo(() => spalten(lagerortId, faecher), [lagerortId, faecher]);

  return (
    <div style={{ display: "grid", gap: SPACE.md }} data-rolle="plomben-editor">
      <Flex gap={SPACE.sm} wrap align="center">
        <Button
          type="primary"
          icon={<Ikone name="plus" groesse={16} />}
          onClick={() => setAnlegenOffen(true)}
        >
          Plombe hinzufügen
        </Button>
      </Flex>
      {/*
        IDA-232: der Leerzustand nennt nur den Zustand. Erklärende Absätze
        stehen seit der Bereinigung der Oberfläche nirgends mehr.
      */}
      <Kartentabelle<PlombeVerwaltungZeile>
        rowKey="id"
        aria-label="Plomben"
        dataSource={plomben}
        leer={{ nichts: "Noch keine Plombe angelegt." }}
        columns={spaltenliste}
        karte={{ titel: "bezeichnung", unterTitel: ["status"] }}
      />
      {anlegenOffen ? (
        <PlombeDialog
          lagerortId={lagerortId}
          faecher={faecher}
          onSchliessen={() => setAnlegenOffen(false)}
        />
      ) : null}
    </div>
  );
}
