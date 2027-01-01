"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, DatePicker, Form, Input } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useRouter } from "next/navigation";
import { enterUebernimmtNurDasFeld } from "@/core/formular/enter";
import { FELD_BREIT, Felder } from "@/core/seite/Seite";
import { SPACE } from "@/core/theme/tokens";
import { geraetSpeichern } from "../../../../_actions/geraete";
import type { LagerortOption as Lagerort } from "../../../../_lib/lesepfade/bz";
import { HIORG_ID_MAX } from "../../../../_lib/grenzen";
import type { ActionErgebnis } from "../../../../_lib/actionErgebnis";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { useFormEntwurf } from "@/core/entwurf/useFormEntwurf";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfZeile } from "../../../../_ui/EntwurfZeile";
import { FachFeld } from "../../../../_ui/FachFeld";
import { GERAET_KLASSEN, PillenFeld, standortWerte } from "../../../../_ui/Pillen";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

export type GeraetInitial = {
  id: string;
  typ: "medizin" | "objekt";
  name: string;
  barcode: string | null;
  hiorgId: string | null;
  lagerortId: string;
  anmerkung: string | null;
  mtkFaellig: string | null;
  beschreibung: string | null;
  ablaufdatum: string | null;
  selbsttest: boolean;
  /** IDA-447: Pflichtgerät im Kurzcheck. */
  immerPruefen: boolean;
  /** IDA-441: das Fach auf der Einheit, `null` bei Altdaten. */
  fachLabel: string | null;
};

type Werte = {
  typ: "medizin" | "objekt";
  name: string;
  barcode?: string;
  hiorgId?: string;
  lagerortId: string;
  anmerkung?: string;
  mtkFaellig?: Dayjs | null;
  beschreibung?: string;
  ablaufdatum?: Dayjs | null;
  selbsttest?: boolean;
  immerPruefen?: boolean;
  fachLabel?: string;
};

const FORM_FELDER = [
  "typ",
  "name",
  "barcode",
  "hiorgId",
  "lagerortId",
  "anmerkung",
  "mtkFaellig",
  "beschreibung",
  "ablaufdatum",
  "fachLabel",
] as const;

/** Tagesgenau: `_ui/monat.ts` liefert absichtlich nur YYYY-MM. */
function tag(datum: Dayjs | null | undefined): string | undefined {
  return datum?.format("YYYY-MM-DD");
}

function optionalerText(wert: string | undefined): string | undefined {
  return wert?.trim() || undefined;
}

