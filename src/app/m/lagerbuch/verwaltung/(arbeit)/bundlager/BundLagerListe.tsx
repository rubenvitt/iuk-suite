"use client";

/**
 * IDA-450 — die Client-Insel der Seite „Verwaltung → Bund-Lager".
 *
 * Spalten und Dialoge leben hier (Falle 9); `page.tsx` reicht nur serialisierbare Zeilen herein.
 * Kein `size` an Bedienelementen (Falle 4), Fehler als `type="warning"` (Falle 3).
 */

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Flex, Form, Input, InputNumber, Modal, Radio, Select, type TableProps } from "antd";
import { EBENE_MAX } from "../../../_lib/domain/lagerplatz";
import {
  aktionsSpalte, Kartentabelle, nachText, nachZahl, useEntprellt, Zeilenaktionen,
} from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import { lagerArtikelSpeichern, zwischenLagernUmbuchen } from "../../../_actions/lager";
import type { LagerId } from "../../../_lib/konstanten";
import { SCHRIFT } from "../../../_lib/schrift";
import { falte } from "../../../_lib/suche";
import { Chip } from "../../../_ui/Chip";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { Trefferanzeige } from "../../../_ui/Trefferanzeige";
import s from "../../../_ui/verwaltung.module.css";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

export type BundLagerZeile = {
  id: string;
  name: string;
  einheit: string;
  kategorie: string | null;
  fach: string;
  mindestbestand: number;
  bestand: number;
  /** Bestand desselben Artikels im Handlager — für die Entscheidung, ob Umbuchen lohnt. */
  handlagerBestand: number;
  unterMindest: boolean;
  /** IDA-476 — Stammplatz und Nachfüllplatz in diesem Lager. */
  schrankId: string | null;
  ebene: number | null;
  nachfuellSchrankId: string | null;
  nachfuellEbene: number | null;
  nachfuellFach: string | null;
  /** Der Stammplatz als Wörter („Regal 1, Ebene 2, Fach A“), leer = keiner. */
  platz: string;
};

/** `schraenke`: die als Platz wählbaren Schränke (IDA-476). */
type Lager = { id: LagerId; name: string; schraenke?: { id: string; name: string }[] };

/** Suche über Artikelname, Kategorie und Fach. */
export function sucheTrifftBund(z: BundLagerZeile, begriff: string): boolean {
  const suche = falte(begriff.trim());
  return suche === "" || falte(`${z.name} ${z.kategorie ?? ""} ${z.platz}`).includes(suche);
}

type PflegeWerte = {
  fach: string; mindestbestand: number;
  schrankId?: string | null; ebene?: number | null;
  nachfuellSchrankId?: string | null; nachfuellEbene?: number | null; nachfuellFach?: string;
};

