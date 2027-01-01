"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Flex, Form, Input, InputNumber, Modal, Popconfirm, Radio, type TableProps } from "antd";
import { useRouter } from "next/navigation";
import { Kartentabelle } from "@/core/tabelle";
import { SPACE } from "@/core/theme/tokens";
import { faecherOrdnen, fachLoeschen, fachSpeichern } from "../../../../_actions/fachplaene";
import { SEITE_LABEL, SEITEN, type Seite } from "../../../../_lib/domain/laufweg";
import { SCHRIFT } from "../../../../_lib/schrift";
import { Ikone } from "../../../../_ui/ikonen";
import { ReihenfolgeDialog } from "../../../../_ui/ReihenfolgeDialog";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

export type FachEditorZeile = {
  id: string; name: string; seite: Seite; reihenfolge: number; lage: string; schritt: number;
};

type Werte = { name: string; seite: Seite; reihenfolge: number };

const HILFE: Record<Seite, string> = {
  links: "Gezählt von vorn: das vorderste Fach links ist 1.",
  rechts: "Gezählt von vorn: das vorderste Fach rechts ist 1.",
  heck: "Gezählt von links.",
  innen: "In der Reihenfolge, in der man den Innenraum abarbeitet.",
  tragbar: "Was man heraustragen kann (Rucksack, Koffer), in der Reihenfolge der Abarbeitung.",
};

/**
 * IDA-441 — DIE FÄCHER EINES FACHPLANS: Name, Seite, Reihenfolge. Die Liste steht in Laufweg-Folge,
 * die Zahl vorn ist der Schritt im Check. Seit IDA-476 legt „Reihenfolge“ diese Folge frei fest;
 * Seite und Reihenfolge im Formular sagen nur noch, wo das Fach liegt.
 *
 * Die VORSCHLÄGE sind Fach-Bezeichnungen der Einheiten auf diesem Plan, die im Plan noch fehlen —
 * ein Klick öffnet das Fach mit genau diesem Namen, damit Soll und Plan zueinander finden.
 */
