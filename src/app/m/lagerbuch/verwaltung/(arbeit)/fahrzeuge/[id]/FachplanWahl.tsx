"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Flex, Modal, Radio, Select } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { eigenenFachplanAnlegen, fachplanZuweisen } from "../../../../_actions/fachplaene";
import type { EigenerPlanVorschlag, VorschlagArt } from "../../../../_lib/domain/eigenerPlan";
import { SCHRIFT } from "../../../../_lib/schrift";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { Lagekarte } from "../../../../_ui/Lagekarte";

const OHNE = "__ohne__";

const faecherText = (n: number) => (n === 1 ? "1 Fach" : `${n} Fächer`);

/**
 * IDA-441 — der Fachplan einer Einheit. Ohne Plan läuft der Check in der natürlichen Folge der
 * Fächer; mit Plan um das Fahrzeug herum. Der Vorschlag kommt aus dem Typ in der
 * Fahrzeugverwaltung und wird erst mit einem Klick übernommen.
 *
 * IDA-484 — oder ein EIGENER PLAN nur für diese Einheit, angelegt aus einem Vorschlag (Kopie des
 * gemeinsamen Plans, aus den Fächern der Einheit, leer) und danach im Fachplan-Editor frei zu
 * ändern, auch die Reihenfolge im Check.
 */
export function FachplanWahl({
  einheitId,
  aktuell,
  plaene,
  vorschlag,
  eigeneVorschlaege,
}: {
  einheitId: string;
  aktuell: string | null;
  plaene: { id: string; name: string; eigen: boolean }[];
  vorschlag: { id: string; name: string } | null;
  /** `null`, wenn die Einheit schon einen eigenen Plan hat. */
  eigeneVorschlaege: EigenerPlanVorschlag[] | null;
}) {
  const router = useRouter();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();
  const [anlegen, setAnlegen] = useState(false);
  const [art, setArt] = useState<VorschlagArt | null>(null);

  const eigener = plaene.find((p) => p.eigen) ?? null;
  const gemeinsame = plaene.filter((p) => !p.eigen);

  function setzen(fachplanId: string | null): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachplanZuweisen({ einheitId, fachplanId });
      if (!ergebnis.ok) setFehler(ergebnis.fehler);
      else router.refresh();
    });
  }

  function oeffnen(): void {
    setFehler(null);
    setArt(eigeneVorschlaege?.[0]?.art ?? null);
    setAnlegen(true);
  }

  function anlegenBestaetigen(): void {
    if (!art) return;
    setFehler(null);
    start(async () => {
      const ergebnis = await eigenenFachplanAnlegen({ einheitId, art });
      if (!ergebnis.ok) {
        setFehler(ergebnis.fehler);
        return;
      }
      setAnlegen(false);
      router.push(verwaltungDetailPfad("fachplaene", ergebnis.wert.id));
    });
  }

  const gewaehlt = eigeneVorschlaege?.find((v) => v.art === art) ?? null;

  return (
    <Flex vertical gap={SPACE.sm}>
      <Flex gap={SPACE.sm} wrap align="center">
        <Select
          aria-label="Fachplan"
          style={{ minInlineSize: 240 }}
          value={aktuell ?? OHNE}
          disabled={laeuft}
          onChange={(wert: string) => setzen(wert === OHNE ? null : wert)}
          options={[
            { value: OHNE, label: "kein Fachplan" },
            ...(eigener ? [{ value: eigener.id, label: `Eigener Plan: ${eigener.name}` }] : []),
            ...gemeinsame.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        {vorschlag && vorschlag.id !== aktuell ? (
          <Button disabled={laeuft} onClick={() => setzen(vorschlag.id)}>
            {`„${vorschlag.name}“ übernehmen`}
          </Button>
        ) : null}
        {eigener ? (
          <Link href={verwaltungDetailPfad("fachplaene", eigener.id)} data-rolle="eigener-plan-bearbeiten">
            Eigenen Plan bearbeiten
          </Link>
        ) : eigeneVorschlaege ? (
          <Button disabled={laeuft} onClick={oeffnen} data-rolle="eigener-plan-anlegen">
            Eigenen Plan anlegen
          </Button>
        ) : null}
      </Flex>
      {vorschlag && vorschlag.id !== aktuell ? (
        <span style={SCHRIFT.neben}>Vorschlag nach dem Fahrzeugtyp.</span>
      ) : null}
      {fehler && !anlegen ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      <Modal
        open={anlegen}
        title="Eigener Fachplan"
        okText="Anlegen"
        cancelText="Abbrechen"
        okButtonProps={{ disabled: !art }}
        confirmLoading={laeuft}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
        onCancel={() => setAnlegen(false)}
        onOk={anlegenBestaetigen}
        width={760}
        destroyOnHidden
      >
        <Flex vertical gap={SPACE.md} data-rolle="eigener-plan-vorschlaege">
          <Radio.Group
            value={art}
            onChange={(e) => setArt(e.target.value as VorschlagArt)}
            disabled={laeuft}
            aria-label="Vorschlag"
          >
            <Flex vertical gap={SPACE.xs}>
              {(eigeneVorschlaege ?? []).map((v) => (
                <Radio key={v.art} value={v.art}>
                  {v.art === "leer" ? v.titel : `${v.titel} · ${faecherText(v.faecher.length)}`}
                </Radio>
              ))}
            </Flex>
          </Radio.Group>
          {gewaehlt && gewaehlt.faecher.length > 0 ? (
            <Lagekarte faecher={gewaehlt.faecher} umriss={gewaehlt.umriss} titel={`Vorschau: ${gewaehlt.titel}`} />
          ) : null}
          {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
        </Flex>
      </Modal>
    </Flex>
  );
}