export function GeraetForm({
  initial,
  lagerorte,
  wartungsakte = null,
}: {
  initial: GeraetInitial;
  lagerorte: Lagerort[];
  /** IDA-477: Adresse der Akte in der Gerätewartung — dann führt die Wartung die MTK und das Feld ist gesperrt. */
  wartungsakte?: string | null;
}) {
  const [form] = Form.useForm<Werte>();
  const router = useRouter();
  const [zustand, setZustand] = useState<ActionErgebnis<{ id: string }> | null>(null);
  /*
   * IDA-358 — DIE AENDERUNGEN LIEGEN AUF DEM GERAET, bis der Server sie
   * bestaetigt. Mit `senden` und nicht nur Wiederherstellen, weil der Erfolg
   * hier KEIN Zuruecksetzen ist: das Formular zeigt danach den gespeicherten
   * Stand, und `verwerfen()` setzte es auf die `initialValues` von VOR dem
   * Speichern zurueck. Ein Wurf (Netz, Rollout) wird wiederholt; das ist hier
   * gefahrlos, `geraetSpeichern` aendert einen Datensatz und legt keinen an.
   */
  const entwurf = useFormEntwurf<
    Werte,
    Parameters<typeof geraetSpeichern>[0] & object,
    Awaited<ReturnType<typeof geraetSpeichern>>
  >(form, `lagerbuch:geraet:${initial.id}:${fingerabdruck(initial)}`, {
    senden: (nutzlast) => geraetSpeichern(nutzlast),
    antwort: (ergebnis) => {
      setZustand(ergebnis);
      if (!ergebnis.ok) return false;
      router.refresh();
      return true;
    },
  });
  const laeuft = entwurf.zustand !== "ruhe";

  useEffect(() => {
    form.setFields(FORM_FELDER.map((name) => ({ name, errors: [] })));
    if (zustand && !zustand.ok) markiereFelder(form, zustand.feldFehler);
  }, [form, zustand]);

  const typ = Form.useWatch("typ", form) ?? initial.typ;
  const lagerortId = Form.useWatch("lagerortId", form) ?? initial.lagerortId;
  const aufEinheit = lagerorte.find((o) => o.id === lagerortId)?.typ === "fahrzeug";

  function speichern(werte: Werte): void {
    if (laeuft) return;
    setZustand(null);
    // Ein Wurf (Netz, Rollout) faengt `useFormEntwurf`; `EntwurfZeile` sagt
    // „Nicht gesendet". Der feste Satz fuer den Wurf ist damit ersetzt.
    entwurf.sende({
      id: initial.id,
      typ: werte.typ,
      name: werte.name.trim(),
      barcode: optionalerText(werte.barcode),
      // IDA-541: auch leer senden, sonst ließe sich die Nummer nicht entfernen.
      hiorgId: werte.hiorgId?.trim() ?? "",
      lagerortId: werte.lagerortId,
      anmerkung: optionalerText(werte.anmerkung),
      mtkFaellig: werte.typ === "medizin" ? tag(werte.mtkFaellig) : undefined,
      beschreibung: werte.typ === "objekt"
        ? optionalerText(werte.beschreibung)
        : undefined,
      ablaufdatum: werte.typ === "objekt" ? tag(werte.ablaufdatum) : undefined,
      selbsttest: werte.selbsttest === true,
      immerPruefen: werte.immerPruefen === true,
      // IDA-441: auf einer Einheit immer gesendet (Pflicht), sonst nicht — der Server setzt `null`.
      fachLabel: aufEinheit ? werte.fachLabel?.trim() ?? "" : undefined,
    });
  }

  return (
    <Form<Werte>
      form={form}
      layout="vertical"
      disabled={laeuft}
      initialValues={{
        typ: initial.typ,
        name: initial.name,
        barcode: initial.barcode ?? "",
        hiorgId: initial.hiorgId ?? "",
        lagerortId: initial.lagerortId,
        anmerkung: initial.anmerkung ?? "",
        mtkFaellig: initial.mtkFaellig ? dayjs(initial.mtkFaellig) : null,
        beschreibung: initial.beschreibung ?? "",
        ablaufdatum: initial.ablaufdatum ? dayjs(initial.ablaufdatum) : null,
        selbsttest: initial.selbsttest,
        immerPruefen: initial.immerPruefen,
        fachLabel: initial.fachLabel ?? "",
      }}
      onFinish={speichern}
      onValuesChange={(geaendert, alle) => {
        loescheMarkierung(form, geaendert);
        entwurf.onValuesChange(geaendert, alle);
      }}
      // 20 liegt nicht auf der SPACE-Skala (4/8/12/16/24/32) und hat keine
      // Geschwisterzeile in dieser Datei; bleibt Literal. Die Breite trägt die Seite (`formular`).
    >
      <EntwurfZeile entwurf={entwurf} />
      <Felder>
        <Form.Item name="name" label="Bezeichnung">
          <Input aria-label="Bezeichnung" placeholder="z. B. Corpuls C3" />
        </Form.Item>
        <Form.Item name="barcode" label="Barcode">
          <Input aria-label="Barcode" placeholder="Barcode / Seriennummer" />
        </Form.Item>
        <Form.Item name="hiorgId" label="HiOrg-ID">
          <Input aria-label="HiOrg-ID" placeholder="z. B. 123K12345" maxLength={HIORG_ID_MAX} autoComplete="off" />
        </Form.Item>
        <Form.Item name="typ" label="Klasse" className={FELD_BREIT}>
          <PillenFeld name="Klasse" werte={GERAET_KLASSEN} />
        </Form.Item>
        <Form.Item name="lagerortId" label="Standort" className={FELD_BREIT}>
          <PillenFeld name="Standort" werte={standortWerte(lagerorte)} />
        </Form.Item>
        <FachFeld className={FELD_BREIT} lagerorte={lagerorte} lagerortId={lagerortId} />

        {typ === "medizin" ? (
          <Form.Item
            name="mtkFaellig"
            label="Nächste MTK"
            extra={wartungsakte ? <a href={wartungsakte}>In der Gerätewartung</a> : undefined}
          >
            <DatePicker
              disabled={wartungsakte !== null}
              popupAlign={WAEHLER_IM_BILD}
              aria-label="Nächste MTK"
              allowClear
              format="YYYY-MM-DD"
              onKeyDown={enterUebernimmtNurDasFeld}
            />
          </Form.Item>
        ) : (
          <>
            <Form.Item name="beschreibung" label="Beschreibung">
              <Input
                aria-label="Beschreibung"
                placeholder="z. B. Spineboard mit Gurtspinne"
              />
            </Form.Item>
            <Form.Item name="ablaufdatum" label="Ablaufdatum">
              <DatePicker
                popupAlign={WAEHLER_IM_BILD}
                aria-label="Ablaufdatum"
                allowClear
                format="YYYY-MM-DD"
                onKeyDown={enterUebernimmtNurDasFeld}
              />
            </Form.Item>
          </>
        )}

        <Form.Item name="anmerkung" label="Anmerkung">
          <Input aria-label="Anmerkung" placeholder="Freitext" />
        </Form.Item>
        {/* IDA-411: z. B. corpuls C3 oder AED — der Check fragt dann „Selbsttest bestanden?“. */}
        <Form.Item name="selbsttest" valuePropName="checked">
          <Checkbox>Im Check nach dem Selbsttest fragen</Checkbox>
        </Form.Item>
        {/* IDA-447: sonst ist das Gerät im Kurzcheck im Wechsel dran, vier je Check. */}
        <Form.Item name="immerPruefen" valuePropName="checked">
          <Checkbox>Im Kurzcheck jedes Mal prüfen</Checkbox>
        </Form.Item>
      </Felder>
      <Button type="primary" htmlType="submit" loading={entwurf.zustand === "sendet"}>
        Speichern
      </Button>
      {zustand?.ok ? (
        <Alert
          type="success"
          showIcon={false}
          title="Gespeichert."
          style={{ marginBlockStart: SPACE.md }}
        />
      ) : null}
      {zustand && !zustand.ok ? (
        <Alert
          type="warning"
          showIcon={false}
          title={zustand.fehler}
          style={{ marginBlockStart: SPACE.md }}
        />
      ) : null}
    </Form>
  );
}
