"use client";

/**
 * IDA-450 — die Client-Insel der Seite „Verwaltung → Bund-Lager".
 *
 * Spalten und Dialoge leben hier (Falle 9); `page.tsx` reicht nur serialisierbare Zeilen herein.
 * Kein `size` an Bedienelementen (Falle 4), Fehler als `type="warning"` (Falle 3).
 */

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, InputNumber, Modal, Radio } from "antd";
import { EBENE_MAX } from "../../../_lib/domain/lagerplatz";
import { lagerArtikelSpeichern, zwischenLagernUmbuchen } from "../../../_actions/lager";
import type { LagerId } from "../../../_lib/konstanten";
import { nachKategorie } from "../../../_lib/kategorie";
import { trifft } from "../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import { PillenFeld } from "../../../_ui/Pillen";
import { Suchfeld } from "../../../_ui/Suchfeld";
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


type PflegeWerte = {
  fach: string; mindestbestand: number;
  schrankId?: string | null; ebene?: number | null;
  nachfuellSchrankId?: string | null; nachfuellEbene?: number | null; nachfuellFach?: string;
};

function Bearbeiten({ zeile, lager, onSchliessen }: {
  zeile: BundLagerZeile; lager: Lager; onSchliessen: () => void;
}) {
  const [form] = Form.useForm<PflegeWerte>();
  const schrankOptionen = (lager.schraenke ?? []).map((o) => ({ wert: o.id, text: o.name }));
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
          <PillenFeld name="Schrank" leer="Keiner" werte={schrankOptionen} />
        </Form.Item>
        <Form.Item name="ebene" label="Ebene">
          <InputNumber aria-label="Ebene" min={1} max={EBENE_MAX} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="mindestbestand" label={`Mindestmenge (${zeile.einheit})`}>
          <InputNumber aria-label="Mindestmenge" min={0} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="nachfuellSchrankId" label="Nachfüllplatz: Schrank">
          <PillenFeld name="Nachfüllplatz Schrank" leer="Keiner" werte={schrankOptionen} />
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
      <Form<UmbuchWerte>
        form={form}
        layout="vertical"
        disabled={laeuft}
        onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
        onFinish={buchen}
        initialValues={{ richtung: "hin", menge: 1, begruendung: "" }}
        data-rolle="bund-umbuchen"
      >
        <Form.Item name="richtung" label="Wohin">
          <Radio.Group
            options={[
              { value: "hin", label: `Ins ${lager.name}` },
              { value: "zurueck", label: `Ins ${handlager.name}` },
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

export function BundLagerListe({ zeilen, lager, handlager }: {
  zeilen: BundLagerZeile[];
  lager: Lager;
  handlager: Lager;
}) {
  const [suche, setSuche] = useState("");
  const [offen, setOffen] = useState<{ art: "bearbeiten" | "umbuchen"; zeile: BundLagerZeile } | null>(null);
  const gruppen = nachKategorie(zeilen.filter((z) => trifft(`${z.name} ${z.kategorie ?? ""} ${z.platz}`, suche)));
  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel, Fach oder Kategorie" breite={400} />
        <Taten><LinkKnopf href="/verwaltung/inventur?lager=bundlager">Inventur</LinkKnopf></Taten>
      </Leiste>
      {gruppen.map((g) => (
        <Gruppe key={g.schluessel} titel={g.titel}>
          {g.zeilen.map((z) => (
            <Zeile
              key={z.id} id={z.id} name={z.name} neben={z.platz || null} wert={`${z.bestand} ${z.einheit}`.trim()}
              rot={z.unterMindest} klein={z.mindestbestand > 0 ? `mindestens ${z.mindestbestand}` : undefined}
              onOeffnen={() => setOffen({ art: "bearbeiten", zeile: z })}
            >
              {z.bestand > 0 || z.handlagerBestand > 0 ? <Button aria-label={`${z.name} umbuchen`} onClick={() => setOffen({ art: "umbuchen", zeile: z })}>Umbuchen</Button> : null}
            </Zeile>
          ))}
        </Gruppe>
      ))}
      {gruppen.length === 0 ? <Nichts>{zeilen.length === 0 ? "Noch keine Artikel" : "Kein Treffer"}</Nichts> : null}
      {offen?.art === "bearbeiten" ? <Bearbeiten zeile={offen.zeile} lager={lager} onSchliessen={() => setOffen(null)} /> : null}
      {offen?.art === "umbuchen" ? <Umbuchen zeile={offen.zeile} lager={lager} handlager={handlager} onSchliessen={() => setOffen(null)} /> : null}
    </>
  );
}
