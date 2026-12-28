"use client";

import { useRouter } from "next/navigation";
import { Button, Tooltip } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { neuPfad } from "../_lib/appPfade";
import { useWiki } from "./kontext";
import s from "./wiki.module.css";

/** Die eine Aktion im Ruhezustand eines frischen Wikis (nur Modul-Admins bekommen sie). */
export function ErsterBereichKnopf() {
  const { neuerBereich } = useWiki();
  return (
    <Button type="primary" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={neuerBereich}>
      Bereich anlegen
    </Button>
  );
}

/** Die Aktionen im Kopf eines Bereichs: Neue Seite (Schreibende), Freigabelink und Zugriff (Modul-Admins). */
export function BereichAktionen({ bereichId, bereichSlug, darfSchreiben }: { bereichId: string; bereichSlug: string; darfSchreiben: boolean }) {
  const { daten, oeffneFlyin } = useWiki();
  const router = useRouter();
  return (
    <div className={s.aktionen}>
      {darfSchreiben && (
        <Button type="primary" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => router.push(neuPfad(bereichSlug))}>
          Neue Seite
        </Button>
      )}
      {daten.admin && (
        <>
          <Tooltip title="Freigabelink">
            <Button icon={<Icons8Ikone name="link" groesse={16} />} aria-label="Freigabelink" onClick={() => oeffneFlyin(bereichId, "link")} />
          </Tooltip>
          <Tooltip title="Zugriff">
            <Button icon={<Icons8Ikone name="lock" groesse={16} />} aria-label="Zugriff" onClick={() => oeffneFlyin(bereichId, "zugriff")} />
          </Tooltip>
        </>
      )}
    </div>
  );
}
