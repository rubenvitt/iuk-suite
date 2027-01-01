"use client";

import { useState } from "react";
import { Form, Input, InputNumber, Modal } from "antd";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { KURZ_MAX, NAME_MAX, NOTIZ_MAX, type GeraetEingabe } from "../_lib/eingabe";
import type { FahrzeugWahl } from "../_lib/fahrzeugsuche";
import { KURZ_ADRESSE_MAX } from "../_lib/kurz";
import type { BekannteOrte } from "../_lib/typen";
import { Chipwahl, OrtWahl, PlanWahl, type ArtAuswahl } from "./auswahl";
import { OrtText } from "./teile";

export type GeraetWerte = GeraetEingabe;

/**
 * Die Angaben eines Geräts ändern; angelegt wird es in `GeraetAnlegen`. Die Gruppe wählt nur, wer mehr als eine verwaltet; die Action prüft sie
 * trotzdem gegen die Datenbank. Der Aufrufer rendert es nur, solange es offen ist: so beginnt jedes Öffnen
 * mit `start`.
 *
 * IDA-358: die Eingaben liegen unter `entwurfSchluessel` auf dem Gerät — Abbrechen, Neuladen oder ein
 * gescheitertes Speichern kosten sie nicht; das nächste Öffnen stellt sie wieder her. Nach bestätigtem Erfolg
 * löscht der Aufrufer den Entwurf (`loescheEntwurf`).
 */
