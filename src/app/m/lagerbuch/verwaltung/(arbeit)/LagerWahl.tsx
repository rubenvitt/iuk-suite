"use client";

import { Segmented } from "antd";
import { useUrlFilter } from "../../_ui/useUrlFilter";

/**
 * IDA-450 — DIE WAHL DES LAGERS auf Verwaltungsflächen, die je Lager rechnen (Bestellung,
 * Lagerorte). Der Zustand steht in der Adresse (`?lager=bundlager`), der Handlager ist die Vorgabe
 * und braucht keinen Parameter — so bleiben Lesezeichen und alte Links auf den Handlager gültig.
 *
 * Über `useUrlFilter`, nicht über einen eigenen `usePathname` (Falle 63, `_lib/bauform.test.ts`).
 * Bei nur einem Lager zeigt die Insel nichts: eine Wahl mit einer Möglichkeit ist keine.
 */
export function LagerWahl({
  lager,
  aktiv,
}: {
  lager: { id: string; name: string }[];
  aktiv: string;
}) {
  const setzeFilter = useUrlFilter();
  if (lager.length < 2) return null;
  return (
    <Segmented<string>
      aria-label="Lager"
      value={aktiv}
      options={lager.map((l) => ({ value: l.id, label: l.name }))}
      onChange={(id) => setzeFilter({ lager: id === lager[0]!.id ? "" : id })}
    />
  );
}
