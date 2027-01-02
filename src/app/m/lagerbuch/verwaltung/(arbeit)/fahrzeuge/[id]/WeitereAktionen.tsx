"use client";

import { useState } from "react";
import { Button, Dropdown } from "antd";
import Link from "next/link";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { LagerortOption } from "../../../../_lib/lesepfade/bz";
import { Ikone } from "../../../../_ui/ikonen";
import { NeuFlasche } from "../../sauerstoff/NeuFlasche";
import { checklistenZiel } from "../ChecklisteKnopf";
import { blattAdresse } from "./reiter";

/**
 * Alles Seltenere am Kopf des Blatts (IDA-232, IDA-538). Stilllegen und Löschen stehen unter
 * „Einstellungen": eine unumkehrbare Aktion gehört nicht neben die tägliche.
 *
 * ⚠️ DER DRUCKBOGEN IST EIN ECHTER ANKER, kein `next/link`: er liegt in der Routengruppe `(druck)`
 * ohne Verwaltungsrahmen (Begründung an `ChecklisteKnopf`, von dort kommt auch der Pfad).
 */
export function WeitereAktionen({ fahrzeugId, lagerorte }: { fahrzeugId: string; lagerorte: LagerortOption[] }) {
  const [flasche, setFlasche] = useState(false);
  const einheit = encodeURIComponent(fahrzeugId);
  return (
    <>
      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            { key: "einstellungen", icon: <Icons8Ikone name="settings" groesse={16} />, label: <Link href={blattAdresse(fahrzeugId, "einstellungen")}>Einstellungen</Link> },
            { key: "flasche", icon: <Ikone name="sauerstoff" groesse={16} />, label: "Neue Sauerstoffflasche" },
            { key: "zettel", icon: <Icons8Ikone name="edit-note" groesse={16} />, label: <Link href={`/verwaltung/zaehlung?einheit=${einheit}`}>Zählzettel abtippen</Link> },
            { key: "checkliste", icon: <Ikone name="drucken" groesse={16} />, label: <a href={checklistenZiel(fahrzeugId)}>Checkliste drucken</a> },
            { key: "fachetiketten", icon: <Ikone name="drucken" groesse={16} />, label: <a href={`/verwaltung/fachetiketten?fz=${encodeURIComponent(fahrzeugId)}`}>Fachetiketten drucken</a> },
            { key: "journal", icon: <Ikone name="liste" groesse={16} />, label: <Link href={`/verwaltung/journal?ort=${einheit}`}>Buchungen</Link> },
          ],
          onClick: ({ key }) => { if (key === "flasche") setFlasche(true); },
        }}
      >
        <Button aria-label="Weitere Aktionen" icon={<Icons8Ikone name="more" groesse={18} />} />
      </Dropdown>
      <NeuFlasche ausloeser="keiner" lagerorte={lagerorte} vorgabeLagerortId={fahrzeugId} offen={flasche} onSchliessen={() => setFlasche(false)} />
    </>
  );
}
