"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Flex, Select } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { fachplanZuweisen } from "../../../../_actions/fachplaene";
import { SCHRIFT } from "../../../../_lib/schrift";

const OHNE = "__ohne__";

/**
 * IDA-441 — der Fachplan einer Einheit. Ohne Plan läuft der Check in der natürlichen Folge der
 * Fächer; mit Plan um das Fahrzeug herum. Der Vorschlag kommt aus dem Typ in der
 * Fahrzeugverwaltung und wird erst mit einem Klick übernommen.
 */
export function FachplanWahl({
  einheitId,
  aktuell,
  plaene,
  vorschlag,
}: {
  einheitId: string;
  aktuell: string | null;
  plaene: { id: string; name: string }[];
  vorschlag: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();

  function setzen(fachplanId: string | null): void {
    setFehler(null);
    start(async () => {
      const ergebnis = await fachplanZuweisen({ einheitId, fachplanId });
      if (!ergebnis.ok) setFehler(ergebnis.fehler);
      else router.refresh();
    });
  }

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
            ...plaene.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        {vorschlag && vorschlag.id !== aktuell ? (
          <Button disabled={laeuft} onClick={() => setzen(vorschlag.id)}>
            {`„${vorschlag.name}“ übernehmen`}
          </Button>
        ) : null}
      </Flex>
      {vorschlag && vorschlag.id !== aktuell ? (
        <span style={SCHRIFT.neben}>Vorschlag nach dem Fahrzeugtyp.</span>
      ) : null}
      {plaene.length === 0 ? (
        <span style={SCHRIFT.neben}>Noch kein Fachplan angelegt — unter „Fachpläne“ in der Seitenleiste.</span>
      ) : null}
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Flex>
  );
}