export function GeraetFormular({
  entwurfSchluessel, offen, titel, start, gruppen, arten, orte, fahrzeuge, laeuft, feldFehler, onFeld, onAbbrechen, onSpeichern, ausLagerbuch = false, adresse,
}: {
  /** `wartung:geraet:<id>:<Fingerabdruck>`. */
  entwurfSchluessel: string;
  offen: boolean;
  titel: string;
  start: GeraetWerte;
  gruppen: { id: string; name: string }[];
  arten: ArtAuswahl[];
  orte: BekannteOrte;
  /** Die Fahrzeuge der Fahrzeugverwaltung (IDA-342); ein anderer Name im Feld bleibt Freitext. */
  fahrzeuge: FahrzeugWahl[];
  laeuft: boolean;
  feldFehler: Record<string, string>;
  /** Diese Felder wurden geändert — ihre Markierung verschwindet. */
  onFeld: (felder: string[]) => void;
  onAbbrechen: () => void;
  onSpeichern: (w: GeraetWerte) => void;
  /** Aus dem Lagerbuch (IDA-477): Bezeichnung, HiOrg-ID, Ort und Fach kommen von dort und sind hier gesperrt. */
  ausLagerbuch?: boolean;
  /** Host der Kurzadresse. */
  adresse: string;
}) {
  const [w, setW] = useState<GeraetWerte>(start);
  const entwurf = useEntwurf<GeraetWerte>({ schluessel: entwurfSchluessel, stand: w, wiederherstellen: setW });
  const setze = (teil: Partial<GeraetWerte>) => { setW((alt) => ({ ...alt, ...teil })); onFeld(Object.keys(teil)); };
  const fehler = (feld: string) => (feldFehler[feld] ? { validateStatus: "error" as const, help: feldFehler[feld] } : {});

  return (
    <Modal
      open={offen}
      title={titel}
      width={640}
      okText="Speichern"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      okButtonProps={{ disabled: !w.name.trim() || !w.ort.trim() || !w.artId || !w.gruppeId }}
      onCancel={onAbbrechen}
      onOk={() => onSpeichern(w)}
      destroyOnHidden
    >
      <Form layout="vertical" component="div">
        <EntwurfHinweis entwurf={entwurf} />
        {gruppen.length > 1 && (
          <Form.Item label="Gruppe" {...fehler("gruppeId")}>
            <Chipwahl name="Gruppe" optionen={gruppen} wert={w.gruppeId} onChange={(gruppeId) => setze({ gruppeId })} />
          </Form.Item>
        )}
        <Form.Item label="Bezeichnung" htmlFor="gw-name" {...fehler("name")}>
          <Input id="gw-name" autoFocus={!ausLagerbuch} disabled={ausLagerbuch} value={w.name} maxLength={NAME_MAX} onChange={(e) => setze({ name: e.target.value })} />
        </Form.Item>
        <Form.Item label="Hersteller" htmlFor="gw-hersteller" {...fehler("hersteller")}>
          <Input id="gw-hersteller" value={w.hersteller} maxLength={KURZ_MAX} onChange={(e) => setze({ hersteller: e.target.value })} />
        </Form.Item>
        <Form.Item label="Typ" htmlFor="gw-typ" {...fehler("typ")}>
          <Input id="gw-typ" value={w.typ} maxLength={KURZ_MAX} onChange={(e) => setze({ typ: e.target.value })} />
        </Form.Item>
        <Form.Item label="Seriennummer" htmlFor="gw-seriennr" {...fehler("seriennr")}>
          <Input id="gw-seriennr" value={w.seriennr} maxLength={KURZ_MAX} onChange={(e) => setze({ seriennr: e.target.value })} />
        </Form.Item>
        <Form.Item label="HiOrg-ID" htmlFor="gw-hiorg" {...fehler("hiorgId")}>
          <Input id="gw-hiorg" disabled={ausLagerbuch} value={w.hiorgId} maxLength={KURZ_MAX} placeholder="z. B. 123K12345" autoComplete="off" onChange={(e) => setze({ hiorgId: e.target.value })} />
        </Form.Item>
        <Form.Item label="Wo steht es?" {...fehler("ort")}>
          {ausLagerbuch ? <OrtText ortArt={w.ortArt} ort={w.ort} />
            : <OrtWahl key={entwurf.wiederhergestellt ? "entwurf" : "start"} wert={{ ortArt: w.ortArt, ort: w.ort, fahrzeugId: w.fahrzeugId }} onChange={setze} orte={orte} fahrzeuge={fahrzeuge} />}
        </Form.Item>
        {w.ortArt === "fahrzeug" && (
          <Form.Item label="Fach" htmlFor="gw-fach" {...fehler("fach")}>
            <Input id="gw-fach" disabled={ausLagerbuch} value={w.fach} maxLength={NAME_MAX} onChange={(e) => setze({ fach: e.target.value })} />
          </Form.Item>
        )}
        <Form.Item label="Wartungsplan" {...fehler("artId")}>
          <PlanWahl arten={arten} wert={w.artId} onChange={(artId) => setze({ artId })} />
        </Form.Item>
        <Form.Item label="Kurzadresse" htmlFor="gw-kurz" {...fehler("kurz")}>
          <Input id="gw-kurz" prefix={`${adresse}/`} value={w.kurz ?? ""} maxLength={KURZ_ADRESSE_MAX} autoCapitalize="none" onChange={(e) => setze({ kurz: e.target.value.trim().toLowerCase() || undefined })} />
        </Form.Item>
        <Form.Item label="Betriebsstunden" htmlFor="gw-stunden" {...fehler("stunden")}>
          <InputNumber id="gw-stunden" value={w.stunden ?? undefined} min={0} precision={0} suffix="h" style={{ width: "100%" }} onChange={(v) => setze({ stunden: v ?? null })} />
        </Form.Item>
        <Form.Item label="Hinweise am Gerät" htmlFor="gw-hinweise" {...fehler("hinweise")}>
          <Input.TextArea id="gw-hinweise" rows={3} maxLength={NOTIZ_MAX} showCount value={w.hinweise} onChange={(e) => setze({ hinweise: e.target.value })} />
        </Form.Item>
        <Form.Item label="Anleitung zur Wartung" htmlFor="gw-pruefanleitung" {...fehler("pruefanleitung")}>
          <Input.TextArea id="gw-pruefanleitung" rows={3} maxLength={NOTIZ_MAX} showCount value={w.pruefanleitung} onChange={(e) => setze({ pruefanleitung: e.target.value })} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
