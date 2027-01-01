"use client";

import Link from "next/link";
import { Button, Dropdown } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Ikone } from "../../../_ui/ikonen";
import { checklistenZiel } from "./ChecklisteKnopf";
import { useStammAbgleich } from "./StammAbgleich";

/** Was alle Fahrzeuge und Taschen zusammen betrifft, hinter einem Knopf (IDA-538). */
export function UebersichtAktionen() {
  const abgleich = useStammAbgleich();
  return (
    <>
      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            // Ein echter Anker: der Druckbogen liegt außerhalb des Verwaltungsrahmens (`ChecklisteKnopf`).
            { key: "checklisten", icon: <Ikone name="drucken" groesse={16} />, label: <a href={checklistenZiel()}>Checklisten drucken</a> },
            { key: "zettel", icon: <Icons8Ikone name="edit-note" groesse={16} />, label: <Link href="/verwaltung/zaehlung">Zählzettel abtippen</Link> },
            { key: "fachplaene", icon: <Icons8Ikone name="layout" groesse={16} />, label: <Link href="/verwaltung/fachplaene">Fachpläne</Link> },
            { key: "abgleich", icon: <Ikone name="erneut" groesse={16} />, label: "Mit Fahrzeugverwaltung abgleichen" },
          ],
          onClick: ({ key }) => { if (key === "abgleich") abgleich.oeffnen(); },
        }}
      >
        <Button aria-label="Weitere Aktionen" icon={<Icons8Ikone name="more" groesse={18} />} />
      </Dropdown>
      {abgleich.schublade}
    </>
  );
}