export function FaecherEditor({
  fachplanId,
  faecher,
  vorschlaege,
  einheiten,
}: {
  fachplanId: string;
  faecher: FachEditorZeile[];
  vorschlaege: string[];
  einheiten: number;
}) {
  const router = useRouter();
  const [bearbeitet, setBearbeitet] = useState<FachEditorZeile | "neu" | null>(null);
  const [ordnen, setOrdnen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [form] = Form.useForm<Werte>();
  const seite = Form.useWatch("seite", form);
  const name = Form.useWatch("name", form);

  const naechste = (s: Seite) => Math.max(0, ...faecher.filter((f) => f.seite === s).map((f) => f.reihenfolge)) + 1;

  function oeffnen(zeile: FachEditorZeile | null, vorschlag?: string): void {
    setFehler(null);
    form.resetFields();
    if (zeile) {
      form.setFieldsValue({ name: zeile.name, seite: zeile.seite, reihenfolge: zeile.reihenfolge });
      setBearbeitet(zeile);
    } else {
      form.setFieldsValue({ name: vorschlag ?? "", seite: "links", reihenfolge: naechste("links") });
      setBearbeitet("neu");
    }
  }

  function speichern(werte: Werte): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachSpeichern({
        fachplanId,
        ...(bearbeitet && bearbeitet !== "neu" ? { id: bearbeitet.id } : {}),
        ...werte,
      });
      if (!ergebnis.ok) {
        markiereFelder(form, ergebnis.feldFehler);
        setFehler(ergebnis.fehler);
        return;
      }
      setBearbeitet(null);
      router.refresh();
    });
  }

  function loeschen(id: string): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachLoeschen({ id });
      if (!ergebnis.ok) setFehler(ergebnis.fehler);
      else router.refresh();
    });
  }

  const umbenannt = bearbeitet && bearbeitet !== "neu" && typeof name === "string"
    && name.trim() !== "" && name.trim() !== bearbeitet.name;

  const spalten: TableProps<FachEditorZeile>["columns"] = [
    {
      title: "Schritt",
      key: "schritt",
      width: 88,
      render: (_: unknown, __: FachEditorZeile, i: number) => <span style={SCHRIFT.mono}>{i + 1}</span>,
    },
    { title: "Fach", dataIndex: "name", render: (text: string) => <span style={{ fontWeight: 600 }}>{text}</span> },
    { title: "Lage", dataIndex: "lage", render: (text: string) => <span style={SCHRIFT.neben}>{text}</span> },
    {
      title: "",
      key: "aktionen",
      align: "end",
      render: (_: unknown, zeile: FachEditorZeile) => (
        <Flex gap={SPACE.sm} justify="end" wrap>
          <Button onClick={() => oeffnen(zeile)} aria-label={`${zeile.name} bearbeiten`}>Bearbeiten</Button>
          <Popconfirm
            title={`Fach „${zeile.name}“ löschen?`}
            description="Soll, Geräte und Plomben behalten die Bezeichnung, nur ohne Lage."
            okText="Löschen"
            cancelText="Abbrechen"
            onConfirm={() => loeschen(zeile.id)}
          >
            <Button aria-label={`${zeile.name} löschen`} icon={<Ikone name="papierkorb" groesse={16} />} />
          </Popconfirm>
        </Flex>
      ),
    },
  ];

  return (
    <Flex vertical gap={SPACE.md}>
      <Flex gap={SPACE.sm} wrap align="center">
        <Button type="primary" icon={<Ikone name="plus" groesse={16} />} onClick={() => oeffnen(null)}>
          Neues Fach
        </Button>
        {faecher.length > 1 ? (
          <Button icon={<Ikone name="auf-ab" groesse={16} />} onClick={() => setOrdnen(true)}>
            Reihenfolge
          </Button>
        ) : null}
        {fehler && !bearbeitet ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Flex>
      {vorschlaege.length > 0 ? (
        <div data-rolle="fach-vorschlaege">
          <p style={{ ...SCHRIFT.neben, marginBlock: 0 }}>
            An den Einheiten auf diesem Plan, aber noch ohne Lage:
          </p>
          <Flex gap={SPACE.xs} wrap style={{ marginBlockStart: SPACE.xs }}>
            {vorschlaege.map((v) => (
              <Button key={v} onClick={() => oeffnen(null, v)} icon={<Ikone name="plus" groesse={16} />}>{v}</Button>
            ))}
          </Flex>
        </div>
      ) : null}
      <Kartentabelle<FachEditorZeile>
        rowKey="id"
        aria-label="Fächer"
        dataSource={faecher}
        leer={{ nichts: "Noch keine Fächer", figur: "lagerbuch", gefiltert: "Kein Fach passt zum Filter." }}
        columns={spalten}
      />
      <ReihenfolgeDialog
        offen={ordnen}
        titel="Reihenfolge im Check"
        eintraege={faecher.map((f) => ({ id: f.id, name: f.name, neben: f.lage }))}
        onSchliessen={() => setOrdnen(false)}
        onSpeichern={async (ids) => {
          try {
            const ergebnis = await faecherOrdnen({ fachplanId, ids });
            if (!ergebnis.ok) return ergebnis.fehler;
            router.refresh();
            return null;
          } catch {
            return "Die Reihenfolge konnte nicht gespeichert werden. Versuch es bitte noch einmal.";
          }
        }}
      />
      <Modal
        open={bearbeitet !== null}
        title={bearbeitet === "neu" ? "Neues Fach" : "Fach bearbeiten"}
        okText="Speichern"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={() => setBearbeitet(null)}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<Werte> form={form} layout="vertical" disabled={laeuft} onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)} onFinish={speichern} data-rolle="fach-formular">
          <Form.Item name="name" label="Bezeichnung" rules={[{ required: true, whitespace: true, message: "Die Bezeichnung fehlt." }]}
            extra={umbenannt && einheiten > 0
              ? `Die Bezeichnung ändert sich auch an Soll, Geräten, Flaschen und Plomben der ${einheiten === 1 ? "Einheit" : `${einheiten} Einheiten`} auf diesem Plan.`
              : undefined}
          >
            <Input aria-label="Bezeichnung" autoComplete="off" />
          </Form.Item>
          <Form.Item name="seite" label="Seite" rules={[{ required: true, message: "Wähl die Seite, auf der das Fach liegt." }]}>
            <Radio.Group
              optionType="button"
              options={SEITEN.map((s) => ({ value: s, label: SEITE_LABEL[s] }))}
              onChange={(e) => {
                if (bearbeitet === "neu") form.setFieldValue("reihenfolge", naechste(e.target.value as Seite));
              }}
            />
          </Form.Item>
          <Form.Item name="reihenfolge" label="Reihenfolge" rules={[{ required: true, message: "Die Reihenfolge fehlt." }]}
            extra={seite ? HILFE[seite as Seite] : undefined}
          >
            <InputNumber aria-label="Reihenfolge" min={1} max={99} precision={0} />
          </Form.Item>
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </Flex>
  );
}
