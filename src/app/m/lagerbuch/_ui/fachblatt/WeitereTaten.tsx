"use client";

import type { ReactNode } from "react";
import { Button, Dropdown } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";

export type Tatpunkt = { key: string; text: ReactNode; ikone?: ReactNode; onClick?: () => void; rot?: boolean; disabled?: boolean };

/** Was man selten braucht, hinter einem Knopf (IDA-538). */
export function WeitereTaten({ punkte, name = "Weitere Aktionen" }: { punkte: readonly Tatpunkt[]; name?: string }) {
  if (punkte.length === 0) return null;
  return (
    <Dropdown
      trigger={["click"]}
      menu={{
        items: punkte.map((p) => ({ key: p.key, label: p.text, icon: p.ikone, danger: p.rot, disabled: p.disabled })),
        onClick: ({ key }) => punkte.find((p) => p.key === key)?.onClick?.(),
      }}
    >
      <Button aria-label={name} icon={<Icons8Ikone name="more" groesse={18} />} />
    </Dropdown>
  );
}
