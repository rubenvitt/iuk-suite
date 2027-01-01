"use client";

import { useState, useTransition } from "react";
import { Alert, Flex, Select } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { versorgungslagerSetzen } from "../../../../_actions/lager";
import type { LagerId } from "../../../../_lib/konstanten";

/**
 * IDA-450 — aus welchem Lager diese Einheit nachgefüllt wird. Der Check holt Fehlendes aus diesem
 * Lager; was schon an Bord liegt, bleibt und wird verbraucht (Entscheidung 05.12.2026).
 */
export function VersorgungsWahl({
  einheitId,
  aktuell,
  lager,
}: {
  einheitId: string;
  aktuell: LagerId;
  lager: { id: LagerId; name: string }[];
}) {
  const router = useRouter();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();

  function setzen(lagerId: LagerId): void {
    setFehler(null);
    start(async () => {
      try {
        const ergebnis = await versorgungslagerSetzen({ einheitId, lagerId });
        if (!ergebnis.ok) setFehler(ergebnis.fehler);
        else router.refresh();
      } catch {
        setFehler("Das Speichern hat nicht geklappt. Versuch es bitte noch einmal.");
      }
    });
  }

  return (
    <Flex vertical gap={SPACE.sm} data-rolle="versorgungs-wahl">
      <Select
        aria-label="Versorgt aus"
        style={{ minInlineSize: 240, alignSelf: "flex-start" }}
        value={aktuell}
        disabled={laeuft}
        onChange={(wert: LagerId) => setzen(wert)}
        options={lager.map((l) => ({ value: l.id, label: l.name }))}
      />
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Flex>
  );
}
