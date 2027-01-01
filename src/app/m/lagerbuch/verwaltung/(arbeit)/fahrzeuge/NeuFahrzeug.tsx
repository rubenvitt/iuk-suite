"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Modal, Select } from "antd";
import { createFahrzeug } from "../../../_actions/fahrzeuge";
import { fahrzeugTemplateZuweisen } from "../../../_actions/templates";
import type { Einheitenart } from "../../../_lib/konstanten";
import type { StammAuswahl } from "../../../_lib/stammAbgleich";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { Ikone } from "../../../_ui/ikonen";
import p from "../../../_ui/pillen.module.css";
import modul from "../../../_ui/verwaltung.module.css";
import { EntwurfZeile } from "../../../_ui/EntwurfZeile";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";
import { loescheMarkierung, markiereFelder } from "../../../_ui/feldFehler";

type FahrzeugWerte = {
  name: string;
  kennung?: string;
  stammId?: string;
};

const FORM_FELDER = new Set<keyof FahrzeugWerte>([
  "name", "kennung", "stammId",
]);

/**
 * IDA-258: Mit `stammAuswahl` kommt ein FAHRZEUG aus der Fahrzeugverwaltung — Name und Kennzeichen
 * stehen dort, der Dialog fragt nur, welches. Taschen bleiben freie Felder. Ohne Auswahl (die
 * Fahrzeugverwaltung ist leer oder nicht erreichbar) fragt er nach Name und Kennung.
 *
 * IDA-538: die Art kommt von der Seite, auf der man steht (DRK-309: sie ist Pflicht, und niemand
 * soll sie übersehen können). Danach geht es gleich auf das neue Blatt, zu den Fächern.
 */
export function NeuFahrzeug({ stammAuswahl = [], artVorgabe, vorlagen = [] }: {
  stammAuswahl?: StammAuswahl[];
  /** Auf „Fahrzeuge" und „Taschen" steht die Art schon fest. */
  artVorgabe: Einheitenart;
  vorlagen?: { id: string; name: string }[];
}) {
  const [offen, setOffen] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const laeuftRef = useRef(false);
  const [form] = Form.useForm<FahrzeugWerte>();
  // IDA-358: die Eingaben ueberstehen ein Neuladen; liegt ein Entwurf, steht
  // der Dialog danach gleich wieder offen — sonst saehe ihn niemand.
  const entwurf = useFormEntwurf(form, `lagerbuch:neu-${artVorgabe}`);
  const router = useRouter();
  const [vorlage, setVorlage] = useState<string | null>(null);
  const ausStamm = artVorgabe === "fahrzeug" && stammAuswahl.length > 0;
  const titel = artVorgabe === "tasche" ? "Neue Tasche" : "Neues Fahrzeug";

  function oeffnen(): void {
    setFehler(null);
    setVorlage(null);
    setOffen(true);
  }

  function schliessen(): void {
    if (laeuftRef.current) return;
    setFehler(null);
    setOffen(false);
    entwurf.verwerfen();
  }

  function speichern(werte: FahrzeugWerte): void {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setFehler(null);
    form.setFields(Array.from(FORM_FELDER, (name) => ({ name, errors: [] })));

    start(async () => {
      try {
        const ergebnis = await createFahrzeug(ausStamm
          ? { stammId: werte.stammId, einheitenart: "fahrzeug" }
          : { name: werte.name, kennung: werte.kennung, einheitenart: artVorgabe });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setFehler(ergebnis.fehler);
          return;
        }

        // Die Einheit steht schon; scheitert die Vorlage, lässt sie sich auf dem Blatt nachholen.
        if (vorlage) await fahrzeugTemplateZuweisen({ fahrzeugId: ergebnis.wert.id, templateId: vorlage }).catch(() => undefined);
        setFehler(null);
        setOffen(false);
        entwurf.verwerfen();
        router.push(verwaltungDetailPfad("fahrzeuge", ergebnis.wert.id));
      } catch {
        setFehler("Die Einheit konnte nicht angelegt werden. Versuch es bitte noch einmal.");
      } finally {
        laeuftRef.current = false;
      }
    });
  }

  return (
    <>
      <Button
        type="primary"
        icon={<Ikone name="plus" groesse={16} />}
        onClick={oeffnen}
      >
        {titel}
      </Button>
      <Modal
        open={offen || entwurf.wiederhergestellt}
        title={titel}
        rootClassName={modul.modul}
        okText="Anlegen"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={schliessen}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<FahrzeugWerte>
          form={form}
          layout="vertical"
          disabled={laeuft}
          onFinish={speichern}
          onValuesChange={(geaendert, alle) => {
        loescheMarkierung(form, geaendert);
        entwurf.onValuesChange(geaendert, alle);
      }}
          data-rolle="neues-fahrzeug"
        >
          <EntwurfZeile entwurf={entwurf} />
          {ausStamm ? (
            <Form.Item
              name="stammId"
              label="Fahrzeug aus der Fahrzeugverwaltung"
              rules={[{ required: true, message: "Wähl ein Fahrzeug." }]}
            >
              <Select
                aria-label="Fahrzeug aus der Fahrzeugverwaltung"
                options={stammAuswahl.map((s) => ({
                  value: s.id,
                  label: s.kennzeichen ? `${s.name} · ${s.kennzeichen}` : s.name,
                }))}
              />
            </Form.Item>
          ) : (
            <>
              <Form.Item
                name="name"
                label="Name"
                rules={[{ required: true, whitespace: true, message: "Der Name fehlt." }]}
              >
                <Input aria-label="Name" autoComplete="off" />
              </Form.Item>
              <Form.Item name="kennung" label="Kennung">
                <Input aria-label="Kennung" autoComplete="off" />
              </Form.Item>
            </>
          )}
          {vorlagen.length > 0 ? (
            <Form.Item label="Beladen wie">
              <div className={p.pillen} role="group" aria-label="Beladen wie">
                {[{ id: null, name: "Leer" }, ...vorlagen].map((v) => (
                  <button key={v.id ?? ""} type="button" className={p.pille} aria-pressed={vorlage === v.id} onClick={() => setVorlage(v.id)}>{v.name}</button>
                ))}
              </div>
            </Form.Item>
          ) : null}
        </Form>
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Modal>
    </>
  );
}