function Bearbeiten({ zeile, lager, onSchliessen }: {
  zeile: BundLagerZeile; lager: Lager; onSchliessen: () => void;
}) {
  const [form] = Form.useForm<PflegeWerte>();
  const schrankOptionen = (lager.schraenke ?? []).map((o) => ({ value: o.id, label: o.name }));
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const router = useRouter();

  function speichern(werte: PflegeWerte): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    start(async () => {
      try {
        const ergebnis = await lagerArtikelSpeichern({
          lagerId: lager.id, artikelId: zeile.id, fach: werte.fach ?? "",
          mindestbestand: werte.mindestbestand ?? 0,
          schrankId: werte.schrankId ?? null, ebene: werte.ebene ?? null,
          nachfuellSchrankId: werte.nachfuellSchrankId ?? null, nachfuellEbene: werte.nachfuellEbene ?? null,
          nachfuellFach: werte.nachfuellFach ?? null,
        });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        onSchliessen();
        router.refresh();
      } catch {
        setFehler("Das Speichern hat nicht geklappt. Versuch es bitte noch einmal.");
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  return (
    <Modal
      open
      title={`${zeile.name} im ${lager.name}`}
      okText="Speichern"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      closable={!laeuft}
      keyboard={!laeuft}
      mask={{ closable: !laeuft }}
      onCancel={() => { if (!laeuftRef.current) onSchliessen(); }}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form<PflegeWerte>
        form={form}
        layout="vertical"
        disabled={laeuft}
        onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
        onFinish={speichern}
        initialValues={{
          fach: zeile.fach, mindestbestand: zeile.mindestbestand,
          schrankId: zeile.schrankId, ebene: zeile.ebene,
          nachfuellSchrankId: zeile.nachfuellSchrankId, nachfuellEbene: zeile.nachfuellEbene,
          nachfuellFach: zeile.nachfuellFach ?? "",
        }}
        data-rolle="bund-bearbeiten"
      >
        <Form.Item name="fach" label="Fach">
          <Input aria-label="Fach" autoComplete="off" maxLength={60} />
        </Form.Item>
        <Form.Item name="schrankId" label="Schrank">
          <Select aria-label="Schrank" allowClear placeholder="keiner" options={schrankOptionen} />
        </Form.Item>
        <Form.Item name="ebene" label="Ebene">
          <InputNumber aria-label="Ebene" min={1} max={EBENE_MAX} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="mindestbestand" label={`Mindestmenge (${zeile.einheit})`}>
          <InputNumber aria-label="Mindestmenge" min={0} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="nachfuellSchrankId" label="Nachfüllplatz: Schrank">
          <Select aria-label="Nachfüllplatz Schrank" allowClear placeholder="keiner" options={schrankOptionen} />
        </Form.Item>
        <Form.Item name="nachfuellEbene" label="Nachfüllplatz: Ebene">
          <InputNumber aria-label="Nachfüllplatz Ebene" min={1} max={EBENE_MAX} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="nachfuellFach"
          label="Nachfüllplatz: Fach"
          normalize={(wert?: string) => wert?.toUpperCase() ?? ""}
        >
          <Input aria-label="Nachfüllplatz Fach" autoComplete="off" maxLength={60} />
        </Form.Item>
      </Form>
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Modal>
  );
}

type UmbuchWerte = { richtung: "hin" | "zurueck"; menge: number; begruendung: string };

function Umbuchen({ zeile, lager, handlager, onSchliessen }: {
  zeile: BundLagerZeile; lager: Lager; handlager: Lager; onSchliessen: () => void;
}) {
  const [form] = Form.useForm<UmbuchWerte>();
  const richtung = Form.useWatch("richtung", form) ?? "hin";
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const router = useRouter();
  const verfuegbar = richtung === "hin" ? zeile.handlagerBestand : zeile.bestand;

  function buchen(werte: UmbuchWerte): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    const [von, nach] = werte.richtung === "hin" ? [handlager, lager] : [lager, handlager];
    start(async () => {
      try {
        const ergebnis = await zwischenLagernUmbuchen({
          artikelId: zeile.id, vonLagerId: von.id, nachLagerId: nach.id,
          menge: werte.menge, begruendung: werte.begruendung,
        });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }
        onSchliessen();
        router.refresh();
      } catch {
        setFehler("Das Umbuchen hat nicht geklappt. Versuch es bitte noch einmal.");
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  return (
    <Modal
      open
      title={`${zeile.name} umbuchen`}
      okText="Umbuchen"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      closable={!laeuft}
      keyboard={!laeuft}
      mask={{ closable: !laeuft }}
      onCancel={() => { if (!laeuftRef.current) onSchliessen(); }}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={SCHRIFT.neben}>
        Nur für Ausnahmen. Die Begründung steht im Journal. Was ankommt, liegt im Ziel-Lager
        zunächst ohne Schrank.
      </p>
      <Form<UmbuchWerte>
        form={form}
        layout="vertical"
        disabled={laeuft}
        onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
        onFinish={buchen}
        initialValues={{ richtung: "hin", menge: 1, begruendung: "" }}
        data-rolle="bund-umbuchen"
      >
        <Form.Item name="richtung" label="Richtung">
          <Radio.Group
            options={[
              { value: "hin", label: `${handlager.name} → ${lager.name}` },
              { value: "zurueck", label: `${lager.name} → ${handlager.name}` },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="menge"
          label={`Menge (${zeile.einheit}, da: ${verfuegbar})`}
          rules={[{ required: true, message: "Die Menge fehlt." }]}
        >
          <InputNumber aria-label="Menge" min={1} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="begruendung"
          label="Begründung"
          rules={[{ required: true, whitespace: true, min: 5, message: "Begründe kurz, warum umgebucht wird (mindestens 5 Zeichen)." }]}
        >
          <Input.TextArea aria-label="Begründung" rows={3} maxLength={500} />
        </Form.Item>
      </Form>
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Modal>
  );
}

function ZeilenAktionen({ zeile, lager, handlager }: {
  zeile: BundLagerZeile; lager: Lager; handlager: Lager;
}) {
  const [offen, setOffen] = useState<"bearbeiten" | "umbuchen" | null>(null);
  return (
    <>
      <Zeilenaktionen
        name={zeile.name}
        laeuft={false}
        aktionen={[
          { key: "bearbeiten", label: "Platz und Mindestmenge", onClick: () => setOffen("bearbeiten") },
          { key: "umbuchen", label: "Umbuchen", onClick: () => setOffen("umbuchen") },
        ]}
      />
      {offen === "bearbeiten" ? (
        <Bearbeiten zeile={zeile} lager={lager} onSchliessen={() => setOffen(null)} />
      ) : null}
      {offen === "umbuchen" ? (
        <Umbuchen zeile={zeile} lager={lager} handlager={handlager} onSchliessen={() => setOffen(null)} />
      ) : null}
    </>
  );
}

export function BundLagerListe({ zeilen, lager, handlager }: {
  zeilen: BundLagerZeile[];
  lager: Lager;
  handlager: Lager;
}) {
  const [suche, setSuche] = useState("");
  const sucheNachlauf = useEntprellt(suche);
  const gefiltert = useMemo(
    () => zeilen.filter((z) => sucheTrifftBund(z, sucheNachlauf)),
    [zeilen, sucheNachlauf],
  );

  const spalten: TableProps<BundLagerZeile>["columns"] = [
    {
      title: "Artikel",
      dataIndex: "name",
      key: "name",
      sorter: nachText<BundLagerZeile>((z) => z.name),
      defaultSortOrder: "ascend",
      render: (name: string) => <span style={{ fontWeight: 600 }}>{name}</span>,
    },
    {
      title: "Platz",
      dataIndex: "platz",
      key: "fach",
      sorter: nachText<BundLagerZeile>((z) => z.platz),
      render: (platz: string) => platz
        ? <span className={s.fach}>{platz}</span>
        : <span style={SCHRIFT.neben}>—</span>,
    },
    {
      title: "Bestand / Min.",
      dataIndex: "bestand",
      key: "bestand",
      sorter: nachZahl<BundLagerZeile>((z) => z.bestand),
      render: (bestand: number, z) => (
        <Flex gap={SPACE.sm} align="center" wrap>
          <span style={SCHRIFT.neben}>{bestand} / min. {z.mindestbestand}</span>
          {z.unterMindest ? <Chip ton="gelb">unter Mindestmenge</Chip> : null}
        </Flex>
      ),
    },
    {
      title: handlager.name,
      dataIndex: "handlagerBestand",
      key: "handlager",
      align: "right",
      sorter: nachZahl<BundLagerZeile>((z) => z.handlagerBestand),
      render: (n: number) => <span style={SCHRIFT.neben}>{n}</span>,
    },
    aktionsSpalte<BundLagerZeile>((z) => <ZeilenAktionen zeile={z} lager={lager} handlager={handlager} />),
  ];

  return (
    <>
      <Flex gap={SPACE.md} wrap align="center" style={{ marginBlockEnd: SPACE.md }}>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel oder Fach suchen…" />
        <Trefferanzeige gezeigt={gefiltert.length} gesamt={zeilen.length} />
      </Flex>
      <Kartentabelle<BundLagerZeile>
        rowKey="id"
        aria-label={lager.name}
        dataSource={gefiltert}
        leer={{
          nichts: "Noch keine Artikel",
          figur: "lagerbuch",
          gefiltert: "Kein Artikel passt zur Suche.",
          aktiv: sucheNachlauf.trim() !== "",
        }}
        columns={spalten}
        karte={{ titel: "name" }}
      />
    </>
  );
}
